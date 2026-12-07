package com.reactnative.audio;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class AudioFocusCoordinator {

	static final int ROLE_PLAYBACK = 1;
	static final int ROLE_RECORD = 2;

	interface Delegate {
		void onInterruption(@NonNull String type, boolean shouldResume, @NonNull String reason);
		void onDuckChanged(boolean ducking);
		void onBecomingNoisy();
		void onRouteChanged(@NonNull String reason, @NonNull WritableMap routeInfo);
		void onEarpieceSettingChanged(boolean playThroughEarpiece);
		void onTransientInterruptionSuperseded();
	}

	private static final class OwnerEntry {
		final int role;
		@NonNull
		final String focusPolicy;

		OwnerEntry(int role, @NonNull String focusPolicy) {
			this.role = role;
			this.focusPolicy = focusPolicy;
		}
	}

	private final Context appContext;
	@Nullable
	private final AudioManager audioManager;
	private final Handler mainHandler = new Handler(Looper.getMainLooper());
	private final Delegate delegate;
	private final Map<String, OwnerEntry> owners = new HashMap<>();
	private final Set<String> transientInterruptedOwners = new HashSet<>();

	// Session config
	private boolean playsInSilentMode = true;
	@NonNull
	private String interruptionMode = "doNotMix";
	private boolean staysActiveInBackground = false;
	private boolean playThroughEarpiece = false;
	private boolean allowsBluetooth = true;
	private boolean autoResumeAfterInterruption = false;
	private boolean disableAudioSessionManagement = false;

	// Focus & routing runtime state
	private boolean hasFocus = false;
	private boolean focusLostTransient = false;
	private int heldFocusGain = AudioManager.AUDIOFOCUS_NONE;
	private int heldFocusUsage = -1;
	@Nullable
	private AudioFocusRequest focusRequest;
	private boolean noisyRegistered = false;
	private boolean deviceCallbackRegistered = false;
	private boolean earpieceApplied = false;
	private boolean invalidated = false;

	private final AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> {
		if (Looper.myLooper() == Looper.getMainLooper()) {
			handleFocusChange(focusChange);
		} else {
			mainHandler.post(() -> handleFocusChange(focusChange));
		}
	};

	private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
		@Override
		public void onReceive(Context context, Intent intent) {
			if (invalidated) {
				return;
			}
			if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
				delegate.onBecomingNoisy();
			}
		}
	};

	private final AudioDeviceCallback deviceCallback = new AudioDeviceCallback() {
		@Override
		public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
			if (invalidated) {
				return;
			}
			if (!disableAudioSessionManagement && playThroughEarpiece && hasPlaybackOwner()) {
				reconcileEarpieceRouting(false);
			}
			delegate.onRouteChanged("newDeviceAvailable", getCurrentRouteInfo());
		}

		@Override
		public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
			if (invalidated) {
				return;
			}
			if (!disableAudioSessionManagement && playThroughEarpiece && hasPlaybackOwner()) {
				reconcileEarpieceRouting(false);
			}
			delegate.onRouteChanged("oldDeviceUnavailable", getCurrentRouteInfo());
		}
	};

	AudioFocusCoordinator(@NonNull Context context, @NonNull Delegate delegate) {
		this.appContext = context.getApplicationContext();
		this.audioManager = (AudioManager) this.appContext.getSystemService(Context.AUDIO_SERVICE);
		this.delegate = delegate;
		registerDeviceCallback();
	}

	boolean isAutoResumeAfterInterruption() {
		return autoResumeAfterInterruption;
	}

	boolean isStaysActiveInBackground() {
		return staysActiveInBackground;
	}

	boolean isPlayThroughEarpiece() {
		return playThroughEarpiece;
	}

	boolean isDisableAudioSessionManagement() {
		return disableAudioSessionManagement;
	}

	boolean configure(@Nullable ReadableMap config) {
		if (invalidated) {
			return false;
		}
		if (config == null) {
			return true;
		}
		boolean prevEarpiece = playThroughEarpiece;
		boolean prevDisabled = disableAudioSessionManagement;

		if (config.hasKey("playsInSilentMode") && !config.isNull("playsInSilentMode")) {
			playsInSilentMode = config.getBoolean("playsInSilentMode");
		}
		String mode = AudioUtils.optString(config, "interruptionMode");
		if ("doNotMix".equals(mode) || "duckOthers".equals(mode) || "mixWithOthers".equals(mode)) {
			interruptionMode = mode;
		}
		if (config.hasKey("staysActiveInBackground") && !config.isNull("staysActiveInBackground")) {
			staysActiveInBackground = config.getBoolean("staysActiveInBackground");
		}
		if (config.hasKey("playThroughEarpiece") && !config.isNull("playThroughEarpiece")) {
			playThroughEarpiece = config.getBoolean("playThroughEarpiece");
		}
		if (config.hasKey("allowsBluetooth") && !config.isNull("allowsBluetooth")) {
			allowsBluetooth = config.getBoolean("allowsBluetooth");
		}
		if (config.hasKey("autoResumeAfterInterruption") && !config.isNull("autoResumeAfterInterruption")) {
			autoResumeAfterInterruption = config.getBoolean("autoResumeAfterInterruption");
		}
		if (config.hasKey("disableAudioSessionManagement") && !config.isNull("disableAudioSessionManagement")) {
			disableAudioSessionManagement = config.getBoolean("disableAudioSessionManagement");
		}

		boolean prevEffectiveEarpiece = !prevDisabled && prevEarpiece;
		boolean nextEffectiveEarpiece = !disableAudioSessionManagement && playThroughEarpiece;

		boolean ok = true;
		if (disableAudioSessionManagement) {
			abandonFocus();
			unregisterNoisyReceiver();
			clearEarpieceRouting();
			delegate.onDuckChanged(false);
		} else if (!focusLostTransient) {
			ok = reconcile();
		} else if (hasPlaybackOwner()) {
			syncPlaybackRouting(true);
		}

		if (prevEffectiveEarpiece != nextEffectiveEarpiece) {
			delegate.onEarpieceSettingChanged(nextEffectiveEarpiece);
		}
		return ok;
	}

	@NonNull
	WritableMap getSessionConfigMap() {
		WritableMap map = Arguments.createMap();
		map.putBoolean("playsInSilentMode", playsInSilentMode);
		map.putString("interruptionMode", interruptionMode);
		map.putBoolean("staysActiveInBackground", staysActiveInBackground);
		map.putBoolean("playThroughEarpiece", playThroughEarpiece);
		map.putBoolean("allowsBluetooth", allowsBluetooth);
		map.putBoolean("autoResumeAfterInterruption", autoResumeAfterInterruption);
		map.putBoolean("disableAudioSessionManagement", disableAudioSessionManagement);
		return map;
	}

	@NonNull
	AudioAttributes buildPlaybackAudioAttributes() {
		if (!disableAudioSessionManagement && playThroughEarpiece) {
			return new AudioAttributes.Builder()
				.setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
				.setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
				.build();
		}
		return new AudioAttributes.Builder()
			.setUsage(AudioAttributes.USAGE_MEDIA)
			.setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
			.build();
	}

	boolean activateOwner(@NonNull String ownerId, int role, @Nullable String focusPolicy) {
		if (invalidated) {
			return false;
		}
		boolean wasInterrupted = transientInterruptedOwners.remove(ownerId);
		OwnerEntry previous = owners.put(
			ownerId,
			new OwnerEntry(role, focusPolicy != null && !focusPolicy.isEmpty() ? focusPolicy : "inherit")
		);
		if (disableAudioSessionManagement) {
			return true;
		}
		boolean ok = reconcile();
		if (!ok) {
			if (previous != null) {
				owners.put(ownerId, previous);
			} else {
				owners.remove(ownerId);
			}
			if (wasInterrupted && focusLostTransient) {
				transientInterruptedOwners.add(ownerId);
			}
			if (!owners.isEmpty()) {
				if (focusLostTransient) {
					syncPlaybackRouting(hasPlaybackOwner());
				} else if (!hasFocus) {
					reconcile();
				}
			}
		}
		return ok;
	}

	void deactivateOwner(@NonNull String ownerId) {
		boolean removedActive = owners.remove(ownerId) != null;
		boolean removedTransient = transientInterruptedOwners.remove(ownerId);
		if (!removedActive && !removedTransient) {
			return;
		}
		if (disableAudioSessionManagement) {
			return;
		}
		if (focusLostTransient) {
			if (transientInterruptedOwners.isEmpty()) {
				abandonFocus();
				syncPlaybackRouting(hasPlaybackOwner());
				if (!owners.isEmpty()) {
					delegate.onDuckChanged(false);
				}
			} else if (removedActive) {
				syncPlaybackRouting(hasPlaybackOwner());
			}
			return;
		}
		reconcile();
	}

	void suspendInterruptedOwner(@NonNull String ownerId) {
		if (owners.remove(ownerId) != null) {
			transientInterruptedOwners.add(ownerId);
		}
	}

	void removeInterruptedOwner(@NonNull String ownerId) {
		owners.remove(ownerId);
		transientInterruptedOwners.remove(ownerId);
	}

	private boolean hasPlaybackOwner() {
		for (OwnerEntry entry : owners.values()) {
			if (entry.role == ROLE_PLAYBACK) {
				return true;
			}
		}
		return false;
	}

	private boolean hasExternalOutputDevice() {
		if (audioManager == null) {
			return false;
		}
		AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
		for (AudioDeviceInfo dev : outputs) {
			int t = dev.getType();
			boolean isBle = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
				(t == AudioDeviceInfo.TYPE_BLE_HEADSET || t == AudioDeviceInfo.TYPE_BLE_SPEAKER);
			if (t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
				|| t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
				|| isBle
				|| t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
				|| t == AudioDeviceInfo.TYPE_WIRED_HEADSET
				|| t == AudioDeviceInfo.TYPE_USB_HEADSET
				|| t == AudioDeviceInfo.TYPE_USB_DEVICE) {
				return true;
			}
		}
		return false;
	}

	private void reconcileEarpieceRouting(boolean notifyRouteChange) {
		if (playThroughEarpiece && !hasExternalOutputDevice()) {
			applyEarpieceRouting(notifyRouteChange);
		} else {
			clearEarpieceRouting(notifyRouteChange);
		}
	}

	private void syncPlaybackRouting(boolean hasPlayback) {
		if (hasPlayback) {
			registerNoisyReceiver();
			reconcileEarpieceRouting(true);
		} else {
			unregisterNoisyReceiver();
			clearEarpieceRouting(true);
		}
	}

	private boolean reconcile() {
		if (audioManager == null) {
			return true;
		}

		boolean hasRecord = false;
		boolean hasPlayback = false;
		int effectivePlaybackPriority = 0; // 3=exclusive, 2=duck, 1=mix

		for (OwnerEntry entry : owners.values()) {
			if (entry.role == ROLE_RECORD) {
				hasRecord = true;
			} else if (entry.role == ROLE_PLAYBACK) {
				hasPlayback = true;
				String policy = entry.focusPolicy;
				if ("inherit".equals(policy)) {
					if ("mixWithOthers".equals(interruptionMode)) {
						policy = "mix";
					} else if ("duckOthers".equals(interruptionMode)) {
						policy = "duck";
					} else {
						policy = "exclusive";
					}
				}
				int p = 3;
				if ("mix".equals(policy)) {
					p = 1;
				} else if ("duck".equals(policy)) {
					p = 2;
				}
				if (p > effectivePlaybackPriority) {
					effectivePlaybackPriority = p;
				}
			}
		}

		if (!hasRecord && !hasPlayback) {
			if (!focusLostTransient || transientInterruptedOwners.isEmpty()) {
				abandonFocus();
			}
			unregisterNoisyReceiver();
			clearEarpieceRouting();
			return true;
		}

		int desiredGain;
		int desiredUsage;
		if (hasRecord) {
			desiredGain = AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE;
			desiredUsage = AudioAttributes.USAGE_VOICE_COMMUNICATION;
		} else if (effectivePlaybackPriority == 1) {
			if (!focusLostTransient || transientInterruptedOwners.isEmpty()) {
				abandonFocus();
			}
			syncPlaybackRouting(hasPlayback);
			delegate.onDuckChanged(false);
			return true;
		} else if (effectivePlaybackPriority == 2) {
			desiredGain = AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK;
			desiredUsage = playThroughEarpiece
				? AudioAttributes.USAGE_VOICE_COMMUNICATION
				: AudioAttributes.USAGE_MEDIA;
		} else {
			desiredGain = AudioManager.AUDIOFOCUS_GAIN;
			desiredUsage = playThroughEarpiece
				? AudioAttributes.USAGE_VOICE_COMMUNICATION
				: AudioAttributes.USAGE_MEDIA;
		}

		if (hasFocus && !focusLostTransient && heldFocusGain == desiredGain && heldFocusUsage == desiredUsage) {
			syncPlaybackRouting(hasPlayback);
			return true;
		}
		boolean hadTransientLoss = hasFocus && focusLostTransient;
		AudioFocusRequest prevFocusRequest = focusRequest;
		if (hasFocus && !hadTransientLoss) {
			abandonFocus();
		}

		int result;
		AudioFocusRequest nextFocusRequest = null;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			AudioAttributes attrs = desiredUsage == AudioAttributes.USAGE_VOICE_COMMUNICATION
				? new AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
					.setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
					.build()
				: new AudioAttributes.Builder()
					.setUsage(AudioAttributes.USAGE_MEDIA)
					.setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
					.build();
			nextFocusRequest = new AudioFocusRequest.Builder(desiredGain)
				.setAudioAttributes(attrs)
				.setAcceptsDelayedFocusGain(false)
				.setOnAudioFocusChangeListener(focusListener, mainHandler)
				.build();
			result = audioManager.requestAudioFocus(nextFocusRequest);
		} else {
			@SuppressWarnings("deprecation")
			int legacy = audioManager.requestAudioFocus(
				focusListener,
				desiredUsage == AudioAttributes.USAGE_VOICE_COMMUNICATION
					? AudioManager.STREAM_VOICE_CALL
					: AudioManager.STREAM_MUSIC,
				desiredGain
			);
			result = legacy;
		}

		if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
			focusRequest = nextFocusRequest;
			hasFocus = true;
			focusLostTransient = false;
			heldFocusGain = desiredGain;
			heldFocusUsage = desiredUsage;
			boolean superseded = hadTransientLoss;
			transientInterruptedOwners.clear();
			syncPlaybackRouting(hasPlayback);
			delegate.onDuckChanged(false);
			if (superseded) {
				delegate.onTransientInterruptionSuperseded();
			}
			return true;
		}
		if (hadTransientLoss) {
			focusRequest = prevFocusRequest;
		} else {
			focusRequest = null;
			focusLostTransient = false;
		}
		unregisterNoisyReceiver();
		clearEarpieceRouting();
		return false;
	}

	@SuppressWarnings("deprecation")
	private void applyEarpieceRouting(boolean notifyRouteChange) {
		if (audioManager == null || earpieceApplied) {
			return;
		}
		boolean applied = false;
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
				AudioDeviceInfo earpieceDev = null;
				List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
				for (AudioDeviceInfo dev : devices) {
					if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
						earpieceDev = dev;
						break;
					}
				}
				if (earpieceDev == null) {
					return;
				}
				audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
				if (audioManager.setCommunicationDevice(earpieceDev)) {
					earpieceApplied = true;
					applied = true;
				} else {
					audioManager.setMode(AudioManager.MODE_NORMAL);
				}
			} else {
				boolean hasEarpiece = false;
				for (AudioDeviceInfo dev : audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
					if (dev.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
						hasEarpiece = true;
						break;
					}
				}
				if (!hasEarpiece) {
					return;
				}
				audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
				audioManager.setSpeakerphoneOn(false);
				earpieceApplied = true;
				applied = true;
			}
		} catch (Exception ignored) {
			// Some emulators/tablets have no built-in earpiece
		}
		if (applied && notifyRouteChange && !invalidated) {
			delegate.onRouteChanged("override", getCurrentRouteInfo());
		}
	}

	private void clearEarpieceRouting() {
		clearEarpieceRouting(true);
	}

	@SuppressWarnings("deprecation")
	private void clearEarpieceRouting(boolean notifyRouteChange) {
		if (!earpieceApplied || audioManager == null) {
			earpieceApplied = false;
			return;
		}
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
				audioManager.clearCommunicationDevice();
			} else {
				audioManager.setSpeakerphoneOn(false);
			}
			audioManager.setMode(AudioManager.MODE_NORMAL);
		} catch (Exception ignored) {
		}
		earpieceApplied = false;
		if (notifyRouteChange && !invalidated) {
			delegate.onRouteChanged("override", getCurrentRouteInfo());
		}
	}

	private void abandonFocus() {
		boolean superseded = !invalidated && (focusLostTransient || !transientInterruptedOwners.isEmpty());
		transientInterruptedOwners.clear();
		focusLostTransient = false;
		if (!hasFocus || audioManager == null) {
			hasFocus = false;
			heldFocusGain = AudioManager.AUDIOFOCUS_NONE;
			heldFocusUsage = -1;
			focusRequest = null;
			if (superseded) {
				delegate.onTransientInterruptionSuperseded();
			}
			return;
		}
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
				if (focusRequest != null) {
					audioManager.abandonAudioFocusRequest(focusRequest);
					focusRequest = null;
				}
			} else {
				@SuppressWarnings("deprecation")
				int ignored = audioManager.abandonAudioFocus(focusListener);
			}
		} catch (Exception ignored) {
		}
		hasFocus = false;
		heldFocusGain = AudioManager.AUDIOFOCUS_NONE;
		heldFocusUsage = -1;
		if (superseded) {
			delegate.onTransientInterruptionSuperseded();
		}
	}

	private void handleFocusChange(int focusChange) {
		if (invalidated) {
			return;
		}
		switch (focusChange) {
			case AudioManager.AUDIOFOCUS_GAIN:
				focusLostTransient = false;
				transientInterruptedOwners.clear();
				delegate.onDuckChanged(false);
				delegate.onInterruption("ended", true, "focusGain");
				if (owners.isEmpty()) {
					abandonFocus();
					unregisterNoisyReceiver();
					clearEarpieceRouting();
				} else if (!disableAudioSessionManagement) {
					reconcile();
				}
				break;
			case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
				delegate.onDuckChanged(true);
				delegate.onInterruption("began", false, "duck");
				break;
			case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
				focusLostTransient = true;
				unregisterNoisyReceiver();
				clearEarpieceRouting();
				delegate.onInterruption("began", false, "focusLossTransient");
				if (owners.isEmpty() && transientInterruptedOwners.isEmpty()) {
					abandonFocus();
				}
				break;
			case AudioManager.AUDIOFOCUS_LOSS:
				hasFocus = false;
				focusLostTransient = false;
				transientInterruptedOwners.clear();
				heldFocusGain = AudioManager.AUDIOFOCUS_NONE;
				heldFocusUsage = -1;
				focusRequest = null;
				unregisterNoisyReceiver();
				clearEarpieceRouting();
				delegate.onDuckChanged(false);
				delegate.onInterruption("began", false, "focusLoss");
				break;
			default:
				break;
		}
	}

	@NonNull
	WritableMap getCurrentRouteInfo() {
		String routeType = "speaker";
		String routeName = "Speaker";
		boolean isBluetooth = false;
		boolean isHeadphones = false;
		boolean isEarpiece = false;
		boolean isSpeaker = true;

		if (audioManager != null) {
			AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
			AudioDeviceInfo bt = null;
			AudioDeviceInfo wired = null;
			AudioDeviceInfo usb = null;
			AudioDeviceInfo earpiece = null;
			AudioDeviceInfo speaker = null;

			for (AudioDeviceInfo dev : outputs) {
				int t = dev.getType();
				boolean isBle = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
					(t == AudioDeviceInfo.TYPE_BLE_HEADSET || t == AudioDeviceInfo.TYPE_BLE_SPEAKER);
				if (t == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || isBle) {
					bt = dev;
				} else if (t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_WIRED_HEADSET) {
					wired = dev;
				} else if (t == AudioDeviceInfo.TYPE_USB_HEADSET || t == AudioDeviceInfo.TYPE_USB_DEVICE) {
					usb = dev;
				} else if (t == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
					earpiece = dev;
				} else if (t == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
					speaker = dev;
				}
			}

			AudioDeviceInfo active = null;
			boolean activeCommEarpiece = false;
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
				&& audioManager.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
				AudioDeviceInfo commDev = audioManager.getCommunicationDevice();
				if (commDev != null && commDev.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) {
					activeCommEarpiece = true;
					earpiece = commDev;
				}
			}

			if (bt != null) {
				active = bt;
				routeType = "bluetooth";
				isBluetooth = true;
				isSpeaker = false;
			} else if (wired != null) {
				active = wired;
				routeType = "headphones";
				isHeadphones = true;
				isSpeaker = false;
			} else if (usb != null) {
				active = usb;
				routeType = "usb";
				isSpeaker = false;
			} else if ((activeCommEarpiece || earpieceApplied) && earpiece != null) {
				active = earpiece;
				routeType = "earpiece";
				isEarpiece = true;
				isSpeaker = false;
			} else if (speaker != null) {
				active = speaker;
				routeType = "speaker";
				isSpeaker = true;
			} else {
				routeType = "unknown";
				isSpeaker = false;
			}

			if (active != null && active.getProductName() != null && active.getProductName().length() > 0) {
				routeName = active.getProductName().toString();
			} else {
				routeName = routeType;
			}
		}

		WritableMap map = Arguments.createMap();
		map.putString("type", routeType);
		map.putString("name", routeName);
		map.putBoolean("isBluetooth", isBluetooth);
		map.putBoolean("isHeadphones", isHeadphones);
		map.putBoolean("isEarpiece", isEarpiece);
		map.putBoolean("isSpeaker", isSpeaker);
		return map;
	}

	private void registerNoisyReceiver() {
		if (noisyRegistered) {
			return;
		}
		try {
			IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
				appContext.registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
			} else {
				appContext.registerReceiver(noisyReceiver, filter);
			}
			noisyRegistered = true;
		} catch (Exception ignored) {
			noisyRegistered = false;
		}
	}

	private void unregisterNoisyReceiver() {
		if (!noisyRegistered) {
			return;
		}
		try {
			appContext.unregisterReceiver(noisyReceiver);
		} catch (Exception ignored) {
		}
		noisyRegistered = false;
	}

	private void registerDeviceCallback() {
		if (deviceCallbackRegistered || audioManager == null) {
			return;
		}
		try {
			audioManager.registerAudioDeviceCallback(deviceCallback, mainHandler);
			deviceCallbackRegistered = true;
		} catch (Exception ignored) {
			deviceCallbackRegistered = false;
		}
	}

	private void unregisterDeviceCallback() {
		if (!deviceCallbackRegistered || audioManager == null) {
			return;
		}
		try {
			audioManager.unregisterAudioDeviceCallback(deviceCallback);
		} catch (Exception ignored) {
		}
		deviceCallbackRegistered = false;
	}

	void invalidate() {
		invalidated = true;
		mainHandler.removeCallbacksAndMessages(null);
		owners.clear();
		transientInterruptedOwners.clear();
		abandonFocus();
		unregisterNoisyReceiver();
		unregisterDeviceCallback();
		clearEarpieceRouting();
	}
}
