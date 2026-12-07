package com.reactnative.filesystem;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.modules.network.OkHttpClientProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import okhttp3.Call;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okio.BufferedSink;

final class FileSystemBackgroundManager {

	interface EventListener {
		void onBackgroundEvent(@NonNull String eventType, @NonNull BackgroundTransferRecord snapshot);
	}

	static final class NotificationSummary {
		int activeCount;
		boolean uploadOnly;
		int progressPercent;
		@NonNull
		String title = "Background Transfer";
		@NonNull
		String text = "Transferring...";
		@Nullable
		String channelId;
		@Nullable
		String channelName;
	}

	private static final class ActiveHandle {
		final AtomicBoolean pauseRequested = new AtomicBoolean(false);
		final AtomicBoolean cancelRequested = new AtomicBoolean(false);
		final AtomicBoolean timeoutRequested = new AtomicBoolean(false);
		final CountDownLatch doneLatch = new CountDownLatch(1);
		volatile Call call;

		void cancelCall() {
			Call current = call;
			if (current != null) {
				current.cancel();
			}
		}
	}

	private static volatile FileSystemBackgroundManager instance;

	static FileSystemBackgroundManager getInstance(@NonNull Context context) {
		FileSystemBackgroundManager local = instance;
		if (local == null) {
			synchronized (FileSystemBackgroundManager.class) {
				local = instance;
				if (local == null) {
					local = new FileSystemBackgroundManager(context.getApplicationContext());
					instance = local;
				}
			}
		}
		return local;
	}

	private final Context appContext;
	private final BackgroundTransferStore store;
	private final ExecutorService transferExecutor;
	private final ExecutorService controlExecutor;
	private final Object stateLock = new Object();
	private final Map<String, BackgroundTransferRecord> records = new HashMap<>();
	private final Map<String, ActiveHandle> activeHandles = new HashMap<>();
	private final ConcurrentHashMap<String, EventListener> listeners = new ConcurrentHashMap<>();
	private volatile FileSystemTransferService attachedService;

	private FileSystemBackgroundManager(@NonNull Context appContext) {
		this.appContext = appContext;
		this.store = new BackgroundTransferStore(appContext);
		this.transferExecutor = Executors.newCachedThreadPool();
		// Single-threaded serial control executor eliminates concurrent pause/resume/cancel/start races
		// and ensures startup reconciliation completes before any control operation executes.
		this.controlExecutor = Executors.newSingleThreadExecutor();
		this.controlExecutor.execute(this::loadAndReconcileOnStartup);
	}

	private void loadAndReconcileOnStartup() {
		Map<String, BackgroundTransferRecord> loaded = store.loadAll();
		boolean changed = false;
		long now = System.currentTimeMillis();

		synchronized (stateLock) {
			records.clear();
			for (BackgroundTransferRecord record : loaded.values()) {
				if ("running".equals(record.state) || "pending".equals(record.state)) {
					if ("download".equals(record.direction)) {
						File part = record.partFilePath != null ? new File(record.partFilePath) : null;
						long existingBytes = (part != null && part.exists() && part.isFile()) ? part.length() : 0L;
						record.bytesTransferred = existingBytes;
						if (record.totalBytes > 0L) {
							record.progress = Math.min(1.0, Math.max(0.0, (double) existingBytes / (double) record.totalBytes));
						} else {
							record.progress = -1.0;
						}
						record.state = "paused";
						record.updatedAt = now;
						changed = true;
					} else {
						record.state = "failed";
						record.errorCode = "ENETWORK";
						record.errorMessage = "Background upload was interrupted when app process terminated";
						record.updatedAt = now;
						changed = true;
					}
				}
				records.put(record.id, record);
			}
			if (changed) {
				store.saveAll(records);
			}
			store.cleanupOrphanPartFiles(records.values());
		}
	}

	@NonNull
	String addEventListener(@NonNull EventListener listener) {
		String token = UUID.randomUUID().toString();
		listeners.put(token, listener);
		return token;
	}

	void removeEventListener(@Nullable String token) {
		if (token != null) {
			listeners.remove(token);
		}
	}

	void attachService(@NonNull FileSystemTransferService service) {
		synchronized (stateLock) {
			attachedService = service;
		}
	}

	void detachService(@NonNull FileSystemTransferService service) {
		synchronized (stateLock) {
			if (attachedService == service) {
				attachedService = null;
			}
		}
	}

	boolean detachServiceIfIdle(@NonNull FileSystemTransferService service) {
		synchronized (stateLock) {
			for (BackgroundTransferRecord r : records.values()) {
				if ("running".equals(r.state) || "pending".equals(r.state)) {
					return false;
				}
			}
			if (attachedService == service) {
				attachedService = null;
			}
			return true;
		}
	}

	@NonNull
	NotificationSummary buildNotificationSummary() {
		NotificationSummary summary = new NotificationSummary();
		List<BackgroundTransferRecord> active = new ArrayList<>();
		synchronized (stateLock) {
			for (BackgroundTransferRecord r : records.values()) {
				if ("running".equals(r.state) || "pending".equals(r.state)) {
					active.add(r.copy());
				}
			}
		}
		summary.activeCount = active.size();
		if (active.isEmpty()) {
			return summary;
		}
		Collections.sort(active, (a, b) -> {
			int cmp = Long.compare(a.createdAt, b.createdAt);
			return cmp != 0 ? cmp : a.id.compareTo(b.id);
		});

		boolean allUploads = true;
		long sumBytes = 0L;
		long sumTotal = 0L;
		boolean hasKnownTotal = true;
		for (BackgroundTransferRecord r : active) {
			if (!"upload".equals(r.direction)) {
				allUploads = false;
			}
			if (r.totalBytes > 0L) {
				sumBytes += Math.max(0L, r.bytesTransferred);
				sumTotal += r.totalBytes;
			} else {
				hasKnownTotal = false;
			}
		}
		summary.uploadOnly = allUploads;
		if (hasKnownTotal && sumTotal > 0L) {
			summary.progressPercent = (int) Math.min(100L, Math.max(0L, Math.round(((double) sumBytes * 100.0) / (double) sumTotal)));
		} else {
			summary.progressPercent = -1;
		}

		BackgroundTransferRecord primary = active.get(0);
		summary.channelId = primary.notificationChannelId;
		summary.channelName = primary.notificationChannelName;

		if (active.size() == 1) {
			String defaultTitle = "upload".equals(primary.direction) ? "Uploading file" : "Downloading file";
			summary.title = (primary.notificationTitle != null && !primary.notificationTitle.isEmpty())
				? primary.notificationTitle
				: defaultTitle;
			String baseText = (primary.notificationText != null && !primary.notificationText.isEmpty())
				? primary.notificationText
				: ("upload".equals(primary.direction) ? "Uploading in background" : "Downloading in background");
			summary.text = summary.progressPercent >= 0
				? (baseText + " · " + summary.progressPercent + "%")
				: baseText;
		} else {
			summary.title = allUploads
				? ("Uploading " + active.size() + " files")
				: ("Background transfers (" + active.size() + ")");
			summary.text = summary.progressPercent >= 0
				? (active.size() + " active transfers · " + summary.progressPercent + "%")
				: (active.size() + " active transfers");
		}
		return summary;
	}

	void handleServiceTimeout() {
		List<ActiveHandle> handlesToStop = new ArrayList<>();
		synchronized (stateLock) {
			for (Map.Entry<String, ActiveHandle> entry : activeHandles.entrySet()) {
				BackgroundTransferRecord record = records.get(entry.getKey());
				ActiveHandle handle = entry.getValue();
				if (record != null && "download".equals(record.direction) && !record.ephemeral) {
					handle.pauseRequested.set(true);
				} else {
					handle.timeoutRequested.set(true);
				}
				handlesToStop.add(handle);
			}
		}
		for (ActiveHandle handle : handlesToStop) {
			handle.cancelCall();
		}
	}

	private void ensureForegroundServiceStarted() {
		FileSystemTransferService current;
		synchronized (stateLock) {
			current = attachedService;
		}
		if (current != null && current.isAcceptingUpdates()) {
			current.onTransfersUpdated(true);
			return;
		}
		Intent intent = new Intent(appContext, FileSystemTransferService.class);
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
				appContext.startForegroundService(intent);
			} else {
				appContext.startService(intent);
			}
		} catch (RuntimeException ignored) {
			// On Android 12+ if started while already backgrounded, continue executing in-process without crashing.
		}
	}

	private void notifyService(boolean force) {
		FileSystemTransferService service;
		synchronized (stateLock) {
			service = attachedService;
		}
		if (service != null && service.isAcceptingUpdates()) {
			service.onTransfersUpdated(force);
		}
	}

	private void emitEvent(@NonNull String eventType, @NonNull BackgroundTransferRecord snapshot) {
		for (EventListener listener : listeners.values()) {
			listener.onBackgroundEvent(eventType, snapshot);
		}
	}

	void startBackgroundDownload(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@Nullable String ownerToken,
		@NonNull Promise promise
	) {
		controlExecutor.execute(() -> {
			try {
				if (taskId.isEmpty()) {
					promise.reject("EINVAL", "Background task id must not be empty");
					return;
				}
				String url = FileSystemUtils.getString(options, "url", "");
				FileSystemUtils.validateHttpUrl(url);
				String destPath = FileSystemUtils.normalizeFilePath(FileSystemUtils.getString(options, "destination", ""));
				File destFile = new File(destPath);
				if (destFile.exists() && destFile.isDirectory()) {
					promise.reject("EISDIR", "Destination is a directory: " + destPath);
					return;
				}
				String method = FileSystemUtils.getString(options, "method", "GET").toUpperCase(Locale.US);
				if (method.isEmpty()) {
					method = "GET";
				}

				long now = System.currentTimeMillis();
				boolean ephemeral = FileSystemUtils.getBool(options, "ephemeral", false);
				if (ephemeral && ownerToken != null && !listeners.containsKey(ownerToken)) {
					promise.reject("ECANCELLED", "FileSystem module invalidated");
					return;
				}
				BackgroundTransferRecord record = new BackgroundTransferRecord();
				record.id = taskId;
				record.direction = "download";
				record.state = "running";
				record.url = url;
				record.method = method;
				record.destination = destPath;
				record.headers = readStringMap(options, "headers");
				record.metadata = readStringMap(options, "metadata");
				record.atomic = FileSystemUtils.getBool(options, "atomic", true);
				record.createParentDirectories = FileSystemUtils.getBool(options, "createParentDirectories", true);
				record.progressIntervalMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "progressIntervalMs", 100.0));
				record.maxErrorBodyBytes = Math.max(0, (int) FileSystemUtils.getDouble(options, "maxErrorBodyBytes", 16384.0));
				record.allowsCellular = FileSystemUtils.getBool(options, "allowsCellular", true);
				record.discretionary = FileSystemUtils.getBool(options, "discretionary", false);
				record.ephemeral = ephemeral;
				record.ownerToken = ephemeral ? ownerToken : null;
				applyNotificationOptions(record, options);
				record.partFilePath = store.partFileForTaskId(taskId).getAbsolutePath();
				record.bytesTransferred = 0L;
				record.totalBytes = -1L;
				record.progress = -1.0;
				record.createdAt = now;
				record.updatedAt = now;

				ActiveHandle handle = new ActiveHandle();
				BackgroundTransferRecord snapshot;
				synchronized (stateLock) {
					BackgroundTransferRecord existing = records.get(taskId);
					if (existing != null && !existing.isTerminal()) {
						promise.reject("EEXIST", "Active background task already exists with id: " + taskId);
						return;
					}
					if (existing != null) {
						deletePartQuietly(existing.partFilePath);
					}
					deletePartQuietly(record.partFilePath);
					records.put(taskId, record);
					activeHandles.put(taskId, handle);
					if (!record.ephemeral) {
						store.saveAll(records);
					}
					snapshot = record.copy();
				}

				ensureForegroundServiceStarted();
				emitEvent("state", snapshot);
				promise.resolve(snapshot.toWritableMap());
				transferExecutor.execute(() -> runDownload(taskId, handle));
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage() != null ? e.getMessage() : "Failed starting background download", e);
			}
		});
	}

	void startBackgroundUpload(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@Nullable String ownerToken,
		@NonNull Promise promise
	) {
		controlExecutor.execute(() -> {
			try {
				if (taskId.isEmpty()) {
					promise.reject("EINVAL", "Background task id must not be empty");
					return;
				}
				String url = FileSystemUtils.getString(options, "url", "");
				FileSystemUtils.validateHttpUrl(url);
				String filePath = FileSystemUtils.getString(options, "filePath", "");
				if (filePath.isEmpty()) {
					promise.reject("EINVAL", "Upload filePath must not be empty");
					return;
				}
				long contentLength = FileSystemUtils.resolveContentLength(appContext, filePath);

				String mode = FileSystemUtils.getString(options, "mode", "binary").toLowerCase(Locale.US);
				String defaultMethod = "multipart".equals(mode) ? "POST" : "PUT";
				String method = FileSystemUtils.getString(options, "method", defaultMethod).toUpperCase(Locale.US);
				if (method.isEmpty()) {
					method = defaultMethod;
				}
				String mimeType = FileSystemUtils.getString(options, "mimeType", "application/octet-stream");
				if (mimeType.isEmpty()) {
					mimeType = "application/octet-stream";
				}

				long now = System.currentTimeMillis();
				boolean ephemeral = FileSystemUtils.getBool(options, "ephemeral", false);
				if (ephemeral && ownerToken != null && !listeners.containsKey(ownerToken)) {
					promise.reject("ECANCELLED", "FileSystem module invalidated");
					return;
				}
				BackgroundTransferRecord record = new BackgroundTransferRecord();
				record.id = taskId;
				record.direction = "upload";
				record.state = "running";
				record.url = url;
				record.method = method;
				record.filePath = FileSystemUtils.isContentUri(filePath)
					? filePath
					: FileSystemUtils.normalizeFilePath(filePath);
				record.headers = readStringMap(options, "headers");
				record.metadata = readStringMap(options, "metadata");
				record.mode = mode;
				record.fieldName = FileSystemUtils.getString(options, "fieldName", "file");
				if (record.fieldName.isEmpty()) {
					record.fieldName = "file";
				}
				record.fileName = FileSystemUtils.getString(options, "fileName", "");
				record.mimeType = mimeType;
				record.fields = readStringMap(options, "fields");
				record.progressIntervalMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "progressIntervalMs", 100.0));
				record.maxResponseBodyBytes = Math.max(0, (int) FileSystemUtils.getDouble(options, "maxResponseBodyBytes", 65536.0));
				record.allowsCellular = FileSystemUtils.getBool(options, "allowsCellular", true);
				record.discretionary = FileSystemUtils.getBool(options, "discretionary", false);
				record.ephemeral = ephemeral;
				record.ownerToken = ephemeral ? ownerToken : null;
				applyNotificationOptions(record, options);
				record.bytesTransferred = 0L;
				record.totalBytes = contentLength;
				record.progress = contentLength > 0L ? 0.0 : -1.0;
				record.createdAt = now;
				record.updatedAt = now;

				ActiveHandle handle = new ActiveHandle();
				BackgroundTransferRecord snapshot;
				synchronized (stateLock) {
					BackgroundTransferRecord existing = records.get(taskId);
					if (existing != null && !existing.isTerminal()) {
						promise.reject("EEXIST", "Active background task already exists with id: " + taskId);
						return;
					}
					if (existing != null) {
						deletePartQuietly(existing.partFilePath);
					}
					records.put(taskId, record);
					activeHandles.put(taskId, handle);
					if (!record.ephemeral) {
						store.saveAll(records);
					}
					snapshot = record.copy();
				}

				ensureForegroundServiceStarted();
				emitEvent("state", snapshot);
				promise.resolve(snapshot.toWritableMap());
				transferExecutor.execute(() -> runUpload(taskId, handle));
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage() != null ? e.getMessage() : "Failed starting background upload", e);
			}
		});
	}

	void cancelEphemeralTasksForOwner(@Nullable String ownerToken) {
		if (ownerToken == null || ownerToken.isEmpty()) {
			return;
		}
		controlExecutor.execute(() -> {
			List<ActiveHandle> handlesToCancel = new ArrayList<>();
			synchronized (stateLock) {
				List<String> toRemove = new ArrayList<>();
				for (BackgroundTransferRecord r : records.values()) {
					if (r.ephemeral && ownerToken.equals(r.ownerToken)) {
						toRemove.add(r.id);
					}
				}
				for (String id : toRemove) {
					ActiveHandle handle = activeHandles.remove(id);
					if (handle != null) {
						handle.cancelRequested.set(true);
						handlesToCancel.add(handle);
					}
					BackgroundTransferRecord removed = records.remove(id);
					if (removed != null) {
						deletePartQuietly(removed.partFilePath);
					}
				}
			}
			for (ActiveHandle handle : handlesToCancel) {
				handle.cancelCall();
			}
			notifyService(true);
		});
	}

	void getBackgroundTasks(@NonNull Promise promise) {
		controlExecutor.execute(() -> {
			List<BackgroundTransferRecord> list = new ArrayList<>();
			synchronized (stateLock) {
				for (BackgroundTransferRecord r : records.values()) {
					if (!r.ephemeral) {
						list.add(r.copy());
					}
				}
			}
			Collections.sort(list, (a, b) -> {
				int cmp = Long.compare(b.createdAt, a.createdAt);
				return cmp != 0 ? cmp : a.id.compareTo(b.id);
			});
			WritableArray result = Arguments.createArray();
			for (BackgroundTransferRecord r : list) {
				result.pushMap(r.toWritableMap());
			}
			promise.resolve(result);
		});
	}

	void getBackgroundTask(@NonNull String taskId, @NonNull Promise promise) {
		controlExecutor.execute(() -> {
			BackgroundTransferRecord snapshot = null;
			synchronized (stateLock) {
				BackgroundTransferRecord r = records.get(taskId);
				if (r != null && !r.ephemeral) {
					snapshot = r.copy();
				}
			}
			promise.resolve(snapshot != null ? snapshot.toWritableMap() : null);
		});
	}

	void pauseBackgroundTask(@NonNull String taskId, @NonNull Promise promise) {
		controlExecutor.execute(() -> {
			ActiveHandle handle = null;
			BackgroundTransferRecord targetRecord = null;
			BackgroundTransferRecord immediatePaused = null;
			synchronized (stateLock) {
				BackgroundTransferRecord r = records.get(taskId);
				if (r == null) {
					promise.reject("ENOENT", "Background task not found: " + taskId);
					return;
				}
				if (!"download".equals(r.direction)) {
					promise.reject("EINVAL", "Pause is only supported for download tasks");
					return;
				}
				if ("paused".equals(r.state)) {
					promise.resolve(r.copy().toWritableMap());
					return;
				}
				if (!"running".equals(r.state)) {
					promise.reject("EINVAL", "Cannot pause task in state: " + r.state);
					return;
				}
				targetRecord = r;
				handle = activeHandles.get(taskId);
				if (handle != null) {
					handle.pauseRequested.set(true);
				} else {
					r.state = "paused";
					r.updatedAt = System.currentTimeMillis();
					if (!r.ephemeral) {
						store.saveAll(records);
					}
					immediatePaused = r.copy();
				}
			}

			if (immediatePaused != null) {
				emitEvent("state", immediatePaused);
				notifyService(true);
				promise.resolve(immediatePaused.toWritableMap());
				return;
			}

			handle.cancelCall();
			awaitQuietly(handle.doneLatch, 10_000L);

			BackgroundTransferRecord snapshot;
			synchronized (stateLock) {
				BackgroundTransferRecord current = records.get(taskId);
				if (current == null || current != targetRecord || "cancelled".equals(current.state)) {
					promise.reject("ECANCELLED", "Transfer was cancelled while pausing");
					return;
				}
				snapshot = current.copy();
			}
			promise.resolve(snapshot.toWritableMap());
		});
	}

	void resumeBackgroundTask(@NonNull String taskId, @NonNull Promise promise) {
		controlExecutor.execute(() -> {
			ActiveHandle newHandle;
			BackgroundTransferRecord snapshot;
			synchronized (stateLock) {
				BackgroundTransferRecord r = records.get(taskId);
				if (r == null) {
					promise.reject("ENOENT", "Background task not found: " + taskId);
					return;
				}
				if (!"download".equals(r.direction)) {
					promise.reject("EINVAL", "Resume is only supported for download tasks");
					return;
				}
				if ("running".equals(r.state)) {
					promise.resolve(r.copy().toWritableMap());
					return;
				}
				if (!"paused".equals(r.state) && !"failed".equals(r.state)) {
					promise.reject("EINVAL", "Cannot resume task in state: " + r.state);
					return;
				}
				if (r.partFilePath == null || r.partFilePath.isEmpty()) {
					r.partFilePath = store.partFileForTaskId(taskId).getAbsolutePath();
				}
				File partFile = new File(r.partFilePath);
				long existingBytes = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
				r.bytesTransferred = existingBytes;
				r.progress = r.totalBytes > 0L
					? Math.min(1.0, Math.max(0.0, (double) existingBytes / (double) r.totalBytes))
					: -1.0;
				r.state = "running";
				r.errorCode = null;
				r.errorMessage = null;
				r.downloadResult = null;
				r.updatedAt = System.currentTimeMillis();

				newHandle = new ActiveHandle();
				activeHandles.put(taskId, newHandle);
				if (!r.ephemeral) {
					store.saveAll(records);
				}
				snapshot = r.copy();
			}

			ensureForegroundServiceStarted();
			emitEvent("state", snapshot);
			promise.resolve(snapshot.toWritableMap());
			transferExecutor.execute(() -> runDownload(taskId, newHandle));
		});
	}

	void cancelBackgroundTask(@NonNull String taskId, @NonNull Promise promise) {
		controlExecutor.execute(() -> {
			ActiveHandle handle;
			BackgroundTransferRecord targetRecord;
			synchronized (stateLock) {
				BackgroundTransferRecord r = records.get(taskId);
				if (r == null || r.isTerminal()) {
					promise.resolve(null);
					return;
				}
				targetRecord = r;
				handle = activeHandles.get(taskId);
				if (handle != null) {
					handle.cancelRequested.set(true);
				}
			}

			if (handle != null) {
				handle.cancelCall();
				awaitQuietly(handle.doneLatch, 10_000L);
			}

			BackgroundTransferRecord snapshot = null;
			synchronized (stateLock) {
				BackgroundTransferRecord current = records.get(taskId);
				if (current != null && current == targetRecord && !current.isTerminal()) {
					deletePartQuietly(current.partFilePath);
					current.state = "cancelled";
					current.errorCode = "ECANCELLED";
					current.errorMessage = "Transfer cancelled";
					current.updatedAt = System.currentTimeMillis();
					if (activeHandles.get(taskId) == handle) {
						activeHandles.remove(taskId);
					}
					if (!current.ephemeral) {
						store.saveAll(records);
					}
					snapshot = current.copy();
				}
			}
			if (snapshot != null) {
				emitEvent("cancelled", snapshot);
			}
			notifyService(true);
			promise.resolve(null);
		});
	}

	void removeBackgroundTask(@NonNull String taskId, @NonNull Promise promise) {
		controlExecutor.execute(() -> {
			ActiveHandle handle;
			BackgroundTransferRecord targetRecord;
			synchronized (stateLock) {
				BackgroundTransferRecord r = records.get(taskId);
				if (r == null) {
					promise.resolve(null);
					return;
				}
				targetRecord = r;
				handle = activeHandles.get(taskId);
				if (handle != null) {
					handle.cancelRequested.set(true);
				}
			}

			if (handle != null) {
				handle.cancelCall();
				awaitQuietly(handle.doneLatch, 10_000L);
			}

			synchronized (stateLock) {
				BackgroundTransferRecord current = records.get(taskId);
				if (current != null && current == targetRecord) {
					boolean wasEphemeral = current.ephemeral;
					records.remove(taskId);
					if (activeHandles.get(taskId) == handle) {
						activeHandles.remove(taskId);
					}
					deletePartQuietly(current.partFilePath);
					if (!wasEphemeral) {
						store.saveAll(records);
					}
				}
			}
			notifyService(true);
			promise.resolve(null);
		});
	}

	void clearFinishedBackgroundTasks(@NonNull Promise promise) {
		controlExecutor.execute(() -> {
			synchronized (stateLock) {
				List<String> toRemove = new ArrayList<>();
				for (BackgroundTransferRecord r : records.values()) {
					if (!r.ephemeral && r.isTerminal()) {
						toRemove.add(r.id);
					}
				}
				for (String id : toRemove) {
					BackgroundTransferRecord removed = records.remove(id);
					if (removed != null) {
						deletePartQuietly(removed.partFilePath);
					}
				}
				if (!toRemove.isEmpty()) {
					store.saveAll(records);
				}
			}
			promise.resolve(null);
		});
	}

	// =========================================================================
	// Download Execution (HTTP Range / If-Range Resumable + Atomic Replace)
	// =========================================================================

	private void runDownload(@NonNull String taskId, @NonNull ActiveHandle handle) {
		try {
			BackgroundTransferRecord cfg = snapshotRecord(taskId);
			if (cfg == null) {
				return;
			}
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
				return;
			}
			if (!cfg.allowsCellular && !isUnmeteredNetworkAvailable()) {
				finishFailed(taskId, handle, "ENETWORK", "Transfer requires an unmetered (Wi-Fi) network", true);
				return;
			}

			File partFile = cfg.partFilePath != null
				? new File(cfg.partFilePath)
				: store.partFileForTaskId(taskId);
			if (partFile.getParentFile() != null && !partFile.getParentFile().exists()) {
				//noinspection ResultOfMethodCallIgnored
				partFile.getParentFile().mkdirs();
			}

			boolean retriedFromZero = false;
			while (true) {
				long existingBytes = (partFile.exists() && partFile.isFile()) ? partFile.length() : 0L;
				Request request = buildDownloadRequest(cfg, existingBytes);
				OkHttpClient client = buildBackgroundClient();
				Call call = client.newCall(request);
				handle.call = call;

				if (handle.cancelRequested.get()) {
					call.cancel();
					finishCancelled(taskId, handle);
					return;
				}
				if (handle.pauseRequested.get()) {
					call.cancel();
					finishPaused(taskId, handle, partFile);
					return;
				}

				try (Response response = call.execute()) {
					int statusCode = response.code();

					// Handle 416 Range Not Satisfiable by restarting once from byte 0.
					if (statusCode == 416 && existingBytes > 0L && !retriedFromZero) {
						retriedFromZero = true;
						resetPartForFreshRetry(taskId, partFile);
						cfg = snapshotRecord(taskId);
						if (cfg == null) {
							return;
						}
						continue;
					}

					Map<String, String> responseHeaders = FileSystemUtils.buildHeadersStringMap(response.headers());
					ResponseBody body = response.body();
					long bodyContentLength = body != null ? body.contentLength() : -1L;

					if (statusCode >= 200 && statusCode < 300) {
						boolean isPartial = false;
						long startOffset = 0L;
						long totalLength = bodyContentLength;

						if (statusCode == 206 && existingBytes > 0L) {
							long[] parsedRange = parseContentRange(response.header("Content-Range"));
							long rangeStart = parsedRange[0];
							long parsedTotal = parsedRange[1];
							if (rangeStart >= 0L && rangeStart != existingBytes) {
								if (rangeStart == 0L) {
									// Server returned partial starting from byte 0: overwrite from start.
									isPartial = false;
									startOffset = 0L;
								} else if (!retriedFromZero) {
									// Offset mismatch: discard stale part and retry once from byte 0.
									retriedFromZero = true;
									resetPartForFreshRetry(taskId, partFile);
									cfg = snapshotRecord(taskId);
									if (cfg == null) {
										return;
									}
									continue;
								} else {
									throw new FileSystemException("EIO", "Server Content-Range offset mismatch: expected " + existingBytes + ", got " + rangeStart);
								}
							} else {
								isPartial = true;
								startOffset = existingBytes;
							}
							totalLength = parsedTotal > 0L
								? parsedTotal
								: (bodyContentLength > 0L ? startOffset + bodyContentLength : -1L);
						}

						String respEtag = response.header("ETag");
						String respLastModified = response.header("Last-Modified");
						synchronized (stateLock) {
							BackgroundTransferRecord r = records.get(taskId);
							if (r != null && activeHandles.get(taskId) == handle) {
								if (respEtag != null && !respEtag.isEmpty()) {
									r.etag = respEtag;
								}
								if (respLastModified != null && !respLastModified.isEmpty()) {
									r.lastModified = respLastModified;
								}
								r.totalBytes = totalLength;
								r.bytesTransferred = startOffset;
								r.progress = totalLength > 0L
									? Math.min(1.0, Math.max(0.0, (double) startOffset / (double) totalLength))
									: -1.0;
								r.updatedAt = System.currentTimeMillis();
								if (!r.ephemeral) {
									store.saveAll(records);
								}
							}
						}

						long bytesWritten = startOffset;
						emitProgress(taskId, bytesWritten, totalLength, true);
						long lastEmitMs = SystemClock.uptimeMillis();

						try (FileOutputStream out = new FileOutputStream(partFile, isPartial)) {
							if (body != null) {
								InputStream in = body.byteStream();
								byte[] buffer = new byte[FileSystemUtils.STREAM_BUFFER_SIZE];
								int read;
								while ((read = in.read(buffer)) != -1) {
									if (handle.cancelRequested.get()) {
										out.flush();
										throw new FileSystemException("ECANCELLED", "Download cancelled");
									}
									if (handle.timeoutRequested.get()) {
										out.flush();
										throw new SocketTimeoutException("Foreground service timeout");
									}
									if (handle.pauseRequested.get()) {
										out.flush();
										out.getFD().sync();
										throw new PauseSignalException();
									}
									out.write(buffer, 0, read);
									bytesWritten += read;

									long now = SystemClock.uptimeMillis();
									if (now - lastEmitMs >= cfg.progressIntervalMs) {
										lastEmitMs = now;
										emitProgress(taskId, bytesWritten, totalLength, false);
									}
								}
							}
							out.flush();
							out.getFD().sync();
						}

						if (handle.cancelRequested.get()) {
							finishCancelled(taskId, handle);
							return;
						}
						if (handle.pauseRequested.get()) {
							finishPaused(taskId, handle, partFile);
							return;
						}

						String destPath = cfg.destination != null ? cfg.destination : "";
						File destFile = new File(destPath);
						if (destFile.exists() && destFile.isDirectory()) {
							throw new FileSystemException("EISDIR", "Destination is a directory: " + destPath);
						}
						if (cfg.createParentDirectories) {
							FileSystemUtils.ensureParentDirectory(destFile);
						}
						movePartToDestination(partFile, destFile, cfg.atomic);

						BackgroundTransferRecord.DownloadResult dlResult = new BackgroundTransferRecord.DownloadResult();
						dlResult.statusCode = statusCode;
						dlResult.bytesWritten = bytesWritten;
						dlResult.contentLength = totalLength;
						dlResult.headers = responseHeaders;
						dlResult.path = destPath;

						BackgroundTransferRecord completedSnap = null;
						synchronized (stateLock) {
							BackgroundTransferRecord r = records.get(taskId);
							if (r != null && activeHandles.get(taskId) == handle && !handle.cancelRequested.get()) {
								activeHandles.remove(taskId);
								r.bytesTransferred = bytesWritten;
								r.totalBytes = totalLength > 0L ? totalLength : bytesWritten;
								r.progress = 1.0;
								r.downloadResult = dlResult;
								r.state = "completed";
								r.errorCode = null;
								r.errorMessage = null;
								r.updatedAt = System.currentTimeMillis();
								if (!r.ephemeral) {
									store.saveAll(records);
								}
								completedSnap = r.copy();
							}
						}
						if (completedSnap != null) {
							emitEvent("complete", completedSnap);
						} else if (handle.cancelRequested.get()) {
							finishCancelled(taskId, handle);
						}
						return;
					} else {
						// Non-2xx response: never pollute destination, capture bounded errorBody.
						deletePartQuietly(partFile.getAbsolutePath());
						BackgroundTransferRecord.DownloadResult dlResult = new BackgroundTransferRecord.DownloadResult();
						dlResult.statusCode = statusCode;
						dlResult.bytesWritten = 0L;
						dlResult.contentLength = bodyContentLength;
						dlResult.headers = responseHeaders;
						dlResult.path = cfg.destination != null ? cfg.destination : "";
						if (cfg.maxErrorBodyBytes > 0) {
							dlResult.errorBody = body != null
								? FileSystemUtils.readBoundedText(body.byteStream(), cfg.maxErrorBodyBytes)
								: "";
						}

						BackgroundTransferRecord completedSnap = null;
						synchronized (stateLock) {
							BackgroundTransferRecord r = records.get(taskId);
							if (r != null && activeHandles.get(taskId) == handle && !handle.cancelRequested.get()) {
								activeHandles.remove(taskId);
								r.bytesTransferred = 0L;
								r.totalBytes = bodyContentLength;
								r.progress = -1.0;
								r.downloadResult = dlResult;
								r.state = "completed";
								r.errorCode = null;
								r.errorMessage = null;
								r.updatedAt = System.currentTimeMillis();
								if (!r.ephemeral) {
									store.saveAll(records);
								}
								completedSnap = r.copy();
							}
						}
						if (completedSnap != null) {
							emitEvent("complete", completedSnap);
						} else if (handle.cancelRequested.get()) {
							finishCancelled(taskId, handle);
						}
						return;
					}
				}
			}
		} catch (PauseSignalException ignored) {
			BackgroundTransferRecord cfg = snapshotRecord(taskId);
			File partFile = (cfg != null && cfg.partFilePath != null)
				? new File(cfg.partFilePath)
				: store.partFileForTaskId(taskId);
			finishPaused(taskId, handle, partFile);
		} catch (FileSystemException e) {
			if (handle.cancelRequested.get() || "ECANCELLED".equals(e.getCode())) {
				finishCancelled(taskId, handle);
			} else if (handle.timeoutRequested.get()) {
				finishFailed(taskId, handle, "ETIMEOUT", "Android foreground service dataSync timeout reached", false);
			} else if (handle.pauseRequested.get()) {
				BackgroundTransferRecord cfg = snapshotRecord(taskId);
				File partFile = (cfg != null && cfg.partFilePath != null)
					? new File(cfg.partFilePath)
					: store.partFileForTaskId(taskId);
				finishPaused(taskId, handle, partFile);
			} else {
				finishFailed(taskId, handle, e.getCode(), e.getMessage() != null ? e.getMessage() : e.getCode(), true);
			}
		} catch (IllegalArgumentException e) {
			finishFailed(taskId, handle, "EINVAL", e.getMessage() != null ? e.getMessage() : "Invalid download options", false);
		} catch (IOException e) {
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
			} else if (handle.timeoutRequested.get()) {
				finishFailed(taskId, handle, "ETIMEOUT", "Android foreground service dataSync timeout reached", false);
			} else if (handle.pauseRequested.get()) {
				BackgroundTransferRecord cfg = snapshotRecord(taskId);
				File partFile = (cfg != null && cfg.partFilePath != null)
					? new File(cfg.partFilePath)
					: store.partFileForTaskId(taskId);
				finishPaused(taskId, handle, partFile);
			} else if (FileSystemUtils.isTimeoutIOException(e)) {
				finishFailed(taskId, handle, "ETIMEOUT", e.getMessage() != null ? e.getMessage() : "Download timed out", true);
			} else {
				finishFailed(taskId, handle, "ENETWORK", e.getMessage() != null ? e.getMessage() : "Download network error", true);
			}
		} catch (Exception e) {
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
			} else {
				finishFailed(taskId, handle, "EIO", e.getMessage() != null ? e.getMessage() : "Unexpected download error", true);
			}
		} finally {
			synchronized (stateLock) {
				if (activeHandles.get(taskId) == handle) {
					activeHandles.remove(taskId);
				}
			}
			handle.doneLatch.countDown();
			notifyService(true);
		}
	}

	private void resetPartForFreshRetry(@NonNull String taskId, @NonNull File partFile) {
		deletePartQuietly(partFile.getAbsolutePath());
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			if (r != null) {
				r.etag = null;
				r.lastModified = null;
				r.bytesTransferred = 0L;
				r.progress = -1.0;
			}
		}
	}

	// =========================================================================
	// Upload Execution (Binary PUT & Multipart POST Streaming)
	// =========================================================================

	private void runUpload(@NonNull String taskId, @NonNull ActiveHandle handle) {
		try {
			BackgroundTransferRecord cfg = snapshotRecord(taskId);
			if (cfg == null) {
				return;
			}
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
				return;
			}
			if (!cfg.allowsCellular && !isUnmeteredNetworkAvailable()) {
				finishFailed(taskId, handle, "ENETWORK", "Transfer requires an unmetered (Wi-Fi) network", false);
				return;
			}

			String filePath = cfg.filePath != null ? cfg.filePath : "";
			long contentLength = FileSystemUtils.resolveContentLength(appContext, filePath);

			boolean isMultipart = "multipart".equals(cfg.mode);
			String mimeType = cfg.mimeType;
			if (!isMultipart) {
				String headerContentType = findHeaderIgnoreCase(cfg.headers, "content-type");
				if (headerContentType != null && !headerContentType.isEmpty()) {
					mimeType = headerContentType;
				}
			}
			if (mimeType.isEmpty()) {
				mimeType = "application/octet-stream";
			}

			long[] bytesSentHolder = new long[]{0L};
			MediaType mediaType = MediaType.parse(mimeType);
			RequestBody streamingFileBody = new BackgroundStreamingUploadBody(
				appContext,
				filePath,
				mediaType,
				contentLength,
				handle,
				bytesSentHolder,
				cfg.progressIntervalMs,
				taskId
			);

			RequestBody requestBody;
			if (isMultipart) {
				MultipartBody.Builder multipartBuilder = new MultipartBody.Builder().setType(MultipartBody.FORM);
				for (Map.Entry<String, String> entry : cfg.fields.entrySet()) {
					if (entry.getKey() != null && entry.getValue() != null) {
						multipartBuilder.addFormDataPart(entry.getKey(), entry.getValue());
					}
				}
				String fileName = cfg.fileName;
				if (fileName.isEmpty()) {
					fileName = FileSystemUtils.resolveDisplayName(appContext, filePath);
				}
				multipartBuilder.addFormDataPart(cfg.fieldName, fileName, streamingFileBody);
				requestBody = multipartBuilder.build();
			} else {
				requestBody = streamingFileBody;
			}

			Request.Builder reqBuilder = new Request.Builder()
				.url(cfg.url)
				.method(cfg.method, requestBody);
			for (Map.Entry<String, String> entry : cfg.headers.entrySet()) {
				if (entry.getKey() != null && entry.getValue() != null) {
					if (isMultipart && "content-type".equalsIgnoreCase(entry.getKey())) {
						continue;
					}
					reqBuilder.header(entry.getKey(), entry.getValue());
				}
			}

			OkHttpClient client = buildBackgroundClient();
			Call call = client.newCall(reqBuilder.build());
			handle.call = call;
			if (handle.cancelRequested.get()) {
				call.cancel();
				finishCancelled(taskId, handle);
				return;
			}

			try (Response response = call.execute()) {
				int statusCode = response.code();
				Map<String, String> responseHeaders = FileSystemUtils.buildHeadersStringMap(response.headers());
				ResponseBody body = response.body();
				String bodyText = (body != null && cfg.maxResponseBodyBytes > 0)
					? FileSystemUtils.readBoundedText(body.byteStream(), cfg.maxResponseBodyBytes)
					: "";

				BackgroundTransferRecord.UploadResult ulResult = new BackgroundTransferRecord.UploadResult();
				ulResult.statusCode = statusCode;
				ulResult.headers = responseHeaders;
				ulResult.body = bodyText;
				ulResult.bytesSent = bytesSentHolder[0];

				BackgroundTransferRecord completedSnap = null;
				synchronized (stateLock) {
					BackgroundTransferRecord r = records.get(taskId);
					if (r != null && activeHandles.get(taskId) == handle && !handle.cancelRequested.get()) {
						activeHandles.remove(taskId);
						r.bytesTransferred = bytesSentHolder[0];
						r.totalBytes = contentLength > 0L ? contentLength : bytesSentHolder[0];
						r.progress = 1.0;
						r.uploadResult = ulResult;
						r.state = "completed";
						r.errorCode = null;
						r.errorMessage = null;
						r.updatedAt = System.currentTimeMillis();
						if (!r.ephemeral) {
							store.saveAll(records);
						}
						completedSnap = r.copy();
					}
				}
				if (completedSnap != null) {
					emitEvent("complete", completedSnap);
				} else if (handle.cancelRequested.get()) {
					finishCancelled(taskId, handle);
				}
			}
		} catch (FileSystemException e) {
			if (handle.cancelRequested.get() || "ECANCELLED".equals(e.getCode())) {
				finishCancelled(taskId, handle);
			} else if (handle.timeoutRequested.get()) {
				finishFailed(taskId, handle, "ETIMEOUT", "Android foreground service dataSync timeout reached", false);
			} else {
				finishFailed(taskId, handle, e.getCode(), e.getMessage() != null ? e.getMessage() : e.getCode(), false);
			}
		} catch (IllegalArgumentException e) {
			finishFailed(taskId, handle, "EINVAL", e.getMessage() != null ? e.getMessage() : "Invalid upload options", false);
		} catch (IOException e) {
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
			} else if (handle.timeoutRequested.get()) {
				finishFailed(taskId, handle, "ETIMEOUT", "Android foreground service dataSync timeout reached", false);
			} else if (FileSystemUtils.isTimeoutIOException(e)) {
				finishFailed(taskId, handle, "ETIMEOUT", e.getMessage() != null ? e.getMessage() : "Upload timed out", false);
			} else {
				finishFailed(taskId, handle, "ENETWORK", e.getMessage() != null ? e.getMessage() : "Upload network error", false);
			}
		} catch (Exception e) {
			if (handle.cancelRequested.get()) {
				finishCancelled(taskId, handle);
			} else {
				finishFailed(taskId, handle, "EIO", e.getMessage() != null ? e.getMessage() : "Unexpected upload error", false);
			}
		} finally {
			synchronized (stateLock) {
				if (activeHandles.get(taskId) == handle) {
					activeHandles.remove(taskId);
				}
			}
			handle.doneLatch.countDown();
			notifyService(true);
		}
	}

	// =========================================================================
	// State Transition Helpers
	// =========================================================================

	private void emitProgress(@NonNull String taskId, long bytesTransferred, long totalBytes, boolean forceNotification) {
		BackgroundTransferRecord snapshot = null;
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			if (r == null || r.isTerminal() || "paused".equals(r.state)) {
				return;
			}
			r.bytesTransferred = bytesTransferred;
			if (totalBytes > 0L) {
				r.totalBytes = totalBytes;
			}
			r.progress = r.totalBytes > 0L
				? Math.min(1.0, Math.max(0.0, (double) bytesTransferred / (double) r.totalBytes))
				: -1.0;
			r.updatedAt = System.currentTimeMillis();
			snapshot = r.copy();
		}
		emitEvent("progress", snapshot);
		notifyService(forceNotification);
	}

	private void finishPaused(@NonNull String taskId, @NonNull ActiveHandle handle, @NonNull File partFile) {
		BackgroundTransferRecord snapshot = null;
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			if (r != null && activeHandles.get(taskId) == handle && !r.isTerminal()) {
				activeHandles.remove(taskId);
				long existingBytes = (partFile.exists() && partFile.isFile()) ? partFile.length() : r.bytesTransferred;
				r.bytesTransferred = existingBytes;
				r.progress = r.totalBytes > 0L
					? Math.min(1.0, Math.max(0.0, (double) existingBytes / (double) r.totalBytes))
					: -1.0;
				r.state = "paused";
				r.updatedAt = System.currentTimeMillis();
				if (!r.ephemeral) {
					store.saveAll(records);
				}
				snapshot = r.copy();
			}
		}
		if (snapshot != null) {
			emitEvent("state", snapshot);
		}
	}

	private void finishCancelled(@NonNull String taskId, @NonNull ActiveHandle handle) {
		BackgroundTransferRecord snapshot = null;
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			if (r != null && activeHandles.get(taskId) == handle && !r.isTerminal()) {
				activeHandles.remove(taskId);
				deletePartQuietly(r.partFilePath);
				r.state = "cancelled";
				r.errorCode = "ECANCELLED";
				r.errorMessage = "Transfer cancelled";
				r.updatedAt = System.currentTimeMillis();
				if (!r.ephemeral) {
					store.saveAll(records);
				}
				snapshot = r.copy();
			}
		}
		if (snapshot != null) {
			emitEvent("cancelled", snapshot);
		}
	}

	private void finishFailed(
		@NonNull String taskId,
		@NonNull ActiveHandle handle,
		@NonNull String code,
		@NonNull String message,
		boolean preservePartFile
	) {
		BackgroundTransferRecord snapshot = null;
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			if (r != null && activeHandles.get(taskId) == handle && !r.isTerminal()) {
				activeHandles.remove(taskId);
				if (!preservePartFile || r.ephemeral) {
					deletePartQuietly(r.partFilePath);
				} else if (r.partFilePath != null) {
					File part = new File(r.partFilePath);
					if (part.exists() && part.isFile()) {
						r.bytesTransferred = part.length();
						if (r.totalBytes > 0L) {
							r.progress = Math.min(1.0, Math.max(0.0, (double) r.bytesTransferred / (double) r.totalBytes));
						}
					}
				}
				r.state = "failed";
				r.errorCode = code;
				r.errorMessage = message;
				r.updatedAt = System.currentTimeMillis();
				if (!r.ephemeral) {
					store.saveAll(records);
				}
				snapshot = r.copy();
			}
		}
		if (snapshot != null) {
			emitEvent("error", snapshot);
		}
	}

	@Nullable
	private BackgroundTransferRecord snapshotRecord(@NonNull String taskId) {
		synchronized (stateLock) {
			BackgroundTransferRecord r = records.get(taskId);
			return r != null ? r.copy() : null;
		}
	}

	// =========================================================================
	// HTTP, Network & File Utilities
	// =========================================================================

	@NonNull
	private Request buildDownloadRequest(@NonNull BackgroundTransferRecord cfg, long existingBytes) {
		Request.Builder reqBuilder = new Request.Builder().url(cfg.url);
		boolean hasAcceptEncoding = false;
		for (Map.Entry<String, String> entry : cfg.headers.entrySet()) {
			if (entry.getKey() != null && entry.getValue() != null) {
				if ("accept-encoding".equalsIgnoreCase(entry.getKey())) {
					hasAcceptEncoding = true;
				}
				reqBuilder.header(entry.getKey(), entry.getValue());
			}
		}
		// Disable OkHttp transparent gzip decompression on resumable downloads unless caller explicitly set Accept-Encoding,
		// so byte offsets in the .part file match HTTP Range offsets reliably.
		if (!hasAcceptEncoding) {
			reqBuilder.header("Accept-Encoding", "identity");
		}
		if (existingBytes > 0L && "GET".equalsIgnoreCase(cfg.method)) {
			reqBuilder.header("Range", "bytes=" + existingBytes + "-");
			if (cfg.etag != null && !cfg.etag.isEmpty() && !cfg.etag.startsWith("W/")) {
				reqBuilder.header("If-Range", cfg.etag);
			} else if (cfg.lastModified != null && !cfg.lastModified.isEmpty()) {
				reqBuilder.header("If-Range", cfg.lastModified);
			}
		}
		if (!"GET".equalsIgnoreCase(cfg.method) && !"HEAD".equalsIgnoreCase(cfg.method)) {
			reqBuilder.method(cfg.method.toUpperCase(Locale.US), RequestBody.create(new byte[0], null));
		} else if ("HEAD".equalsIgnoreCase(cfg.method)) {
			reqBuilder.head();
		} else {
			reqBuilder.get();
		}
		return reqBuilder.build();
	}

	@NonNull
	private OkHttpClient buildBackgroundClient() {
		return OkHttpClientProvider.getOkHttpClient().newBuilder()
			.connectTimeout(30_000L, TimeUnit.MILLISECONDS)
			.readTimeout(60_000L, TimeUnit.MILLISECONDS)
			.writeTimeout(60_000L, TimeUnit.MILLISECONDS)
			.callTimeout(0L, TimeUnit.MILLISECONDS)
			.build();
	}

	private boolean isUnmeteredNetworkAvailable() {
		ConnectivityManager cm = (ConnectivityManager) appContext.getSystemService(Context.CONNECTIVITY_SERVICE);
		if (cm == null) {
			return true;
		}
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
			Network active = cm.getActiveNetwork();
			if (active == null) {
				return false;
			}
			NetworkCapabilities caps = cm.getNetworkCapabilities(active);
			if (caps != null) {
				return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
			}
		}
		return !cm.isActiveNetworkMetered();
	}

	private static void movePartToDestination(
		@NonNull File partFile,
		@NonNull File destFile,
		boolean atomic
	) throws FileSystemException {
		if (destFile.exists() && destFile.isDirectory()) {
			throw new FileSystemException("EISDIR", "Destination is a directory: " + destFile.getAbsolutePath());
		}
		if (!atomic) {
			FileSystemUtils.atomicReplace(partFile, destFile, true);
			return;
		}
		// Fast path: atomic move on same filesystem.
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			try {
				Files.move(
					partFile.toPath(),
					destFile.toPath(),
					StandardCopyOption.REPLACE_EXISTING,
					StandardCopyOption.ATOMIC_MOVE
				);
				return;
			} catch (IOException ignored) {
				// Fall through to sibling copy + atomic replace for cross-mount destinations.
			}
		}
		File sibling = FileSystemUtils.siblingTempFile(destFile, "bgdl");
		boolean replaced = false;
		try {
			FileSystemUtils.copyFileStream(partFile, sibling);
			FileSystemUtils.atomicReplace(sibling, destFile, true);
			replaced = true;
			deletePartQuietly(partFile.getAbsolutePath());
		} catch (IOException e) {
			throw new FileSystemException("EIO", "Failed finalizing downloaded file: " + e.getMessage(), e);
		} finally {
			if (!replaced) {
				deletePartQuietly(sibling.getAbsolutePath());
			}
		}
	}

	/**
	 * Parses HTTP Content-Range header (e.g. "bytes 1024-4095/8192") into [rangeStart, totalLength].
	 * Missing or unknown values are returned as -1.
	 */
	@NonNull
	private static long[] parseContentRange(@Nullable String header) {
		long[] result = new long[]{-1L, -1L};
		if (header == null || header.isEmpty()) {
			return result;
		}
		String trimmed = header.trim();
		if (trimmed.toLowerCase(Locale.US).startsWith("bytes ")) {
			String spec = trimmed.substring(6).trim();
			int slash = spec.indexOf('/');
			String rangePart = slash >= 0 ? spec.substring(0, slash).trim() : spec;
			int dash = rangePart.indexOf('-');
			if (dash > 0) {
				try {
					result[0] = Long.parseLong(rangePart.substring(0, dash).trim());
				} catch (NumberFormatException ignored) {
				}
			}
			if (slash >= 0 && slash + 1 < spec.length()) {
				String totalPart = spec.substring(slash + 1).trim();
				if (!"*".equals(totalPart)) {
					try {
						result[1] = Long.parseLong(totalPart);
					} catch (NumberFormatException ignored) {
					}
				}
			}
		}
		return result;
	}

	private static void deletePartQuietly(@Nullable String path) {
		if (path == null || path.isEmpty()) {
			return;
		}
		File file = new File(path);
		if (file.exists()) {
			//noinspection ResultOfMethodCallIgnored
			file.delete();
		}
	}

	private static void awaitQuietly(@NonNull CountDownLatch latch, long timeoutMs) {
		try {
			latch.await(timeoutMs, TimeUnit.MILLISECONDS);
		} catch (InterruptedException ignored) {
			Thread.currentThread().interrupt();
		}
	}

	@Nullable
	private static String findHeaderIgnoreCase(@NonNull Map<String, String> headers, @NonNull String target) {
		for (Map.Entry<String, String> entry : headers.entrySet()) {
			if (entry.getKey() != null && target.equalsIgnoreCase(entry.getKey())) {
				return entry.getValue();
			}
		}
		return null;
	}

	private static void applyNotificationOptions(
		@NonNull BackgroundTransferRecord record,
		@NonNull ReadableMap options
	) {
		if (!options.hasKey("notification") || options.getType("notification") != ReadableType.Map) {
			return;
		}
		ReadableMap notif = options.getMap("notification");
		if (notif == null) {
			return;
		}
		String title = FileSystemUtils.getString(notif, "title", "");
		String text = FileSystemUtils.getString(notif, "text", "");
		String channelId = FileSystemUtils.getString(notif, "channelId", "");
		String channelName = FileSystemUtils.getString(notif, "channelName", "");
		record.notificationTitle = title.isEmpty() ? null : title;
		record.notificationText = text.isEmpty() ? null : text;
		record.notificationChannelId = channelId.isEmpty() ? null : channelId;
		record.notificationChannelName = channelName.isEmpty() ? null : channelName;
	}

	@NonNull
	private static Map<String, String> readStringMap(@NonNull ReadableMap options, @NonNull String key) {
		Map<String, String> result = new HashMap<>();
		if (!options.hasKey(key) || options.getType(key) != ReadableType.Map) {
			return result;
		}
		ReadableMap map = options.getMap(key);
		if (map == null) {
			return result;
		}
		ReadableMapKeySetIterator it = map.keySetIterator();
		while (it.hasNextKey()) {
			String k = it.nextKey();
			String val = FileSystemUtils.readScalarAsString(map, k);
			if (val != null) {
				result.put(k, val);
			}
		}
		return result;
	}

	private static final class PauseSignalException extends Exception {
	}

	private final class BackgroundStreamingUploadBody extends RequestBody {

		private final Context context;
		private final String filePath;
		@Nullable
		private final MediaType contentType;
		private final long contentLength;
		private final ActiveHandle handle;
		private final long[] bytesSentHolder;
		private final long progressIntervalMs;
		private final String taskId;

		BackgroundStreamingUploadBody(
			@NonNull Context context,
			@NonNull String filePath,
			@Nullable MediaType contentType,
			long contentLength,
			@NonNull ActiveHandle handle,
			@NonNull long[] bytesSentHolder,
			long progressIntervalMs,
			@NonNull String taskId
		) {
			this.context = context;
			this.filePath = filePath;
			this.contentType = contentType;
			this.contentLength = contentLength;
			this.handle = handle;
			this.bytesSentHolder = bytesSentHolder;
			this.progressIntervalMs = progressIntervalMs;
			this.taskId = taskId;
		}

		@Nullable
		@Override
		public MediaType contentType() {
			return contentType;
		}

		@Override
		public long contentLength() {
			return contentLength;
		}

		@Override
		public void writeTo(@NonNull BufferedSink sink) throws IOException {
			InputStream in;
			try {
				in = FileSystemUtils.openReadableStream(context, filePath);
			} catch (FileSystemException e) {
				throw new IOException(e.getMessage(), e);
			}

			try (InputStream stream = in) {
				byte[] buffer = new byte[FileSystemUtils.STREAM_BUFFER_SIZE];
				long sent = 0L;
				long lastEmitMs = 0L;
				int read;
				while ((read = stream.read(buffer)) != -1) {
					if (handle.cancelRequested.get()) {
						throw new IOException("Upload cancelled");
					}
					if (handle.timeoutRequested.get()) {
						throw new SocketTimeoutException("Foreground service timeout");
					}
					sink.write(buffer, 0, read);
					sent += read;
					bytesSentHolder[0] = sent;

					long now = SystemClock.uptimeMillis();
					boolean isDone = contentLength > 0L && sent >= contentLength;
					if (isDone || now - lastEmitMs >= progressIntervalMs) {
						lastEmitMs = now;
						emitProgress(taskId, sent, contentLength, false);
					}
				}
				sink.flush();
			}
		}
	}
}
