package com.reactnative.audio;

import android.content.Context;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

final class AudioRecorderManager {

	interface StatusListener {
		void onRecorderStatus(@NonNull WritableMap status);
	}

	private static final class SavedResult {
		final String uri;
		final double duration;
		final long fileSize;
		final String format;
		final int sampleRate;
		final int channels;
		final String stopReason;

		SavedResult(
			@NonNull String uri,
			double duration,
			long fileSize,
			@NonNull String format,
			int sampleRate,
			int channels,
			@NonNull String stopReason
		) {
			this.uri = uri;
			this.duration = duration;
			this.fileSize = fileSize;
			this.format = format;
			this.sampleRate = sampleRate;
			this.channels = channels;
			this.stopReason = stopReason;
		}

		@NonNull
		WritableMap toWritableMap() {
			WritableMap result = Arguments.createMap();
			result.putString("uri", uri);
			result.putDouble("duration", duration);
			result.putDouble("fileSize", (double) fileSize);
			result.putString("format", format);
			result.putDouble("sampleRate", sampleRate);
			result.putDouble("channels", channels);
			result.putString("stopReason", stopReason);
			return result;
		}
	}

	private final class RecorderInstance {
		final String recorderId;

		@Nullable
		MediaRecorder mediaRecorder;
		@Nullable
		WavAudioRecorder wavRecorder;

		// Config
		@NonNull
		String format = "m4a";
		int sampleRate = 24000;
		int channels = 1;
		int bitRate = 64000;
		boolean meteringEnabled = true;
		long meteringIntervalMs = 80L;
		double maxDuration = 0.0;
		int audioSource = MediaRecorder.AudioSource.MIC;
		@Nullable
		File outputFile;
		boolean isTempOutput = false;

		// State
		@NonNull
		String state = "idle";
		boolean isRecording = false;
		boolean isPaused = false;
		double duration = 0.0;
		double metering = -160.0;
		double peakMetering = -160.0;
		double normalizedLevel = 0.0;
		@NonNull
		String stopReason = "";
		@NonNull
		String errorCode = "";
		@NonNull
		String errorMessage = "";
		@Nullable
		SavedResult lastResult;

		long accumulatedMs = 0L;
		long segmentStartElapsedMs = 0L;
		boolean released = false;
		boolean meteringScheduled = false;

		final Runnable meteringRunnable = new Runnable() {
			@Override
			public void run() {
				meteringScheduled = false;
				if (released || !isRecording) {
					return;
				}
				updateLiveMetrics();
				if (maxDuration > 0.0 && duration >= maxDuration) {
					try {
						stopInternal("maxDuration");
					} catch (AudioException ignored) {
						// stopInternal already transitioned state & emitted error status
					}
					return;
				}
				emitStatus();
				scheduleMetering();
			}
		};

		RecorderInstance(@NonNull String recorderId) {
			this.recorderId = recorderId;
		}

		boolean isActive() {
			return isRecording || isPaused;
		}

		@Nullable
		File getActiveOutputFile() {
			return isActive() ? outputFile : null;
		}

		String ownerKey() {
			return "recorder:" + recorderId;
		}

		@NonNull
		WritableMap start(@Nullable ReadableMap options) throws AudioException {
			if (released) {
				throw new AudioException("ECANCELLED", "AudioRecorder has been released");
			}
			if (isRecording || isPaused) {
				throw new AudioException("EBUSY", "Recorder is already active");
			}
			cleanupHardware(false);

			String rawFmt = AudioUtils.optString(options, "format");
			String nextFormat = "wav".equals(rawFmt) ? "wav" : "m4a";
			int defaultRate = "wav".equals(nextFormat) ? 16000 : 24000;
			int nextSampleRate = Math.max(8000, Math.min(48000, AudioUtils.optInt(options, "sampleRate", defaultRate)));
			int nextChannels = AudioUtils.optInt(options, "channels", 1) == 2 ? 2 : 1;
			int nextBitRate = Math.max(16000, Math.min(320000, AudioUtils.optInt(options, "bitRate", 64000)));
			boolean nextMeteringEnabled = AudioUtils.optBool(options, "meteringEnabled", true);
			long nextMeteringIntervalMs = Math.max(30L, Math.min(1000L, AudioUtils.optInt(options, "meteringIntervalMs", 80)));
			double nextMaxDuration = Math.max(0.0, AudioUtils.optDouble(options, "maxDuration", 0.0));

			String srcHint = AudioUtils.optString(options, "audioSource");
			int nextAudioSource;
			if ("voiceRecognition".equals(srcHint)) {
				nextAudioSource = MediaRecorder.AudioSource.VOICE_RECOGNITION;
			} else if ("default".equals(srcHint)) {
				nextAudioSource = MediaRecorder.AudioSource.DEFAULT;
			} else {
				nextAudioSource = MediaRecorder.AudioSource.MIC;
			}

			String rawOutputPath = AudioUtils.optString(options, "outputPath");
			File nextOutputFile;
			boolean nextIsTemp;
			if (rawOutputPath != null) {
				nextOutputFile = AudioUtils.resolveOutputFile(rawOutputPath);
				File parent = nextOutputFile.getParentFile();
				if (parent != null && !parent.exists() && !parent.mkdirs()) {
					throw new AudioException("EIO", "Failed to create output directory: " + parent.getAbsolutePath());
				}
				nextIsTemp = false;
			} else {
				nextOutputFile = AudioUtils.createTempRecordingFile(appContext, nextFormat);
				nextIsTemp = true;
			}

			if (!focusCoordinator.activateOwner(ownerKey(), AudioFocusCoordinator.ROLE_RECORD, "exclusive")) {
				throw new AudioException("ESESSION", "Failed to acquire audio focus for recording");
			}

			boolean existedBefore = nextOutputFile.exists();
			WavAudioRecorder preparedWav = null;
			MediaRecorder preparedMr = null;

			try {
				if ("wav".equals(nextFormat)) {
					final WavAudioRecorder[] wavRef = new WavAudioRecorder[1];
					WavAudioRecorder wav = new WavAudioRecorder(
						nextOutputFile,
						nextSampleRate,
						nextChannels,
						nextAudioSource,
						(code, msg) -> mainHandler.post(() -> handleAsyncError(wavRef[0], code, msg))
					);
					wavRef[0] = wav;
					wav.prepare();
					preparedWav = wav;
					wav.start();
				} else {
					MediaRecorder mr = createMediaRecorder();
					preparedMr = mr;
					mr.setAudioSource(nextAudioSource);
					mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
					mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
					mr.setAudioSamplingRate(nextSampleRate);
					mr.setAudioChannels(nextChannels);
					mr.setAudioEncodingBitRate(nextBitRate);
					mr.setOutputFile(nextOutputFile.getAbsolutePath());
					mr.setOnErrorListener((r, what, extra) ->
						mainHandler.post(() -> handleAsyncError(r, "EDECODER", "MediaRecorder error (what=" + what + ", extra=" + extra + ")"))
					);
					mr.prepare();
					mr.start();
				}
			} catch (AudioException ae) {
				focusCoordinator.deactivateOwner(ownerKey());
				if (preparedWav != null) {
					preparedWav.stopQuietly(!existedBefore || nextIsTemp);
				}
				if (preparedMr != null) {
					releaseMediaRecorderQuietly(preparedMr);
				}
				if ((!existedBefore || nextIsTemp) && nextOutputFile.exists()) {
					nextOutputFile.delete();
				}
				outputFile = null;
				isTempOutput = false;
				lastResult = null;
				duration = 0.0;
				stopReason = "";
				markError(ae.getCode(), ae.getMessage() != null ? ae.getMessage() : "Failed to start recording");
				throw ae;
			} catch (Exception e) {
				focusCoordinator.deactivateOwner(ownerKey());
				if (preparedWav != null) {
					preparedWav.stopQuietly(!existedBefore || nextIsTemp);
				}
				if (preparedMr != null) {
					releaseMediaRecorderQuietly(preparedMr);
				}
				if ((!existedBefore || nextIsTemp) && nextOutputFile.exists()) {
					nextOutputFile.delete();
				}
				outputFile = null;
				isTempOutput = false;
				lastResult = null;
				duration = 0.0;
				stopReason = "";
				String msg = e.getMessage() != null ? e.getMessage() : "Failed to start recording";
				markError("EFAILED", msg);
				throw new AudioException("EFAILED", msg, e);
			}

			format = nextFormat;
			sampleRate = nextSampleRate;
			channels = nextChannels;
			bitRate = nextBitRate;
			meteringEnabled = nextMeteringEnabled;
			meteringIntervalMs = nextMeteringIntervalMs;
			maxDuration = nextMaxDuration;
			audioSource = nextAudioSource;
			outputFile = nextOutputFile;
			isTempOutput = nextIsTemp;
			wavRecorder = preparedWav;
			mediaRecorder = preparedMr;
			lastResult = null;

			state = "recording";
			isRecording = true;
			isPaused = false;
			duration = 0.0;
			accumulatedMs = 0L;
			segmentStartElapsedMs = SystemClock.elapsedRealtime();
			metering = -160.0;
			peakMetering = -160.0;
			normalizedLevel = 0.0;
			stopReason = "";
			errorCode = "";
			errorMessage = "";
			emitStatus();
			scheduleMetering();

			WritableMap res = Arguments.createMap();
			res.putString("uri", Uri.fromFile(outputFile).toString());
			return res;
		}

		void pause() throws AudioException {
			if (released || !isRecording) {
				throw new AudioException("EINVAL", "Recorder is not currently recording");
			}
			// Pause hardware first before mutating timers and state so errors leave recorder intact
			if (wavRecorder != null) {
				wavRecorder.pause();
			} else if (mediaRecorder != null) {
				try {
					mediaRecorder.pause();
				} catch (Exception e) {
					throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to pause MediaRecorder", e);
				}
			} else {
				throw new AudioException("EINVAL", "Recorder hardware unavailable");
			}

			cancelMetering();
			long now = SystemClock.elapsedRealtime();
			if (segmentStartElapsedMs > 0L && now >= segmentStartElapsedMs) {
				accumulatedMs += (now - segmentStartElapsedMs);
			}
			segmentStartElapsedMs = 0L;

			if (wavRecorder != null) {
				duration = wavRecorder.getDurationSeconds();
			} else {
				duration = accumulatedMs / 1000.0;
			}

			isRecording = false;
			isPaused = true;
			state = "paused";
			metering = -160.0;
			peakMetering = -160.0;
			normalizedLevel = 0.0;
			emitStatus();
		}

		void resume() throws AudioException {
			if (released || !isPaused) {
				throw new AudioException("EINVAL", "Recorder is not paused");
			}
			if (!focusCoordinator.activateOwner(ownerKey(), AudioFocusCoordinator.ROLE_RECORD, "exclusive")) {
				throw new AudioException("ESESSION", "Failed to re-acquire audio focus for recording");
			}
			if (wavRecorder != null) {
				wavRecorder.resume();
			} else if (mediaRecorder != null) {
				try {
					mediaRecorder.resume();
				} catch (Exception e) {
					throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to resume MediaRecorder", e);
				}
			} else {
				throw new AudioException("EINVAL", "Recorder hardware unavailable");
			}

			segmentStartElapsedMs = SystemClock.elapsedRealtime();
			isRecording = true;
			isPaused = false;
			state = "recording";
			emitStatus();
			scheduleMetering();
		}

		@NonNull
		WritableMap stopInternal(@NonNull String reason) throws AudioException {
			if (released) {
				throw new AudioException("ECANCELLED", "AudioRecorder has been released");
			}
			if (mediaRecorder == null && wavRecorder == null) {
				if ("stopped".equals(state) && lastResult != null) {
					// Idempotent stop after auto-stop (maxDuration / interrupted): preserve original result and stopReason
					return lastResult.toWritableMap();
				}
				throw new AudioException("EINVAL", "Recorder has no active recording");
			}
			cancelMetering();

			if (isRecording && segmentStartElapsedMs > 0L) {
				long now = SystemClock.elapsedRealtime();
				if (now >= segmentStartElapsedMs) {
					accumulatedMs += (now - segmentStartElapsedMs);
				}
				segmentStartElapsedMs = 0L;
			}

			boolean interrupted = "interrupted".equals(reason);

			if (wavRecorder != null) {
				WavAudioRecorder wav = wavRecorder;
				wavRecorder = null;
				try {
					wav.stop(false);
					duration = Math.max(duration, wav.getDurationSeconds());
				} catch (AudioException e) {
					releaseFocusAfterStop(interrupted);
					outputFile = null;
					lastResult = null;
					duration = 0.0;
					markError(e.getCode(), e.getMessage() != null ? e.getMessage() : "Failed finalizing WAV recording");
					throw e;
				}
			} else if (mediaRecorder != null) {
				duration = Math.max(duration, accumulatedMs / 1000.0);
				MediaRecorder mr = mediaRecorder;
				mediaRecorder = null;
				boolean stopFailed = false;
				try {
					mr.stop();
				} catch (RuntimeException e) {
					// MediaRecorder throws RuntimeException when stopped before any valid frame is written;
					// any partial file on disk lacks the MP4 moov atom and is guaranteed corrupt.
					stopFailed = true;
				} finally {
					releaseMediaRecorderQuietly(mr);
				}
				if (stopFailed) {
					if (outputFile != null && outputFile.exists()) {
						outputFile.delete();
					}
					releaseFocusAfterStop(interrupted);
					outputFile = null;
					lastResult = null;
					duration = 0.0;
					String msg = "Recording was too short to capture valid audio data";
					markError("EIO", msg);
					throw new AudioException("EIO", msg);
				}
			}

			releaseFocusAfterStop(interrupted);

			long fileSize = (outputFile != null && outputFile.exists()) ? outputFile.length() : 0L;
			if (outputFile == null || fileSize <= 0L) {
				if (outputFile != null && isTempOutput && outputFile.exists()) {
					outputFile.delete();
				}
				outputFile = null;
				lastResult = null;
				duration = 0.0;
				String msg = "Recording produced an empty audio file";
				markError("EIO", msg);
				throw new AudioException("EIO", msg);
			}

			isRecording = false;
			isPaused = false;
			state = "stopped";
			metering = -160.0;
			peakMetering = -160.0;
			normalizedLevel = 0.0;
			stopReason = reason;
			errorCode = "";
			errorMessage = "";

			String uri = Uri.fromFile(outputFile).toString();
			lastResult = new SavedResult(uri, duration, fileSize, format, sampleRate, channels, stopReason);
			emitStatus();
			return lastResult.toWritableMap();
		}

		private void releaseFocusAfterStop(boolean interrupted) {
			if (interrupted) {
				focusCoordinator.removeInterruptedOwner(ownerKey());
			} else {
				focusCoordinator.deactivateOwner(ownerKey());
			}
		}

		void cancel() {
			boolean wasActive = (mediaRecorder != null || wavRecorder != null || isRecording || isPaused);
			cancelMetering();
			cleanupHardware(wasActive);
			focusCoordinator.deactivateOwner(ownerKey());
			outputFile = null;
			isTempOutput = false;
			lastResult = null;
			isRecording = false;
			isPaused = false;
			duration = 0.0;
			accumulatedMs = 0L;
			segmentStartElapsedMs = 0L;
			metering = -160.0;
			peakMetering = -160.0;
			normalizedLevel = 0.0;
			stopReason = "";
			errorCode = "";
			errorMessage = "";
			state = "idle";
			emitStatus();
		}

		void handleInterruption() {
			if (released || (!isRecording && !isPaused)) {
				return;
			}
			try {
				stopInternal("interrupted");
			} catch (AudioException ignored) {
				// stopInternal already transitioned state & emitted error status
			}
		}

		private void handleAsyncError(@Nullable Object sourceRecorder, @NonNull String code, @NonNull String message) {
			if (released || sourceRecorder == null || (sourceRecorder != wavRecorder && sourceRecorder != mediaRecorder)) {
				return;
			}
			cancelMetering();
			cleanupHardware(isTempOutput);
			outputFile = null;
			isTempOutput = false;
			lastResult = null;
			duration = 0.0;
			stopReason = "";
			focusCoordinator.deactivateOwner(ownerKey());
			markError(code, message);
		}

		private void markError(@NonNull String code, @NonNull String message) {
			isRecording = false;
			isPaused = false;
			state = "error";
			metering = -160.0;
			peakMetering = -160.0;
			normalizedLevel = 0.0;
			errorCode = code;
			errorMessage = message;
			emitStatus();
		}

		private void updateLiveMetrics() {
			if (wavRecorder != null) {
				duration = wavRecorder.getDurationSeconds();
				if (meteringEnabled) {
					metering = wavRecorder.getAverageDb();
					peakMetering = wavRecorder.getPeakDb();
					normalizedLevel = AudioUtils.normalizeDecibels(metering);
				}
			} else if (mediaRecorder != null) {
				long elapsed = accumulatedMs;
				if (segmentStartElapsedMs > 0L) {
					elapsed += Math.max(0L, SystemClock.elapsedRealtime() - segmentStartElapsedMs);
				}
				duration = elapsed / 1000.0;
				if (meteringEnabled) {
					try {
						int amp = mediaRecorder.getMaxAmplitude();
						double db = AudioUtils.amplitudeToDecibels(amp);
						metering = db;
						peakMetering = db;
						normalizedLevel = AudioUtils.normalizeDecibels(db);
					} catch (IllegalStateException ignored) {
					}
				}
			}
		}

		private void scheduleMetering() {
			if (meteringScheduled || released || !isRecording) {
				return;
			}
			meteringScheduled = true;
			mainHandler.postDelayed(meteringRunnable, meteringIntervalMs);
		}

		private void cancelMetering() {
			meteringScheduled = false;
			mainHandler.removeCallbacks(meteringRunnable);
		}

		private void cleanupHardware(boolean deleteOutput) {
			if (wavRecorder != null) {
				wavRecorder.stopQuietly(deleteOutput);
				wavRecorder = null;
			}
			if (mediaRecorder != null) {
				MediaRecorder mr = mediaRecorder;
				mediaRecorder = null;
				try {
					mr.stop();
				} catch (Exception ignored) {
				}
				releaseMediaRecorderQuietly(mr);
			}
			if (deleteOutput && outputFile != null && outputFile.exists()) {
				outputFile.delete();
			}
		}

		@NonNull
		WritableMap statusToMap() {
			WritableMap map = Arguments.createMap();
			map.putString("recorderId", recorderId);
			map.putString("state", state);
			map.putBoolean("isRecording", isRecording);
			map.putBoolean("isPaused", isPaused);
			map.putDouble("duration", duration);
			map.putDouble("metering", metering);
			map.putDouble("peakMetering", peakMetering);
			map.putDouble("normalizedLevel", normalizedLevel);
			map.putString("uri", outputFile != null ? Uri.fromFile(outputFile).toString() : "");
			map.putString("stopReason", stopReason);
			map.putString("errorCode", errorCode);
			map.putString("errorMessage", errorMessage);
			return map;
		}

		void emitStatus() {
			if (released) {
				return;
			}
			statusListener.onRecorderStatus(statusToMap());
		}

		void release() {
			if (released) {
				return;
			}
			released = true;
			boolean wasActive = (mediaRecorder != null || wavRecorder != null || isRecording || isPaused);
			cancelMetering();
			cleanupHardware(wasActive && isTempOutput);
			focusCoordinator.deactivateOwner(ownerKey());
		}
	}

	private final Context appContext;
	private final AudioFocusCoordinator focusCoordinator;
	private final StatusListener statusListener;
	private final Handler mainHandler = new Handler(Looper.getMainLooper());
	private final Map<String, RecorderInstance> recorders = new HashMap<>();

	AudioRecorderManager(
		@NonNull Context context,
		@NonNull AudioFocusCoordinator focusCoordinator,
		@NonNull StatusListener statusListener
	) {
		this.appContext = context.getApplicationContext();
		this.focusCoordinator = focusCoordinator;
		this.statusListener = statusListener;
	}

	@SuppressWarnings("deprecation")
	private MediaRecorder createMediaRecorder() {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
			return new MediaRecorder(appContext);
		}
		return new MediaRecorder();
	}

	private static void releaseMediaRecorderQuietly(@NonNull MediaRecorder mr) {
		try {
			mr.reset();
		} catch (Exception ignored) {
		}
		try {
			mr.release();
		} catch (Exception ignored) {
		}
	}

	@NonNull
	private static WritableMap idleStatusMap(@NonNull String recorderId) {
		WritableMap map = Arguments.createMap();
		map.putString("recorderId", recorderId);
		map.putString("state", "idle");
		map.putBoolean("isRecording", false);
		map.putBoolean("isPaused", false);
		map.putDouble("duration", 0.0);
		map.putDouble("metering", -160.0);
		map.putDouble("peakMetering", -160.0);
		map.putDouble("normalizedLevel", 0.0);
		map.putString("uri", "");
		map.putString("stopReason", "");
		map.putString("errorCode", "");
		map.putString("errorMessage", "");
		return map;
	}

	private RecorderInstance ensureRecorder(@NonNull String recorderId) {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec == null) {
			rec = new RecorderInstance(recorderId);
			recorders.put(recorderId, rec);
		}
		return rec;
	}

	private boolean hasOtherActiveRecorder(@NonNull String recorderId) {
		for (Map.Entry<String, RecorderInstance> entry : recorders.entrySet()) {
			if (!entry.getKey().equals(recorderId) && entry.getValue().isActive()) {
				return true;
			}
		}
		return false;
	}

	@NonNull
	Set<String> getActiveOutputPathsSnapshot() {
		Set<String> paths = new HashSet<>();
		for (RecorderInstance rec : recorders.values()) {
			File file = rec.getActiveOutputFile();
			if (file != null) {
				try {
					paths.add(file.getCanonicalPath());
				} catch (IOException ignored) {
					paths.add(file.getAbsolutePath());
				}
			}
		}
		return paths;
	}

	@NonNull
	WritableMap start(@NonNull String recorderId, @Nullable ReadableMap options) throws AudioException {
		if (hasOtherActiveRecorder(recorderId)) {
			throw new AudioException("EBUSY", "Another audio recorder is already active");
		}
		return ensureRecorder(recorderId).start(options);
	}

	void pause(@NonNull String recorderId) throws AudioException {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec == null) {
			throw new AudioException("ENOENT", "AudioRecorder not found");
		}
		rec.pause();
	}

	void resume(@NonNull String recorderId) throws AudioException {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec == null) {
			throw new AudioException("ENOENT", "AudioRecorder not found");
		}
		rec.resume();
	}

	@NonNull
	WritableMap stop(@NonNull String recorderId) throws AudioException {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec == null) {
			throw new AudioException("ENOENT", "AudioRecorder not found");
		}
		return rec.stopInternal("user");
	}

	void cancel(@NonNull String recorderId) {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec != null) {
			rec.cancel();
		}
	}

	@NonNull
	WritableMap getStatus(@NonNull String recorderId) {
		RecorderInstance rec = recorders.get(recorderId);
		if (rec == null) {
			return idleStatusMap(recorderId);
		}
		return rec.statusToMap();
	}

	void release(@NonNull String recorderId) {
		RecorderInstance rec = recorders.remove(recorderId);
		if (rec != null) {
			rec.release();
		}
	}

	void handleInterruption() {
		for (RecorderInstance rec : recorders.values()) {
			rec.handleInterruption();
		}
	}

	void invalidate() {
		for (RecorderInstance rec : recorders.values()) {
			rec.release();
		}
		recorders.clear();
	}
}
