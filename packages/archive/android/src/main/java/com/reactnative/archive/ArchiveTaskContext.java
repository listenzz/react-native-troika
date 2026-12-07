package com.reactnative.archive;

import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.concurrent.atomic.AtomicBoolean;

final class ArchiveTaskContext {

	interface ProgressEmitter {
		void emit(
			@NonNull String taskId,
			@NonNull String operation,
			@NonNull String currentEntry,
			long processedEntries,
			long totalEntries,
			long processedBytes,
			long totalBytes,
			double progress
		);
	}

	private final String taskId;
	private volatile String operation;
	private final boolean emitProgress;
	private final long progressIntervalMs;
	@Nullable
	private final ProgressEmitter emitter;
	private final AtomicBoolean cancelled = new AtomicBoolean(false);
	private long lastEmitTimeMs = 0L;

	ArchiveTaskContext(
		@NonNull String taskId,
		@NonNull String operation,
		boolean emitProgress,
		long progressIntervalMs,
		@Nullable ProgressEmitter emitter
	) {
		this.taskId = taskId;
		this.operation = operation;
		this.emitProgress = emitProgress;
		this.progressIntervalMs = progressIntervalMs > 0 ? progressIntervalMs : 100L;
		this.emitter = emitter;
	}

	@NonNull
	String getTaskId() {
		return taskId;
	}

	void setOperation(@NonNull String operation) {
		this.operation = operation;
	}

	void cancel() {
		cancelled.set(true);
	}

	boolean isCancelled() {
		return cancelled.get();
	}

	void checkCancelled() throws ArchiveException {
		if (cancelled.get() || Thread.currentThread().isInterrupted()) {
			throw new ArchiveException("ECANCELLED", "Archive task cancelled");
		}
	}

	void reportProgress(
		@NonNull String currentEntry,
		long processedEntries,
		long totalEntries,
		long processedBytes,
		long totalBytes,
		boolean force
	) {
		if (!emitProgress || emitter == null || cancelled.get()) {
			return;
		}
		long now = SystemClock.elapsedRealtime();
		synchronized (this) {
			if (!force && lastEmitTimeMs != 0L && (now - lastEmitTimeMs) < progressIntervalMs) {
				return;
			}
			lastEmitTimeMs = now;
		}

		double progress = -1.0;
		if (totalBytes > 0) {
			progress = (double) processedBytes / (double) totalBytes;
			if (progress < 0.0) {
				progress = 0.0;
			} else if (progress > 1.0) {
				progress = 1.0;
			}
		} else if (totalEntries > 0) {
			progress = (double) processedEntries / (double) totalEntries;
			if (progress < 0.0) {
				progress = 0.0;
			} else if (progress > 1.0) {
				progress = 1.0;
			}
		} else if (totalBytes == 0) {
			progress = force ? 1.0 : 0.0;
		} else if (force) {
			progress = 1.0;
		}

		emitter.emit(
			taskId,
			operation,
			currentEntry,
			processedEntries,
			totalEntries,
			processedBytes,
			totalBytes,
			progress
		);
	}
}
