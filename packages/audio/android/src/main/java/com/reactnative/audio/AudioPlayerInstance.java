package com.reactnative.audio;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;

import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.util.Collections;
import java.util.Map;

final class AudioPlayerInstance {

	private static final float DUCK_FACTOR = 0.2f;

	interface StatusListener {
		void onPlayerStatus(@NonNull AudioPlayerInstance player, @NonNull WritableMap status);
	}

	private final Context appContext;
	private final String playerId;
	private final AudioFocusCoordinator focusCoordinator;
	private final StatusListener statusListener;
	private final Handler mainHandler = new Handler(Looper.getMainLooper());

	@Nullable
	private MediaPlayer mediaPlayer;

	// Last source (retained to support seamless earpiece attribute reload)
	@Nullable
	private String currentSourceUri;
	private boolean currentSourceBundled = false;
	@Nullable
	private AudioUtils.SourceKind currentSourceKind;
	@NonNull
	private Map<String, String> currentSourceHeaders = Collections.emptyMap();

	// Config
	private boolean loop;
	private float volume;
	private boolean muted;
	private float rate;
	private boolean preservesPitch;
	private long progressIntervalMs;
	@NonNull
	private String audioFocusPolicy;
	private boolean playInBackground;

	// Runtime state
	@NonNull
	private String state = "idle";
	private boolean isLoaded = false;
	private boolean isPlaying = false;
	private boolean isBuffering = false;
	private boolean isSeeking = false;
	private double currentTime = 0.0;
	private double duration = 0.0;
	private double bufferedTime = 0.0;
	private boolean didJustFinish = false;
	@NonNull
	private String errorCode = "";
	@NonNull
	private String errorMessage = "";

	private boolean desiredPlaying = false;
	private boolean pausedByBackground = false;
	private boolean pausedByInterruption = false;
	private boolean ducking = false;
	private boolean hasPendingSeek = false;
	private double pendingSeekSeconds = 0.0;
	@Nullable
	private Runnable pendingSeekCompletion;
	private boolean playbackParamsApplied = false;
	@Nullable
	private String postReloadIdleState;
	private boolean released = false;
	private boolean progressScheduled = false;

	private final Runnable progressRunnable = new Runnable() {
		@Override
		public void run() {
			progressScheduled = false;
			if (released || !isPlaying || mediaPlayer == null || !isLoaded) {
				return;
			}
			if (!isSeeking) {
				try {
					int posMs = mediaPlayer.getCurrentPosition();
					if (posMs >= 0) {
						currentTime = posMs / 1000.0;
						didJustFinish = false;
						emitStatus();
					}
				} catch (IllegalStateException ignored) {
				}
			}
			scheduleProgressIfNeeded();
		}
	};

	AudioPlayerInstance(
		@NonNull Context context,
		@NonNull String playerId,
		@NonNull AudioFocusCoordinator focusCoordinator,
		@Nullable ReadableMap options,
		@NonNull StatusListener statusListener
	) {
		this.appContext = context.getApplicationContext();
		this.playerId = playerId;
		this.focusCoordinator = focusCoordinator;
		this.statusListener = statusListener;

		this.loop = AudioUtils.optBool(options, "loop", false);
		this.volume = (float) Math.max(0.0, Math.min(1.0, AudioUtils.optDouble(options, "volume", 1.0)));
		this.muted = AudioUtils.optBool(options, "muted", false);
		this.rate = (float) Math.max(0.25, Math.min(4.0, AudioUtils.optDouble(options, "rate", 1.0)));
		this.preservesPitch = AudioUtils.optBool(options, "preservesPitch", true);
		this.progressIntervalMs = Math.round(
			Math.max(50.0, Math.min(60000.0, AudioUtils.optDouble(options, "progressIntervalMs", 250.0)))
		);
		String policy = AudioUtils.optString(options, "audioFocusPolicy");
		this.audioFocusPolicy = policy != null && !policy.isEmpty() ? policy : "inherit";
		this.playInBackground = AudioUtils.optBool(options, "playInBackground", false);
	}

	@NonNull
	String getPlayerId() {
		return playerId;
	}

	boolean isPlaying() {
		return isPlaying;
	}

	boolean isLoaded() {
		return isLoaded;
	}

	double getCurrentTime() {
		return currentTime;
	}

	double getDuration() {
		return duration;
	}

	float getRate() {
		return rate;
	}

	private String ownerKey() {
		return "player:" + playerId;
	}

	private void settlePendingSeek() {
		Runnable cb = pendingSeekCompletion;
		pendingSeekCompletion = null;
		if (cb != null) {
			cb.run();
		}
	}

	void loadSource(
		@Nullable ReadableMap source,
		@Nullable ReadableMap options,
		boolean requireUri
	) throws AudioException {
		if (released) {
			throw new AudioException("ECANCELLED", "AudioPlayer has been released");
		}
		String rawUri = AudioUtils.optString(source, "uri");
		if (rawUri == null || rawUri.trim().isEmpty()) {
			if (requireUri) {
				throw new AudioException("EINVAL", "Audio source URI is empty");
			}
			return;
		}
		boolean isBundled = AudioUtils.optBool(source, "isBundledAsset", false);
		Map<String, String> headers = AudioUtils.optHeaders(source, "headers");
		boolean autoPlay = AudioUtils.optBool(options, "autoPlay", false);
		double initialPosition = Math.max(0.0, AudioUtils.optDouble(options, "initialPosition", 0.0));

		loadResolvedInternal(rawUri.trim(), isBundled, headers, autoPlay, initialPosition, null, false);
	}

	private void loadResolvedInternal(
		@NonNull String rawUri,
		boolean isBundled,
		@NonNull Map<String, String> headers,
		boolean autoPlay,
		double initialPosition,
		@Nullable String preservedIdleState,
		boolean preserveFocus
	) throws AudioException {
		AudioUtils.ResolvedSource resolved;
		try {
			resolved = AudioUtils.resolveSource(appContext, rawUri, isBundled);
		} catch (AudioException e) {
			teardownMediaPlayer();
			currentSourceUri = null;
			currentSourceKind = null;
			markError(e.getCode(), e.getMessage() != null ? e.getMessage() : "Invalid audio source");
			throw e;
		}

		currentSourceUri = rawUri;
		currentSourceBundled = isBundled;
		currentSourceKind = resolved.kind;
		currentSourceHeaders = headers;

		teardownMediaPlayer();
		cancelProgressUpdates();
		if (!preserveFocus) {
			focusCoordinator.deactivateOwner(ownerKey());
		}

		MediaPlayer mp = new MediaPlayer();
		mediaPlayer = mp;
		playbackParamsApplied = false;
		mp.setAudioAttributes(focusCoordinator.buildPlaybackAudioAttributes());

		try {
			switch (resolved.kind) {
				case FILE:
					if (resolved.file == null) {
						throw new AudioException("ENOENT", "Audio file missing");
					}
					try (FileInputStream fis = new FileInputStream(resolved.file)) {
						mp.setDataSource(fis.getFD());
					}
					break;
				case RAW_RES:
					try (AssetFileDescriptor afd = appContext.getResources().openRawResourceFd(resolved.rawResId)) {
						if (afd == null) {
							throw new AudioException("ENOENT", "Raw audio resource unavailable");
						}
						mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
					}
					break;
				case ASSET:
					if (resolved.assetPath == null) {
						throw new AudioException("ENOENT", "Asset path missing");
					}
					try (AssetFileDescriptor afd = appContext.getAssets().openFd(resolved.assetPath)) {
						mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
					}
					break;
				case CONTENT:
					if (resolved.uri == null) {
						throw new AudioException("EINVAL", "Content URI missing");
					}
					mp.setDataSource(appContext, resolved.uri);
					break;
				case HTTP:
					if (resolved.uri == null) {
						throw new AudioException("EINVAL", "HTTP URI missing");
					}
					if (headers.isEmpty()) {
						mp.setDataSource(appContext, resolved.uri);
					} else {
						mp.setDataSource(appContext, resolved.uri, headers);
					}
					break;
			}
		} catch (AudioException ae) {
			teardownMediaPlayer();
			markError(ae.getCode(), ae.getMessage() != null ? ae.getMessage() : "Audio IO error");
			throw ae;
		} catch (FileNotFoundException e) {
			teardownMediaPlayer();
			String msg = e.getMessage() != null ? e.getMessage() : "Audio resource not found";
			markError("ENOENT", msg);
			throw new AudioException("ENOENT", msg, e);
		} catch (SecurityException e) {
			teardownMediaPlayer();
			String msg = e.getMessage() != null ? e.getMessage() : "Permission denied reading audio source";
			markError("EPERMISSION", msg);
			throw new AudioException("EPERMISSION", msg, e);
		} catch (Exception e) {
			teardownMediaPlayer();
			String msg = e.getMessage() != null ? e.getMessage() : "Failed to set audio data source";
			String code = resolved.kind == AudioUtils.SourceKind.HTTP ? "ENETWORK" : "EIO";
			markError(code, msg);
			throw new AudioException(code, msg, e);
		}

		mp.setOnPreparedListener(player -> mainHandler.post(() -> onPrepared(player)));
		mp.setOnCompletionListener(player -> mainHandler.post(() -> onCompletion(player)));
		mp.setOnBufferingUpdateListener((player, percent) -> mainHandler.post(() -> onBufferingUpdate(player, percent)));
		mp.setOnSeekCompleteListener(player -> mainHandler.post(() -> onSeekComplete(player)));
		mp.setOnInfoListener((player, what, extra) -> {
			mainHandler.post(() -> onInfo(player, what));
			return false;
		});
		mp.setOnErrorListener((player, what, extra) -> {
			mainHandler.post(() -> onError(player, what, extra));
			return true;
		});

		postReloadIdleState = preservedIdleState;
		state = "loading";
		isLoaded = false;
		isPlaying = false;
		isBuffering = true;
		isSeeking = false;
		currentTime = initialPosition;
		duration = 0.0;
		bufferedTime = 0.0;
		didJustFinish = false;
		errorCode = "";
		errorMessage = "";
		desiredPlaying = autoPlay;
		pausedByBackground = false;
		pausedByInterruption = false;
		hasPendingSeek = initialPosition > 0.001;
		pendingSeekSeconds = initialPosition;

		try {
			mp.prepareAsync();
		} catch (Exception e) {
			teardownMediaPlayer();
			String msg = e.getMessage() != null ? e.getMessage() : "Failed to prepare MediaPlayer";
			markError("EFAILED", msg);
			throw new AudioException("EFAILED", msg, e);
		}

		emitStatus();
	}

	private void finishLoadedState() {
		String idleTarget = postReloadIdleState != null ? postReloadIdleState : "ready";
		postReloadIdleState = null;

		if (desiredPlaying) {
			try {
				play();
			} catch (AudioException e) {
				desiredPlaying = false;
				isPlaying = false;
				isBuffering = false;
				syncFocusActive(false);
				state = idleTarget;
				errorCode = e.getCode();
				errorMessage = e.getMessage() != null ? e.getMessage() : "Failed to start playback";
				emitStatus();
			}
		} else if ("loading".equals(state)) {
			state = idleTarget;
			emitStatus();
		}
	}

	private void onPrepared(@NonNull MediaPlayer player) {
		if (released || player != mediaPlayer) {
			return;
		}
		int durMs = 0;
		try {
			durMs = player.getDuration();
		} catch (IllegalStateException ignored) {
		}
		duration = durMs > 0 ? durMs / 1000.0 : 0.0;
		if (currentSourceKind != AudioUtils.SourceKind.HTTP) {
			bufferedTime = duration;
		}
		isLoaded = true;
		isBuffering = false;
		errorCode = "";
		errorMessage = "";
		applyVolumeInternal();

		if (hasPendingSeek) {
			double target = pendingSeekSeconds;
			hasPendingSeek = false;
			Runnable afterSeek = () -> {
				if (released || player != mediaPlayer) {
					return;
				}
				finishLoadedState();
			};
			seekTo(target, afterSeek);
			return;
		}

		finishLoadedState();
	}

	private void onBufferingUpdate(@NonNull MediaPlayer player, int percent) {
		if (released || player != mediaPlayer || duration <= 0.0) {
			return;
		}
		double next = duration * (Math.max(0, Math.min(100, percent)) / 100.0);
		if (Math.abs(next - bufferedTime) >= 0.25) {
			bufferedTime = next;
			emitStatus();
		}
	}

	private void onInfo(@NonNull MediaPlayer player, int what) {
		if (released || player != mediaPlayer || !isLoaded) {
			return;
		}
		if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) {
			if (!isBuffering) {
				isBuffering = true;
				emitStatus();
			}
		} else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) {
			if (isBuffering) {
				isBuffering = false;
				emitStatus();
			}
		}
	}

	private void onSeekComplete(@NonNull MediaPlayer player) {
		if (released || player != mediaPlayer || !isLoaded) {
			return;
		}
		boolean hadPending = isSeeking || pendingSeekCompletion != null;
		double prevTime = currentTime;
		isSeeking = false;
		try {
			int posMs = player.getCurrentPosition();
			if (posMs >= 0) {
				currentTime = posMs / 1000.0;
			}
		} catch (IllegalStateException ignored) {
		}
		Runnable cb = pendingSeekCompletion;
		pendingSeekCompletion = null;
		if (hadPending || Math.abs(currentTime - prevTime) >= 0.05) {
			emitStatus();
		}
		if (cb != null) {
			cb.run();
		}
	}

	private void onCompletion(@NonNull MediaPlayer player) {
		if (released || player != mediaPlayer) {
			return;
		}
		if (duration > 0.0) {
			currentTime = duration;
		}
		if (loop && desiredPlaying) {
			didJustFinish = true;
			emitStatus();
			didJustFinish = false;
			currentTime = 0.0;
			try {
				player.seekTo(0);
				startMediaPlayerWithParams();
				scheduleProgressIfNeeded();
			} catch (IllegalStateException e) {
				markError("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to loop playback");
			}
			return;
		}
		desiredPlaying = false;
		isPlaying = false;
		isBuffering = false;
		state = "ended";
		didJustFinish = true;
		cancelProgressUpdates();
		focusCoordinator.deactivateOwner(ownerKey());
		emitStatus();
	}

	private void onError(@NonNull MediaPlayer player, int what, int extra) {
		if (released || player != mediaPlayer) {
			return;
		}
		String code = "EFAILED";
		if (extra == MediaPlayer.MEDIA_ERROR_IO || extra == MediaPlayer.MEDIA_ERROR_TIMED_OUT) {
			code = currentSourceUri != null
				&& (AudioUtils.hasSchemePrefix(currentSourceUri, "http://")
					|| AudioUtils.hasSchemePrefix(currentSourceUri, "https://"))
				? "ENETWORK"
				: "EIO";
		} else if (extra == MediaPlayer.MEDIA_ERROR_MALFORMED || extra == MediaPlayer.MEDIA_ERROR_UNSUPPORTED) {
			code = "EDECODER";
		}
		String message = "MediaPlayer error (what=" + what + ", extra=" + extra + ")";
		markError(code, message);
	}

	private void markError(@NonNull String code, @NonNull String message) {
		cancelProgressUpdates();
		desiredPlaying = false;
		pausedByBackground = false;
		pausedByInterruption = false;
		isLoaded = false;
		isPlaying = false;
		isBuffering = false;
		isSeeking = false;
		hasPendingSeek = false;
		postReloadIdleState = null;
		state = "error";
		errorCode = code;
		errorMessage = message;
		focusCoordinator.deactivateOwner(ownerKey());
		settlePendingSeek();
		emitStatus();
	}

	private boolean syncFocusActive(boolean active) {
		if (active && !muted && volume > 0.001f) {
			return focusCoordinator.activateOwner(ownerKey(), AudioFocusCoordinator.ROLE_PLAYBACK, audioFocusPolicy);
		}
		focusCoordinator.deactivateOwner(ownerKey());
		return true;
	}

	private void applyVolumeInternal() {
		if (mediaPlayer == null) {
			return;
		}
		float effective = muted ? 0.0f : (ducking ? volume * DUCK_FACTOR : volume);
		try {
			mediaPlayer.setVolume(effective, effective);
		} catch (IllegalStateException ignored) {
		}
	}

	private void startMediaPlayerWithParams() {
		if (mediaPlayer == null) {
			return;
		}
		applyVolumeInternal();
		boolean needsParams = playbackParamsApplied || Math.abs(rate - 1.0f) > 0.001f || !preservesPitch;
		if (needsParams) {
			try {
				PlaybackParams params = mediaPlayer.getPlaybackParams();
				params.setSpeed(rate);
				params.setPitch(preservesPitch ? 1.0f : rate);
				mediaPlayer.setPlaybackParams(params);
				playbackParamsApplied = true;
				if (!mediaPlayer.isPlaying()) {
					mediaPlayer.start();
				}
				return;
			} catch (Exception ignored) {
				// Fallback to default speed start if codec/device rejects PlaybackParams
			}
		}
		mediaPlayer.start();
	}

	void play() throws AudioException {
		if (released) {
			throw new AudioException("ECANCELLED", "AudioPlayer has been released");
		}
		if (mediaPlayer == null || "error".equals(state)) {
			throw new AudioException(
				"EINVAL",
				"error".equals(state)
					? "Cannot play an AudioPlayer in error state; call replace() first"
					: "No audio source loaded"
			);
		}

		if (!isLoaded) {
			desiredPlaying = true;
			pausedByBackground = false;
			pausedByInterruption = false;
			didJustFinish = false;
			state = "loading";
			emitStatus();
			return;
		}

		if (!syncFocusActive(true)) {
			throw new AudioException("ESESSION", "Failed to acquire audio focus");
		}

		desiredPlaying = true;
		pausedByBackground = false;
		pausedByInterruption = false;
		didJustFinish = false;

		try {
			if ("ended".equals(state)) {
				currentTime = 0.0;
				mediaPlayer.seekTo(0);
			}
			startMediaPlayerWithParams();
			isPlaying = true;
			isBuffering = false;
			errorCode = "";
			errorMessage = "";
			state = "playing";
			scheduleProgressIfNeeded();
			emitStatus();
		} catch (IllegalStateException e) {
			desiredPlaying = false;
			syncFocusActive(false);
			throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to start playback", e);
		}
	}

	void pause() {
		if (released) {
			return;
		}
		desiredPlaying = false;
		pausedByBackground = false;
		pausedByInterruption = false;
		cancelProgressUpdates();
		if (mediaPlayer != null && isLoaded) {
			try {
				if (mediaPlayer.isPlaying()) {
					mediaPlayer.pause();
				}
				int posMs = mediaPlayer.getCurrentPosition();
				if (posMs >= 0) {
					currentTime = posMs / 1000.0;
				}
			} catch (IllegalStateException ignored) {
			}
		}
		isPlaying = false;
		if (isLoaded && !"ended".equals(state) && !"error".equals(state)) {
			state = "paused";
		}
		syncFocusActive(false);
		emitStatus();
	}

	void stop() {
		if (released) {
			return;
		}
		desiredPlaying = false;
		pausedByBackground = false;
		pausedByInterruption = false;
		didJustFinish = false;
		hasPendingSeek = false;
		isSeeking = false;
		postReloadIdleState = null;
		cancelProgressUpdates();
		settlePendingSeek();
		if (mediaPlayer != null && isLoaded) {
			try {
				if (mediaPlayer.isPlaying()) {
					mediaPlayer.pause();
				}
				mediaPlayer.seekTo(0);
			} catch (IllegalStateException ignored) {
			}
		}
		isPlaying = false;
		currentTime = 0.0;
		if (isLoaded) {
			state = "ready";
		} else if (mediaPlayer != null && !"error".equals(state)) {
			state = "loading";
		} else if (!"error".equals(state)) {
			state = "idle";
		}
		syncFocusActive(false);
		emitStatus();
	}

	void seekTo(double seconds, @Nullable Runnable completion) {
		if (released || mediaPlayer == null || "error".equals(state)) {
			if (completion != null) {
				completion.run();
			}
			return;
		}
		double clamped = Math.max(0.0, seconds);
		if (duration > 0.0) {
			clamped = Math.min(clamped, duration);
		}

		if (!isLoaded) {
			hasPendingSeek = true;
			pendingSeekSeconds = clamped;
			currentTime = clamped;
			emitStatus();
			if (completion != null) {
				completion.run();
			}
			return;
		}

		// Settle any previous in-flight seek Promise before starting a new seek
		settlePendingSeek();

		isSeeking = true;
		currentTime = clamped;
		didJustFinish = false;
		if ("ended".equals(state) && clamped < duration) {
			state = desiredPlaying ? "playing" : "paused";
		}
		pendingSeekCompletion = completion;
		emitStatus();

		long targetMs = Math.round(clamped * 1000.0);
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
				mediaPlayer.seekTo(targetMs, MediaPlayer.SEEK_CLOSEST);
			} else {
				mediaPlayer.seekTo((int) targetMs);
			}
		} catch (IllegalStateException e) {
			isSeeking = false;
			settlePendingSeek();
			emitStatus();
		}
	}

	void setVolume(double nextVolume) {
		if (released) {
			return;
		}
		volume = (float) Math.max(0.0, Math.min(1.0, nextVolume));
		applyVolumeInternal();
		if (isPlaying || (desiredPlaying && isLoaded)) {
			syncFocusActive(true);
		}
		emitStatus();
	}

	void setMuted(boolean nextMuted) {
		if (released) {
			return;
		}
		muted = nextMuted;
		applyVolumeInternal();
		if (isPlaying || (desiredPlaying && isLoaded)) {
			syncFocusActive(true);
		}
		emitStatus();
	}

	void setRate(double nextRate, boolean nextPreservesPitch) {
		if (released) {
			return;
		}
		rate = (float) Math.max(0.25, Math.min(4.0, nextRate));
		preservesPitch = nextPreservesPitch;
		// Only apply PlaybackParams while actively playing; calling it while paused auto-starts MediaPlayer
		if (mediaPlayer != null && isLoaded && isPlaying) {
			try {
				PlaybackParams params = mediaPlayer.getPlaybackParams();
				params.setSpeed(rate);
				params.setPitch(preservesPitch ? 1.0f : rate);
				mediaPlayer.setPlaybackParams(params);
				playbackParamsApplied = true;
			} catch (Exception ignored) {
			}
		}
		emitStatus();
	}

	void setLoop(boolean nextLoop) {
		if (released) {
			return;
		}
		loop = nextLoop;
		emitStatus();
	}

	void handleEarpieceSettingChanged() {
		if (released || currentSourceUri == null || mediaPlayer == null || "error".equals(state)) {
			return;
		}
		double savedPos = currentTime;
		if (isLoaded) {
			try {
				int posMs = mediaPlayer.getCurrentPosition();
				if (posMs >= 0) {
					savedPos = posMs / 1000.0;
				}
			} catch (IllegalStateException ignored) {
			}
		} else if (hasPendingSeek) {
			savedPos = pendingSeekSeconds;
		}
		boolean wasPlaying = isPlaying || desiredPlaying;
		boolean wasPausedByBackground = pausedByBackground;
		boolean wasPausedByInterruption = pausedByInterruption;
		boolean keepFocus = (wasPlaying && !muted && volume > 0.001f) || wasPausedByInterruption;
		String currentIdleState = "loading".equals(state) && postReloadIdleState != null ? postReloadIdleState : state;
		String preservedState = wasPlaying ? null : ("paused".equals(currentIdleState) || "ended".equals(currentIdleState) ? currentIdleState : "ready");
		try {
			loadResolvedInternal(
				currentSourceUri,
				currentSourceBundled,
				currentSourceHeaders,
				wasPlaying,
				savedPos,
				preservedState,
				keepFocus
			);
			pausedByBackground = wasPausedByBackground;
			pausedByInterruption = wasPausedByInterruption;
		} catch (AudioException ignored) {
		}
	}

	void handleHostPause() {
		if (released) {
			return;
		}
		boolean allowBg = playInBackground || focusCoordinator.isStaysActiveInBackground();
		if (!allowBg && (isPlaying || desiredPlaying)) {
			pausedByBackground = true;
			desiredPlaying = false;
			cancelProgressUpdates();
			if (mediaPlayer != null && isLoaded) {
				try {
					if (mediaPlayer.isPlaying()) {
						mediaPlayer.pause();
					}
					int posMs = mediaPlayer.getCurrentPosition();
					if (posMs >= 0) {
						currentTime = posMs / 1000.0;
					}
				} catch (IllegalStateException ignored) {
				}
			}
			isPlaying = false;
			if (isLoaded) {
				state = "paused";
			}
			syncFocusActive(false);
			emitStatus();
		}
	}

	void handleHostResume() {
		if (released) {
			return;
		}
		if (pausedByBackground) {
			pausedByBackground = false;
			try {
				play();
			} catch (AudioException ignored) {
			}
		}
	}

	void handleInterruptionBegan(boolean permanent) {
		if (released) {
			return;
		}
		if (isPlaying || desiredPlaying) {
			pausedByInterruption = !permanent;
			desiredPlaying = false;
			cancelProgressUpdates();
			if (mediaPlayer != null && isLoaded) {
				try {
					if (mediaPlayer.isPlaying()) {
						mediaPlayer.pause();
					}
					int posMs = mediaPlayer.getCurrentPosition();
					if (posMs >= 0) {
						currentTime = posMs / 1000.0;
					}
				} catch (IllegalStateException ignored) {
				}
			}
			isPlaying = false;
			if (isLoaded) {
				state = "paused";
			}
			if (permanent) {
				focusCoordinator.removeInterruptedOwner(ownerKey());
			} else {
				focusCoordinator.suspendInterruptedOwner(ownerKey());
			}
			emitStatus();
		} else if (permanent) {
			pausedByInterruption = false;
			focusCoordinator.removeInterruptedOwner(ownerKey());
		}
	}

	void clearPausedByInterruption() {
		pausedByInterruption = false;
	}

	void handleInterruptionEnded(boolean shouldResume, boolean autoResume) {
		if (released) {
			return;
		}
		if (pausedByInterruption) {
			pausedByInterruption = false;
			if (shouldResume && autoResume) {
				try {
					play();
					return;
				} catch (AudioException ignored) {
				}
			}
			// Release focus owner when not resuming so paused players do not leak focus ownership
			syncFocusActive(false);
		}
	}

	void handleDuckChanged(boolean nextDucking) {
		if (released || ducking == nextDucking) {
			return;
		}
		ducking = nextDucking;
		applyVolumeInternal();
	}

	void handleBecomingNoisy() {
		if (released) {
			return;
		}
		if (isPlaying || desiredPlaying) {
			pause();
		}
	}

	private void scheduleProgressIfNeeded() {
		if (progressScheduled || released || !isPlaying) {
			return;
		}
		progressScheduled = true;
		mainHandler.postDelayed(progressRunnable, progressIntervalMs);
	}

	private void cancelProgressUpdates() {
		progressScheduled = false;
		mainHandler.removeCallbacks(progressRunnable);
	}

	private void teardownMediaPlayer() {
		isSeeking = false;
		MediaPlayer mp = mediaPlayer;
		mediaPlayer = null;
		settlePendingSeek();
		playbackParamsApplied = false;
		if (mp != null) {
			try {
				mp.setOnPreparedListener(null);
				mp.setOnCompletionListener(null);
				mp.setOnBufferingUpdateListener(null);
				mp.setOnSeekCompleteListener(null);
				mp.setOnInfoListener(null);
				mp.setOnErrorListener(null);
				mp.reset();
			} catch (Exception ignored) {
			}
			try {
				mp.release();
			} catch (Exception ignored) {
			}
		}
	}

	@NonNull
	WritableMap statusToMap() {
		WritableMap map = Arguments.createMap();
		map.putString("playerId", playerId);
		map.putString("state", state);
		map.putBoolean("isLoaded", isLoaded);
		map.putBoolean("isPlaying", isPlaying);
		map.putBoolean("isBuffering", isBuffering);
		map.putBoolean("isSeeking", isSeeking);
		map.putDouble("currentTime", currentTime);
		map.putDouble("duration", duration);
		map.putDouble("bufferedTime", bufferedTime);
		map.putDouble("volume", volume);
		map.putBoolean("muted", muted);
		map.putDouble("rate", rate);
		map.putBoolean("loop", loop);
		map.putBoolean("didJustFinish", didJustFinish);
		map.putString("errorCode", errorCode);
		map.putString("errorMessage", errorMessage);
		return map;
	}

	private void emitStatus() {
		if (released) {
			return;
		}
		statusListener.onPlayerStatus(this, statusToMap());
	}

	void release() {
		if (released) {
			return;
		}
		released = true;
		desiredPlaying = false;
		isPlaying = false;
		cancelProgressUpdates();
		teardownMediaPlayer();
		focusCoordinator.deactivateOwner(ownerKey());
	}
}
