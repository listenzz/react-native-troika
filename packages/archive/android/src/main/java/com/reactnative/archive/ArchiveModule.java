package com.reactnative.archive;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class ArchiveModule extends NativeArchiveSpec {

	public static final String NAME = "RNArchive";

	private final Context appContext;
	private final ThreadPoolExecutor executor;
	private final Object lifecycleLock = new Object();
	private final ConcurrentHashMap<String, ArchiveTaskContext> activeTasks = new ConcurrentHashMap<>();
	private volatile boolean invalidated = false;

	public ArchiveModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
		this.appContext = reactContext.getApplicationContext();
		int maxThreads = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors()));
		AtomicInteger threadSeq = new AtomicInteger(1);
		ThreadFactory factory = r -> {
			Thread t = new Thread(r, "sdcx-archive-" + threadSeq.getAndIncrement());
			t.setDaemon(true);
			return t;
		};
		this.executor = new ThreadPoolExecutor(
			maxThreads,
			maxThreads,
			30L,
			TimeUnit.SECONDS,
			new LinkedBlockingQueue<>(),
			factory
		);
		this.executor.allowCoreThreadTimeOut(true);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	private void emitProgress(
		@NonNull String taskId,
		@NonNull String operation,
		@NonNull String currentEntry,
		long processedEntries,
		long totalEntries,
		long processedBytes,
		long totalBytes,
		double progress
	) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		WritableMap event = Arguments.createMap();
		event.putString("taskId", taskId);
		event.putString("operation", operation);
		event.putString("currentEntry", currentEntry);
		event.putDouble("processedEntries", (double) processedEntries);
		event.putDouble("totalEntries", (double) totalEntries);
		event.putDouble("processedBytes", (double) processedBytes);
		event.putDouble("totalBytes", (double) totalBytes);
		event.putDouble("progress", progress);
		try {
			emitOnArchiveProgress(event);
		} catch (RuntimeException ignored) {
			// Ignore late progress if catalyst/runtime tore down concurrently.
		}
	}

	private interface CancellableWork {
		void run(@NonNull ArchiveTaskContext ctx) throws Throwable;
	}

	private void submitTask(
		@NonNull String taskId,
		@NonNull String operation,
		@Nullable ReadableMap options,
		@NonNull Promise promise,
		@NonNull CancellableWork work
	) {
		boolean emitProgress = ArchiveUtils.optBool(options, "emitProgress", false);
		long intervalMs = ArchiveUtils.optLong(options, "progressIntervalMs", 100L);
		ArchiveTaskContext ctx = new ArchiveTaskContext(
			taskId,
			operation,
			emitProgress,
			intervalMs,
			this::emitProgress
		);

		synchronized (lifecycleLock) {
			if (invalidated) {
				promise.reject("ECANCELLED", "Archive module invalidated");
				return;
			}
			activeTasks.put(taskId, ctx);
			try {
				executor.execute(() -> {
					try {
						ctx.checkCancelled();
						work.run(ctx);
					} catch (Throwable t) {
						rejectError(promise, t);
					} finally {
						activeTasks.remove(taskId);
					}
				});
			} catch (RejectedExecutionException e) {
				activeTasks.remove(taskId);
				promise.reject("ECANCELLED", "Archive module invalidated", e);
			}
		}
	}

	private void rejectError(@NonNull Promise promise, @NonNull Throwable t) {
		if (t instanceof ArchiveException) {
			ArchiveException ae = (ArchiveException) t;
			promise.reject(ae.getCode(), ae.getMessage(), ae);
		} else {
			promise.reject("EIO", t.getMessage() != null ? t.getMessage() : t.toString(), t);
		}
	}

	@Override
	public void detectFormat(String path, Promise promise) {
		synchronized (lifecycleLock) {
			if (invalidated) {
				promise.reject("ECANCELLED", "Archive module invalidated");
				return;
			}
			try {
				executor.execute(() -> {
					if (invalidated) {
						promise.reject("ECANCELLED", "Archive module invalidated");
						return;
					}
					try {
						String format = ArchiveUtils.detectFormat(appContext, path);
						promise.resolve(format);
					} catch (Throwable t) {
						rejectError(promise, t);
					}
				});
			} catch (RejectedExecutionException e) {
				promise.reject("ECANCELLED", "Archive module invalidated", e);
			}
		}
	}

	@Override
	public void listEntries(String taskId, String source, ReadableMap options, Promise promise) {
		submitTask(taskId, "list", null, promise, ctx -> {
			String requestedFormat = ArchiveUtils.optString(options, "format", "auto");
			String format = requestedFormat;
			if ("auto".equals(requestedFormat)) {
				format = ArchiveUtils.detectFormat(appContext, source);
			} else if (!"zip".equals(requestedFormat) && !"tar".equals(requestedFormat) && !"tar.gz".equals(requestedFormat)) {
				throw new ArchiveException("EINVAL", "Invalid format option: " + requestedFormat);
			}

			WritableArray entries;
			if ("zip".equals(format)) {
				entries = ZipProcessor.listEntries(appContext, source, options, ctx);
			} else if ("tar".equals(format)) {
				entries = TarProcessor.listEntries(appContext, source, false, options, ctx);
			} else if ("tar.gz".equals(format)) {
				entries = TarProcessor.listEntries(appContext, source, true, options, ctx);
			} else if ("gzip".equals(format)) {
				throw new ArchiveException("EINVAL", "Single-file GZIP archive does not contain entries");
			} else {
				throw new ArchiveException("EUNSUPPORTED", "Unsupported archive format: " + format);
			}
			promise.resolve(entries);
		});
	}

	@Override
	public void createArchive(
		String taskId,
		String format,
		ReadableArray sources,
		String destination,
		ReadableMap options,
		Promise promise
	) {
		if (!"zip".equals(format) && !"tar".equals(format) && !"tar.gz".equals(format)) {
			promise.reject("EINVAL", "Unsupported archive creation format: " + format);
			return;
		}
		submitTask(taskId, format, options, promise, ctx -> {
			WritableMap result;
			if ("zip".equals(format)) {
				result = ZipProcessor.createZip(sources, destination, options, ctx);
			} else if ("tar".equals(format)) {
				result = TarProcessor.createTar(sources, destination, false, options, ctx);
			} else {
				result = TarProcessor.createTar(sources, destination, true, options, ctx);
			}
			promise.resolve(result);
		});
	}

	@Override
	public void extract(String taskId, String source, String destination, ReadableMap options, Promise promise) {
		submitTask(taskId, "unzip", options, promise, ctx -> {
			String requestedFormat = ArchiveUtils.optString(options, "format", "auto");
			String format = requestedFormat;
			if ("auto".equals(requestedFormat)) {
				format = ArchiveUtils.detectFormat(appContext, source);
			} else if (!"zip".equals(requestedFormat) && !"tar".equals(requestedFormat) && !"tar.gz".equals(requestedFormat)) {
				throw new ArchiveException("EINVAL", "Invalid format option: " + requestedFormat);
			}

			WritableMap result;
			if ("zip".equals(format)) {
				ctx.setOperation("unzip");
				result = ZipProcessor.unzip(appContext, source, destination, options, ctx);
			} else if ("tar".equals(format)) {
				ctx.setOperation("untar");
				result = TarProcessor.extractTar(appContext, source, destination, false, options, ctx);
			} else if ("tar.gz".equals(format)) {
				ctx.setOperation("untar.gz");
				result = TarProcessor.extractTar(appContext, source, destination, true, options, ctx);
			} else if ("gzip".equals(format)) {
				throw new ArchiveException("EINVAL", "Source is a single-file GZIP stream; use gunzip() instead of extract()");
			} else {
				throw new ArchiveException("EUNSUPPORTED", "Unsupported or unrecognized archive format: " + format);
			}
			promise.resolve(result);
		});
	}

	@Override
	public void gzip(String taskId, String source, String destination, ReadableMap options, Promise promise) {
		submitTask(taskId, "gzip", options, promise, ctx -> {
			WritableMap result = GzipProcessor.gzip(appContext, source, destination, options, ctx);
			promise.resolve(result);
		});
	}

	@Override
	public void gunzip(String taskId, String source, String destination, ReadableMap options, Promise promise) {
		submitTask(taskId, "gunzip", options, promise, ctx -> {
			WritableMap result = GzipProcessor.gunzip(appContext, source, destination, options, ctx);
			promise.resolve(result);
		});
	}

	@Override
	public void cancelTask(String taskId) {
		ArchiveTaskContext ctx = activeTasks.get(taskId);
		if (ctx != null) {
			ctx.cancel();
		}
	}

	@Override
	public void invalidate() {
		List<ArchiveTaskContext> toCancel;
		synchronized (lifecycleLock) {
			invalidated = true;
			toCancel = new ArrayList<>(activeTasks.values());
			activeTasks.clear();
		}
		for (ArchiveTaskContext ctx : toCancel) {
			ctx.cancel();
		}
		executor.shutdownNow();
		super.invalidate();
	}
}
