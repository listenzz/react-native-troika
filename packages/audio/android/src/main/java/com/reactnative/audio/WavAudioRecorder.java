package com.reactnative.audio;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.os.Process;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;

/**
 * Pure Android Framework 16-bit PCM WAV recorder using AudioRecord + 44-byte RIFF/WAVE header.
 * Supports true hardware pause/resume and real-time RMS/peak dBFS metering.
 */
final class WavAudioRecorder {

	interface ErrorCallback {
		void onError(@NonNull String code, @NonNull String message);
	}

	private final File outputFile;
	private final int sampleRate;
	private final int channels;
	private final int audioSource;
	private final ErrorCallback errorCallback;
	private final Object pauseLock = new Object();

	@Nullable
	private volatile AudioRecord audioRecord;
	@Nullable
	private volatile FileOutputStream fileOut;
	@Nullable
	private Thread captureThread;

	private volatile boolean running = false;
	private volatile boolean paused = false;
	private volatile long totalPcmBytes = 0L;
	private volatile double lastAvgDb = -160.0;
	private volatile double lastPeakDb = -160.0;
	private int bufferSizeBytes = 0;

	WavAudioRecorder(
		@NonNull File outputFile,
		int sampleRate,
		int channels,
		int audioSource,
		@NonNull ErrorCallback errorCallback
	) {
		this.outputFile = outputFile;
		this.sampleRate = sampleRate;
		this.channels = channels == 2 ? 2 : 1;
		this.audioSource = audioSource;
		this.errorCallback = errorCallback;
	}

	@SuppressLint("MissingPermission")
	void prepare() throws AudioException {
		int channelConfig = channels == 2
			? AudioFormat.CHANNEL_IN_STEREO
			: AudioFormat.CHANNEL_IN_MONO;
		int minBuf = AudioRecord.getMinBufferSize(sampleRate, channelConfig, AudioFormat.ENCODING_PCM_16BIT);
		if (minBuf <= 0) {
			throw new AudioException("EUNSUPPORTED", "Unsupported WAV recording configuration: " + sampleRate + "Hz");
		}
		bufferSizeBytes = Math.max(minBuf * 2, 4096);

		AudioRecord record = new AudioRecord(
			audioSource,
			sampleRate,
			channelConfig,
			AudioFormat.ENCODING_PCM_16BIT,
			bufferSizeBytes
		);
		if (record.getState() != AudioRecord.STATE_INITIALIZED) {
			record.release();
			throw new AudioException("EFAILED", "Failed to initialize AudioRecord");
		}

		FileOutputStream fos = null;
		try {
			File parent = outputFile.getParentFile();
			if (parent != null && !parent.exists() && !parent.mkdirs()) {
				throw new IOException("Failed to create output directory");
			}
			fos = new FileOutputStream(outputFile);
			fos.write(new byte[44]); // Placeholder for RIFF/WAVE header
			fileOut = fos;
		} catch (IOException e) {
			if (fos != null) {
				try {
					fos.close();
				} catch (IOException ignored) {
				}
			}
			record.release();
			throw new AudioException("EIO", e.getMessage() != null ? e.getMessage() : "Failed to open WAV output file", e);
		}

		audioRecord = record;
		totalPcmBytes = 0L;
		lastAvgDb = -160.0;
		lastPeakDb = -160.0;
		paused = false;
		running = false;
	}

	void start() throws AudioException {
		AudioRecord rec = audioRecord;
		if (rec == null || fileOut == null) {
			throw new AudioException("EINVAL", "WavAudioRecorder is not prepared");
		}
		try {
			rec.startRecording();
		} catch (IllegalStateException e) {
			throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to start AudioRecord", e);
		}

		running = true;
		paused = false;
		captureThread = new Thread(this::captureLoop, "sdcx-wav-recorder");
		captureThread.start();
	}

	void pause() throws AudioException {
		synchronized (pauseLock) {
			paused = true;
			lastAvgDb = -160.0;
			lastPeakDb = -160.0;
		}
		AudioRecord rec = audioRecord;
		if (rec != null) {
			try {
				if (rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
					rec.stop();
				}
			} catch (IllegalStateException e) {
				throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to pause AudioRecord", e);
			}
		}
	}

	void resume() throws AudioException {
		AudioRecord rec = audioRecord;
		if (rec == null) {
			throw new AudioException("EINVAL", "AudioRecord unavailable");
		}
		try {
			if (rec.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
				rec.startRecording();
			}
		} catch (IllegalStateException e) {
			throw new AudioException("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to resume AudioRecord", e);
		}
		synchronized (pauseLock) {
			paused = false;
			pauseLock.notifyAll();
		}
	}

	double getDurationSeconds() {
		double bytesPerSecond = (double) sampleRate * channels * 2.0;
		return bytesPerSecond > 0.0 ? totalPcmBytes / bytesPerSecond : 0.0;
	}

	double getAverageDb() {
		return paused ? -160.0 : lastAvgDb;
	}

	double getPeakDb() {
		return paused ? -160.0 : lastPeakDb;
	}

	void stop(boolean deleteFile) throws AudioException {
		synchronized (pauseLock) {
			running = false;
			paused = false;
			pauseLock.notifyAll();
		}

		AudioRecord rec = audioRecord;
		if (rec != null) {
			try {
				if (rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
					rec.stop();
				}
			} catch (Exception ignored) {
			}
		}

		Thread t = captureThread;
		captureThread = null;
		if (t != null && t != Thread.currentThread()) {
			try {
				t.join(1500);
			} catch (InterruptedException ignored) {
				Thread.currentThread().interrupt();
			}
		}

		audioRecord = null;
		if (rec != null) {
			try {
				rec.release();
			} catch (Exception ignored) {
			}
		}

		FileOutputStream fos = fileOut;
		fileOut = null;
		if (fos != null) {
			try {
				fos.flush();
				fos.close();
			} catch (IOException ignored) {
			}
		}

		if (deleteFile) {
			outputFile.delete();
			return;
		}
		if (totalPcmBytes <= 0L) {
			outputFile.delete();
			throw new AudioException("EIO", "Recording was too short to capture valid audio data");
		}
		if (!outputFile.exists()) {
			throw new AudioException("EIO", "WAV output file is missing");
		}
		try {
			writeWaveHeader(outputFile, totalPcmBytes, sampleRate, channels, 16);
		} catch (IOException e) {
			outputFile.delete();
			throw new AudioException("EIO", e.getMessage() != null ? e.getMessage() : "Failed to write WAV header", e);
		}
	}

	void stopQuietly(boolean deleteFile) {
		try {
			stop(deleteFile);
		} catch (AudioException ignored) {
		}
	}

	private void captureLoop() {
		Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
		int chunkSize = Math.max(1024, bufferSizeBytes / 2);
		byte[] buffer = new byte[chunkSize];

		while (running) {
			synchronized (pauseLock) {
				while (running && paused) {
					try {
						pauseLock.wait();
					} catch (InterruptedException ignored) {
						Thread.currentThread().interrupt();
						return;
					}
				}
			}
			if (!running) {
				break;
			}
			AudioRecord rec = audioRecord;
			FileOutputStream fos = fileOut;
			if (rec == null || fos == null) {
				break;
			}
			int bytesRead = rec.read(buffer, 0, buffer.length);
			if (bytesRead < 0) {
				if (running && !paused) {
					errorCallback.onError("EIO", "AudioRecord read failed (code=" + bytesRead + ")");
					break;
				}
				continue;
			}
			if (bytesRead == 0) {
				if (paused || !running) {
					continue;
				}
				try {
					Thread.sleep(10);
				} catch (InterruptedException ignored) {
					Thread.currentThread().interrupt();
					break;
				}
				continue;
			}
			if (paused || !running) {
				continue;
			}
			try {
				fos.write(buffer, 0, bytesRead);
				totalPcmBytes += bytesRead;
				computeMetering(buffer, bytesRead);
			} catch (IOException e) {
				if (running) {
					errorCallback.onError("EIO", e.getMessage() != null ? e.getMessage() : "Failed writing WAV PCM data");
				}
				break;
			}
		}
	}

	private void computeMetering(byte[] pcm, int length) {
		int samples = length / 2;
		if (samples <= 0) {
			return;
		}
		double sumSquares = 0.0;
		int peak = 0;
		for (int i = 0; i + 1 < length; i += 2) {
			short sample = (short) ((pcm[i] & 0xff) | (pcm[i + 1] << 8));
			int abs = Math.abs((int) sample);
			if (abs > peak) {
				peak = abs;
			}
			double norm = sample / 32768.0;
			sumSquares += norm * norm;
		}
		double rms = Math.sqrt(sumSquares / samples);
		double avgDb = rms > 1e-8 ? 20.0 * Math.log10(rms) : -160.0;
		double peakDb = peak > 0 ? 20.0 * Math.log10(Math.min(1.0, peak / 32768.0)) : -160.0;
		lastAvgDb = Math.max(-160.0, Math.min(0.0, avgDb));
		lastPeakDb = Math.max(-160.0, Math.min(0.0, peakDb));
	}

	private static void writeWaveHeader(
		@NonNull File file,
		long pcmByteLength,
		int sampleRate,
		int channels,
		int bitsPerSample
	) throws IOException {
		long totalDataLen = pcmByteLength + 36L;
		long byteRate = (long) sampleRate * channels * bitsPerSample / 8L;
		int blockAlign = channels * bitsPerSample / 8;

		byte[] header = new byte[44];
		// RIFF chunk descriptor
		header[0] = 'R';
		header[1] = 'I';
		header[2] = 'F';
		header[3] = 'F';
		writeIntLE(header, 4, (int) Math.min(Integer.MAX_VALUE, totalDataLen));
		header[8] = 'W';
		header[9] = 'A';
		header[10] = 'V';
		header[11] = 'E';
		// fmt sub-chunk
		header[12] = 'f';
		header[13] = 'm';
		header[14] = 't';
		header[15] = ' ';
		writeIntLE(header, 16, 16); // Subchunk1Size for PCM
		writeShortLE(header, 20, (short) 1); // AudioFormat = PCM
		writeShortLE(header, 22, (short) channels);
		writeIntLE(header, 24, sampleRate);
		writeIntLE(header, 28, (int) byteRate);
		writeShortLE(header, 32, (short) blockAlign);
		writeShortLE(header, 34, (short) bitsPerSample);
		// data sub-chunk
		header[36] = 'd';
		header[37] = 'a';
		header[38] = 't';
		header[39] = 'a';
		writeIntLE(header, 40, (int) Math.min(Integer.MAX_VALUE, pcmByteLength));

		try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
			raf.seek(0);
			raf.write(header);
		}
	}

	private static void writeIntLE(byte[] out, int offset, int value) {
		out[offset] = (byte) (value & 0xff);
		out[offset + 1] = (byte) ((value >> 8) & 0xff);
		out[offset + 2] = (byte) ((value >> 16) & 0xff);
		out[offset + 3] = (byte) ((value >> 24) & 0xff);
	}

	private static void writeShortLE(byte[] out, int offset, short value) {
		out[offset] = (byte) (value & 0xff);
		out[offset + 1] = (byte) ((value >> 8) & 0xff);
	}
}
