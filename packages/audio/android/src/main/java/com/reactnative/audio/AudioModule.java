package com.reactnative.audio;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.PermissionAwareActivity;
import com.facebook.react.modules.core.PermissionListener;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

public class AudioModule extends NativeAudioSpec implements LifecycleEventListener, AudioFocusCoordinator.Delegate {

	public static final String NAME = "RNAudio";

	private static final int REQUEST_CODE_RECORD_AUDIO = 0x5DC0;
	private static final String PREFS_NAME = "sdcx_audio_prefs";
	private static final String KEY_MIC_REQUESTED = "mic_permission_requested";

	private final Context appContext;
	private final Handler mainHandler = new Handler(Looper.getMainLooper());
	private final ExecutorService cleanupExecutor = Executors.newSingleThreadExecutor();
	private final AudioFocusCoordinator focusCoordinator;
	private final AudioSoundPool soundPool;
	private final AudioRecorderManager recorderManager;
	private final AudioNowPlayingManager nowPlayingManager;
	private final Map<String, AudioPlayerInstance> players = new HashMap<>();
	private final List<Promise> pendingPermissionPromises = new ArrayList<>();

	private volatile boolean invalidated = false;

	public AudioModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
		this.appContext = reactContext.getApplicationContext();
		this.focusCoordinator = new AudioFocusCoordinator(appContext, this);
		this.soundPool = new AudioSoundPool(appContext);
		this.recorderManager = new AudioRecorderManager(appContext, focusCoordinator, this::emitRecorderStatusSafe);
		this.nowPlayingManager = new AudioNowPlayingManager(appContext, this::emitRemoteCommandSafe);
		reactContext.addLifecycleEventListener(this);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	private void runOnMain(@NonNull Runnable action) {
		if (Looper.myLooper() == Looper.getMainLooper()) {
			action.run();
		} else {
			mainHandler.post(action);
		}
	}

	private void rejectError(@NonNull Promise promise, @NonNull Throwable t) {
		if (t instanceof AudioException) {
			AudioException ae = (AudioException) t;
			promise.reject(ae.getCode(), ae.getMessage(), ae);
		} else {
			promise.reject("EFAILED", t.getMessage() != null ? t.getMessage() : t.toString(), t);
		}
	}

	private void emitPlayerStatusSafe(@NonNull AudioPlayerInstance player, @NonNull WritableMap status) {
		if (invalidated) {
			return;
		}
		nowPlayingManager.syncWithPlayer(player);
		if (mEventEmitterCallback != null) {
			emitOnPlayerStatus(status);
		}
	}

	private void emitRecorderStatusSafe(@NonNull WritableMap status) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		emitOnRecorderStatus(status);
	}

	private void emitRemoteCommandSafe(
		@NonNull String playerId,
		@NonNull String command,
		double position,
		double interval
	) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		WritableMap event = Arguments.createMap();
		event.putString("playerId", playerId);
		event.putString("command", command);
		event.putDouble("position", position);
		event.putDouble("interval", interval);
		emitOnRemoteCommand(event);
	}

	// =========================================================================
	// AudioFocusCoordinator.Delegate
	// =========================================================================

	@Override
	public void onInterruption(@NonNull String type, boolean shouldResume, @NonNull String reason) {
		if (invalidated) {
			return;
		}
		if ("began".equals(type) && !"duck".equals(reason)) {
			boolean permanent = "focusLoss".equals(reason);
			for (AudioPlayerInstance player : players.values()) {
				player.handleInterruptionBegan(permanent);
			}
			recorderManager.handleInterruption();
		} else if ("ended".equals(type)) {
			boolean autoResume = focusCoordinator.isAutoResumeAfterInterruption();
			for (AudioPlayerInstance player : players.values()) {
				player.handleInterruptionEnded(shouldResume, autoResume);
			}
		}
		if (mEventEmitterCallback != null) {
			WritableMap event = Arguments.createMap();
			event.putString("type", type);
			event.putBoolean("shouldResume", shouldResume);
			event.putString("reason", reason);
			emitOnAudioInterruption(event);
		}
	}

	@Override
	public void onDuckChanged(boolean ducking) {
		if (invalidated) {
			return;
		}
		for (AudioPlayerInstance player : players.values()) {
			player.handleDuckChanged(ducking);
		}
	}

	@Override
	public void onTransientInterruptionSuperseded() {
		if (invalidated) {
			return;
		}
		for (AudioPlayerInstance player : players.values()) {
			player.clearPausedByInterruption();
		}
	}

	@Override
	public void onBecomingNoisy() {
		if (invalidated) {
			return;
		}
		for (AudioPlayerInstance player : players.values()) {
			player.handleBecomingNoisy();
		}
	}

	@Override
	public void onRouteChanged(@NonNull String reason, @NonNull WritableMap routeInfo) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		WritableMap event = Arguments.createMap();
		event.putString("reason", reason);
		String type = routeInfo.getString("type");
		String name = routeInfo.getString("name");
		event.putString("type", type != null ? type : "unknown");
		event.putString("name", name != null ? name : "");
		event.putBoolean("isBluetooth", routeInfo.getBoolean("isBluetooth"));
		event.putBoolean("isHeadphones", routeInfo.getBoolean("isHeadphones"));
		event.putBoolean("isEarpiece", routeInfo.getBoolean("isEarpiece"));
		event.putBoolean("isSpeaker", routeInfo.getBoolean("isSpeaker"));
		emitOnAudioRouteChange(event);
	}

	@Override
	public void onEarpieceSettingChanged(boolean playThroughEarpiece) {
		if (invalidated) {
			return;
		}
		for (AudioPlayerInstance player : players.values()) {
			player.handleEarpieceSettingChanged();
		}
	}

	// =========================================================================
	// LifecycleEventListener
	// =========================================================================

	@Override
	public void onHostResume() {
		runOnMain(() -> {
			if (invalidated) {
				return;
			}
			nowPlayingManager.setHostInForeground(true);
			for (AudioPlayerInstance player : players.values()) {
				player.handleHostResume();
			}
		});
	}

	@Override
	public void onHostPause() {
		runOnMain(() -> {
			if (invalidated) {
				return;
			}
			nowPlayingManager.setHostInForeground(false);
			for (AudioPlayerInstance player : players.values()) {
				player.handleHostPause();
			}
		});
	}

	@Override
	public void onHostDestroy() {
		// Cleanup happens on invalidate() to avoid dropping state during configuration changes
	}

	// =========================================================================
	// Session, Route & Permissions
	// =========================================================================

	@Override
	public void configureSession(ReadableMap config, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			boolean ok = focusCoordinator.configure(config);
			if (!ok) {
				promise.reject("ESESSION", "Failed to apply audio session configuration");
				return;
			}
			promise.resolve(null);
		});
	}

	@Override
	public void getSessionConfig(Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			promise.resolve(focusCoordinator.getSessionConfigMap());
		});
	}

	@Override
	public void getAudioRoute(Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			promise.resolve(focusCoordinator.getCurrentRouteInfo());
		});
	}

	private boolean isRecordPermissionGranted() {
		return ContextCompat.checkSelfPermission(appContext, Manifest.permission.RECORD_AUDIO)
			== PackageManager.PERMISSION_GRANTED;
	}

	@Override
	public void getRecordingPermissionStatus(Promise promise) {
		if (isRecordPermissionGranted()) {
			promise.resolve("granted");
			return;
		}
		SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
		boolean requestedBefore = prefs.getBoolean(KEY_MIC_REQUESTED, false);
		promise.resolve(requestedBefore ? "denied" : "undetermined");
	}

	private void resolveAllPendingPermissions(@NonNull String status) {
		List<Promise> toResolve = new ArrayList<>(pendingPermissionPromises);
		pendingPermissionPromises.clear();
		for (Promise p : toResolve) {
			p.resolve(status);
		}
	}

	@Override
	public void requestRecordingPermission(Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			if (isRecordPermissionGranted()) {
				promise.resolve("granted");
				return;
			}
			boolean alreadyInFlight = !pendingPermissionPromises.isEmpty();
			pendingPermissionPromises.add(promise);
			if (alreadyInFlight) {
				return;
			}

			Activity activity = getReactApplicationContext().getCurrentActivity();
			if (!(activity instanceof PermissionAwareActivity)) {
				resolveAllPendingPermissions("denied");
				return;
			}

			PermissionAwareActivity permActivity = (PermissionAwareActivity) activity;
			PermissionListener listener = (requestCode, permissions, grantResults) -> {
				if (requestCode != REQUEST_CODE_RECORD_AUDIO) {
					return false;
				}
				boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
				resolveAllPendingPermissions(granted ? "granted" : "denied");
				return true;
			};
			try {
				permActivity.requestPermissions(
					new String[] { Manifest.permission.RECORD_AUDIO },
					REQUEST_CODE_RECORD_AUDIO,
					listener
				);
				SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
				prefs.edit().putBoolean(KEY_MIC_REQUESTED, true).apply();
			} catch (Exception e) {
				resolveAllPendingPermissions("denied");
			}
		});
	}

	@Override
	public void clearTempRecordings(Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			Set<String> activePaths = recorderManager.getActiveOutputPathsSnapshot();
			try {
				cleanupExecutor.execute(() -> {
					File dir = AudioUtils.getTempRecordingsDir(appContext);
					File[] files = dir.listFiles();
					if (files != null) {
						for (File f : files) {
							String path;
							try {
								path = f.getCanonicalPath();
							} catch (IOException ignored) {
								path = f.getAbsolutePath();
							}
							if (activePaths.contains(path)) {
								continue;
							}
							f.delete();
						}
					}
					promise.resolve(null);
				});
			} catch (RejectedExecutionException e) {
				promise.reject("ECANCELLED", "Audio module invalidated");
			}
		});
	}

	// =========================================================================
	// AudioPlayer
	// =========================================================================

	@Override
	public void createPlayer(String playerId, ReadableMap source, ReadableMap options, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance existing = players.remove(playerId);
			if (existing != null) {
				nowPlayingManager.clearIfOwnedBy(playerId);
				existing.release();
			}
			AudioPlayerInstance player = new AudioPlayerInstance(
				appContext,
				playerId,
				focusCoordinator,
				options,
				this::emitPlayerStatusSafe
			);
			players.put(playerId, player);

			String uri = AudioUtils.optString(source, "uri");
			if (uri != null && !uri.trim().isEmpty()) {
				try {
					player.loadSource(source, options, false);
				} catch (AudioException e) {
					rejectError(promise, e);
					return;
				}
			}
			promise.resolve(null);
		});
	}

	@Override
	public void replacePlayerSource(String playerId, ReadableMap source, ReadableMap options, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			try {
				player.loadSource(source, options, true);
				promise.resolve(null);
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void playPlayer(String playerId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			try {
				player.play();
				promise.resolve(null);
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void pausePlayer(String playerId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.pause();
			promise.resolve(null);
		});
	}

	@Override
	public void stopPlayer(String playerId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.stop();
			promise.resolve(null);
		});
	}

	@Override
	public void seekPlayer(String playerId, double seconds, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.seekTo(seconds, () -> promise.resolve(null));
		});
	}

	@Override
	public void setPlayerVolume(String playerId, double volume, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.setVolume(volume);
			promise.resolve(null);
		});
	}

	@Override
	public void setPlayerMuted(String playerId, boolean muted, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.setMuted(muted);
			promise.resolve(null);
		});
	}

	@Override
	public void setPlayerRate(String playerId, double rate, boolean preservesPitch, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.setRate(rate, preservesPitch);
			promise.resolve(null);
		});
	}

	@Override
	public void setPlayerLoop(String playerId, boolean loop, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			player.setLoop(loop);
			promise.resolve(null);
		});
	}

	@Override
	public void getPlayerStatus(String playerId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			promise.resolve(player.statusToMap());
		});
	}

	@Override
	public void releasePlayer(String playerId, Promise promise) {
		runOnMain(() -> {
			AudioPlayerInstance player = players.remove(playerId);
			if (player != null) {
				nowPlayingManager.clearIfOwnedBy(playerId);
				player.release();
			}
			promise.resolve(null);
		});
	}

	// =========================================================================
	// Now Playing
	// =========================================================================

	@Override
	public void setNowPlaying(String playerId, ReadableMap metadata, ReadableMap options, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			AudioPlayerInstance player = players.get(playerId);
			if (player == null) {
				promise.reject("ENOENT", "AudioPlayer not found");
				return;
			}
			nowPlayingManager.setNowPlaying(player, metadata, options);
			promise.resolve(null);
		});
	}

	@Override
	public void clearNowPlaying(String playerId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.resolve(null);
				return;
			}
			if (playerId != null && !playerId.isEmpty()) {
				nowPlayingManager.clearIfOwnedBy(playerId);
			} else {
				nowPlayingManager.clear();
			}
			promise.resolve(null);
		});
	}

	// =========================================================================
	// SoundEffect (Sync play/stop + Async load/unload)
	// =========================================================================

	@Override
	public void loadSoundEffect(String soundId, ReadableMap source, ReadableMap options, Promise promise) {
		soundPool.load(soundId, source, options, new AudioSoundPool.LoadCallback() {
			@Override
			public void onSuccess() {
				promise.resolve(null);
			}

			@Override
			public void onError(@NonNull AudioException error) {
				rejectError(promise, error);
			}
		});
	}

	@Override
	public double playSoundEffect(String soundId, double volume, double rate, boolean loop) {
		return soundPool.play(soundId, volume, rate, loop);
	}

	@Override
	public boolean stopSoundEffect(String soundId, double streamId) {
		soundPool.stop(soundId, streamId);
		return true;
	}

	@Override
	public void unloadSoundEffect(String soundId, Promise promise) {
		soundPool.unload(soundId);
		promise.resolve(null);
	}

	// =========================================================================
	// AudioRecorder
	// =========================================================================

	@Override
	public void startRecorder(String recorderId, ReadableMap options, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			if (!isRecordPermissionGranted()) {
				promise.reject("EPERMISSION", "Microphone permission not granted");
				return;
			}
			try {
				promise.resolve(recorderManager.start(recorderId, options));
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void pauseRecorder(String recorderId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			try {
				recorderManager.pause(recorderId);
				promise.resolve(null);
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void resumeRecorder(String recorderId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			try {
				recorderManager.resume(recorderId);
				promise.resolve(null);
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void stopRecorder(String recorderId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			try {
				promise.resolve(recorderManager.stop(recorderId));
			} catch (AudioException e) {
				rejectError(promise, e);
			}
		});
	}

	@Override
	public void cancelRecorder(String recorderId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.resolve(null);
				return;
			}
			recorderManager.cancel(recorderId);
			promise.resolve(null);
		});
	}

	@Override
	public void getRecorderStatus(String recorderId, Promise promise) {
		runOnMain(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "Audio module invalidated");
				return;
			}
			promise.resolve(recorderManager.getStatus(recorderId));
		});
	}

	@Override
	public void releaseRecorder(String recorderId, Promise promise) {
		runOnMain(() -> {
			recorderManager.release(recorderId);
			promise.resolve(null);
		});
	}

	// =========================================================================
	// Invalidate
	// =========================================================================

	@Override
	public void invalidate() {
		super.invalidate();
		getReactApplicationContext().removeLifecycleEventListener(this);
		runOnMain(() -> {
			if (invalidated) {
				return;
			}
			invalidated = true;
			List<Promise> pending = new ArrayList<>(pendingPermissionPromises);
			pendingPermissionPromises.clear();
			for (Promise p : pending) {
				p.reject("ECANCELLED", "Audio module invalidated");
			}
			nowPlayingManager.invalidate();
			soundPool.invalidate();
			recorderManager.invalidate();
			for (AudioPlayerInstance player : players.values()) {
				player.release();
			}
			players.clear();
			focusCoordinator.invalidate();
			cleanupExecutor.shutdownNow();
		});
	}
}
