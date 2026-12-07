package com.reactnative.filesystem;

import android.content.Context;
import android.os.StatFs;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

public class FileSystemModule extends NativeFileSystemSpec {

	public static final String NAME = "RNFileSystem";

	private final Context appContext;
	private final ExecutorService ioExecutor;
	private final ExecutorService transferExecutor;
	private final FileSystemTransferManager transferManager;
	private final FileSystemBackgroundManager backgroundManager;
	private volatile String bgListenerToken;
	private volatile boolean invalidated = false;

	public FileSystemModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
		this.appContext = reactContext.getApplicationContext();
		this.ioExecutor = Executors.newFixedThreadPool(4);
		this.transferExecutor = Executors.newCachedThreadPool();
		this.transferManager = new FileSystemTransferManager(
			appContext,
			transferExecutor,
			this::emitProgress
		);
		this.backgroundManager = FileSystemBackgroundManager.getInstance(appContext);
		this.bgListenerToken = this.backgroundManager.addEventListener(this::emitBackgroundEvent);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	@Override
	protected Map<String, Object> getTypedExportedConstants() {
		Map<String, Object> constants = new HashMap<>();
		String filesDir = FileSystemUtils.trimTrailingSlash(appContext.getFilesDir().getAbsolutePath());
		String cacheDir = FileSystemUtils.trimTrailingSlash(appContext.getCacheDir().getAbsolutePath());
		File tempDir = new File(appContext.getCacheDir(), "tmp");
		if (!tempDir.exists()) {
			//noinspection ResultOfMethodCallIgnored
			tempDir.mkdirs();
		}
		File extFiles = appContext.getExternalFilesDir(null);
		File extCache = appContext.getExternalCacheDir();

		constants.put("documentDir", filesDir);
		constants.put("cacheDir", cacheDir);
		constants.put("temporaryDir", FileSystemUtils.trimTrailingSlash(tempDir.getAbsolutePath()));
		constants.put("libraryDir", filesDir);
		constants.put("mainBundleDir", "");
		constants.put("externalDocumentDir", extFiles != null ? FileSystemUtils.trimTrailingSlash(extFiles.getAbsolutePath()) : "");
		constants.put("externalCacheDir", extCache != null ? FileSystemUtils.trimTrailingSlash(extCache.getAbsolutePath()) : "");
		return constants;
	}

	private void runOnIo(@NonNull Promise promise, @NonNull Runnable task) {
		if (invalidated) {
			promise.reject("ECANCELLED", "FileSystem module invalidated");
			return;
		}
		try {
			ioExecutor.execute(task);
		} catch (RejectedExecutionException e) {
			promise.reject("ECANCELLED", "FileSystem module invalidated", e);
		}
	}

	private void emitProgress(
		@NonNull String taskId,
		@NonNull String direction,
		long bytesTransferred,
		long totalBytes,
		double progress
	) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		WritableMap event = Arguments.createMap();
		event.putString("taskId", taskId);
		event.putString("direction", direction);
		event.putDouble("bytesTransferred", (double) bytesTransferred);
		event.putDouble("totalBytes", (double) totalBytes);
		event.putDouble("progress", progress);
		emitOnTransferProgress(event);
	}

	private void emitBackgroundEvent(
		@NonNull String eventType,
		@NonNull BackgroundTransferRecord snapshot
	) {
		if (invalidated || mEventEmitterCallback == null) {
			return;
		}
		WritableMap event = Arguments.createMap();
		event.putString("type", eventType);
		event.putMap("task", snapshot.toWritableMap());
		emitOnBackgroundTransferEvent(event);
	}

	@Override
	public void exists(String path, Promise promise) {
		runOnIo(promise, () -> {
			try {
				if (path == null || path.isEmpty()) {
					promise.resolve(false);
					return;
				}
				if (FileSystemUtils.isContentUri(path)) {
					promise.resolve(FileSystemUtils.contentUriExists(appContext, path));
					return;
				}
				File file = new File(FileSystemUtils.normalizeFilePath(path));
				promise.resolve(file.exists());
			} catch (FileSystemException ignored) {
				promise.resolve(false);
			}
		});
	}

	@Override
	public void stat(String path, Promise promise) {
		runOnIo(promise, () -> {
			try {
				if (FileSystemUtils.isContentUri(path)) {
					promise.resolve(FileSystemUtils.buildContentUriStatMap(appContext, path));
					return;
				}
				File file = new File(FileSystemUtils.normalizeFilePath(path));
				if (!file.exists()) {
					promise.reject("ENOENT", "Path does not exist: " + file.getAbsolutePath());
					return;
				}
				promise.resolve(FileSystemUtils.buildStatMap(file));
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void readDir(String path, Promise promise) {
		runOnIo(promise, () -> {
			try {
				File dir = new File(FileSystemUtils.normalizeFilePath(path));
				if (!dir.exists()) {
					promise.reject("ENOENT", "Directory does not exist: " + dir.getAbsolutePath());
					return;
				}
				if (!dir.isDirectory()) {
					promise.reject("ENOTDIR", "Path is not a directory: " + dir.getAbsolutePath());
					return;
				}
				File[] files = dir.listFiles();
				if (files == null) {
					promise.reject("EIO", "Failed to read directory: " + dir.getAbsolutePath());
					return;
				}
				WritableArray result = Arguments.createArray();
				for (File child : files) {
					result.pushMap(FileSystemUtils.buildStatMap(child));
				}
				promise.resolve(result);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void mkdir(String path, boolean recursive, boolean excludeFromBackup, Promise promise) {
		runOnIo(promise, () -> {
			try {
				File dir = new File(FileSystemUtils.normalizeFilePath(path));
				if (dir.exists()) {
					if (!dir.isDirectory()) {
						promise.reject("EEXIST", "File already exists at path: " + dir.getAbsolutePath());
						return;
					}
					promise.resolve(null);
					return;
				}
				if (!recursive) {
					File parent = dir.getParentFile();
					if (parent != null) {
						if (!parent.exists()) {
							promise.reject("ENOENT", "Parent directory does not exist: " + parent.getAbsolutePath());
							return;
						}
						if (!parent.isDirectory()) {
							promise.reject("ENOTDIR", "Parent path is not a directory: " + parent.getAbsolutePath());
							return;
						}
					}
				}
				boolean created = recursive ? dir.mkdirs() : dir.mkdir();
				if (!created && !dir.isDirectory()) {
					promise.reject("EIO", "Failed to create directory: " + dir.getAbsolutePath());
					return;
				}
				promise.resolve(null);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void unlink(String path, boolean recursive, boolean ignoreNotFound, Promise promise) {
		runOnIo(promise, () -> {
			try {
				File target = new File(FileSystemUtils.normalizeFilePath(path));
				if (!FileSystemUtils.existsOrSymlink(target)) {
					if (ignoreNotFound) {
						promise.resolve(null);
					} else {
						promise.reject("ENOENT", "Path does not exist: " + target.getAbsolutePath());
					}
					return;
				}
				if (FileSystemUtils.isRealDirectory(target) && !recursive) {
					String[] children = target.list();
					if (children == null) {
						promise.reject("EIO", "Failed to read directory: " + target.getAbsolutePath());
						return;
					}
					if (children.length > 0) {
						promise.reject("EISDIR", "Directory is not empty: " + target.getAbsolutePath());
						return;
					}
				}
				FileSystemUtils.deleteRecursively(target);
				promise.resolve(null);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void copyFile(
		String source,
		String destination,
		boolean overwrite,
		boolean createParentDirectories,
		Promise promise
	) {
		runOnIo(promise, () -> {
			File tempCopy = null;
			try {
				File dst = new File(FileSystemUtils.normalizeFilePath(destination));

				if (FileSystemUtils.isContentUri(source)) {
					boolean dstExists = FileSystemUtils.existsOrSymlink(dst);
					boolean dstIsDir = dstExists && FileSystemUtils.isRealDirectory(dst);
					if (dstExists && !overwrite) {
						promise.reject("EEXIST", "Destination already exists: " + dst.getAbsolutePath());
						return;
					}
					if (dstIsDir) {
						promise.reject("EISDIR", "Destination is a directory: " + dst.getAbsolutePath());
						return;
					}
					if (createParentDirectories) {
						FileSystemUtils.ensureParentDirectory(dst);
					}
					tempCopy = FileSystemUtils.siblingTempFile(dst, "copy");
					try (InputStream in = FileSystemUtils.openReadableStream(appContext, source);
						 FileOutputStream out = new FileOutputStream(tempCopy)) {
						FileSystemUtils.copyStream(in, out);
						out.getFD().sync();
					}
					FileSystemUtils.atomicReplace(tempCopy, dst, overwrite);
					tempCopy = null;
					promise.resolve(null);
					return;
				}

				File src = new File(FileSystemUtils.normalizeFilePath(source));
				if (!FileSystemUtils.existsOrSymlink(src)) {
					promise.reject("ENOENT", "Source does not exist: " + src.getAbsolutePath());
					return;
				}
				if (src.getCanonicalPath().equals(dst.getCanonicalPath())) {
					promise.resolve(null);
					return;
				}

				boolean srcIsDir = FileSystemUtils.isRealDirectory(src);
				if (srcIsDir && FileSystemUtils.pathIsInsideOrEqual(src, dst)) {
					promise.reject("EINVAL", "Cannot copy directory into itself: " + src.getAbsolutePath() + " -> " + dst.getAbsolutePath());
					return;
				}

				boolean dstExists = FileSystemUtils.existsOrSymlink(dst);
				boolean dstIsDir = dstExists && FileSystemUtils.isRealDirectory(dst);
				if (dstExists && !overwrite) {
					promise.reject("EEXIST", "Destination already exists: " + dst.getAbsolutePath());
					return;
				}
				if (!srcIsDir && dstIsDir) {
					promise.reject("EISDIR", "Destination is a directory: " + dst.getAbsolutePath());
					return;
				}
				if (srcIsDir && dstExists && !dstIsDir) {
					promise.reject("ENOTDIR", "Destination is not a directory: " + dst.getAbsolutePath());
					return;
				}
				if (srcIsDir && dstIsDir && FileSystemUtils.pathIsInsideOrEqual(dst, src)) {
					promise.reject("EINVAL", "Cannot overwrite ancestor directory: " + src.getAbsolutePath() + " -> " + dst.getAbsolutePath());
					return;
				}
				if (createParentDirectories) {
					FileSystemUtils.ensureParentDirectory(dst);
				}

				if (srcIsDir) {
					tempCopy = FileSystemUtils.siblingTempFile(dst, "copydir");
					FileSystemUtils.copyDirectoryRecursive(src, tempCopy);
					FileSystemUtils.atomicReplace(tempCopy, dst, overwrite);
					tempCopy = null;
				} else {
					tempCopy = FileSystemUtils.siblingTempFile(dst, "copy");
					FileSystemUtils.copyFileStream(src, tempCopy);
					FileSystemUtils.atomicReplace(tempCopy, dst, overwrite);
					tempCopy = null;
				}
				promise.resolve(null);
			} catch (FileSystemException e) {
				FileSystemUtils.deleteQuietly(tempCopy);
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				FileSystemUtils.deleteQuietly(tempCopy);
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				FileSystemUtils.deleteQuietly(tempCopy);
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void moveFile(
		String source,
		String destination,
		boolean overwrite,
		boolean createParentDirectories,
		Promise promise
	) {
		runOnIo(promise, () -> {
			try {
				File src = new File(FileSystemUtils.normalizeFilePath(source));
				File dst = new File(FileSystemUtils.normalizeFilePath(destination));
				if (!FileSystemUtils.existsOrSymlink(src)) {
					promise.reject("ENOENT", "Source does not exist: " + src.getAbsolutePath());
					return;
				}
				if (src.getCanonicalPath().equals(dst.getCanonicalPath())) {
					promise.resolve(null);
					return;
				}
				if (FileSystemUtils.isRealDirectory(src) && FileSystemUtils.pathIsInsideOrEqual(src, dst)) {
					promise.reject("EINVAL", "Cannot move directory into itself: " + src.getAbsolutePath() + " -> " + dst.getAbsolutePath());
					return;
				}
				if (createParentDirectories) {
					FileSystemUtils.ensureParentDirectory(dst);
				}
				FileSystemUtils.atomicReplace(src, dst, overwrite);
				promise.resolve(null);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void readFile(String path, String encoding, Promise promise) {
		runOnIo(promise, () -> {
			try (InputStream in = FileSystemUtils.openReadableStream(appContext, path)) {
				byte[] bytes = FileSystemUtils.readAllBytes(in);
				String decoded = FileSystemUtils.decodeBytes(bytes, encoding);
				promise.resolve(decoded);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void writeFile(
		String path,
		String contents,
		String encoding,
		boolean atomic,
		boolean createParentDirectories,
		Promise promise
	) {
		runOnIo(promise, () -> {
			File tempFile = null;
			try {
				File dst = new File(FileSystemUtils.normalizeFilePath(path));
				if (dst.exists() && dst.isDirectory()) {
					promise.reject("EISDIR", "Path is a directory: " + dst.getAbsolutePath());
					return;
				}
				byte[] data = FileSystemUtils.encodeString(contents != null ? contents : "", encoding);
				if (createParentDirectories) {
					FileSystemUtils.ensureParentDirectory(dst);
				}
				if (atomic) {
					tempFile = FileSystemUtils.siblingTempFile(dst, "write");
					try (FileOutputStream out = new FileOutputStream(tempFile)) {
						out.write(data);
						out.getFD().sync();
					}
					FileSystemUtils.atomicReplace(tempFile, dst, true);
					tempFile = null;
				} else {
					try (FileOutputStream out = new FileOutputStream(dst, false)) {
						out.write(data);
						out.getFD().sync();
					}
				}
				promise.resolve(null);
			} catch (FileSystemException e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void appendFile(
		String path,
		String contents,
		String encoding,
		boolean createParentDirectories,
		Promise promise
	) {
		runOnIo(promise, () -> {
			try {
				File dst = new File(FileSystemUtils.normalizeFilePath(path));
				if (dst.exists() && dst.isDirectory()) {
					promise.reject("EISDIR", "Path is a directory: " + dst.getAbsolutePath());
					return;
				}
				byte[] data = FileSystemUtils.encodeString(contents != null ? contents : "", encoding);
				if (createParentDirectories) {
					FileSystemUtils.ensureParentDirectory(dst);
				}
				try (FileOutputStream out = new FileOutputStream(dst, true)) {
					out.write(data);
				}
				promise.resolve(null);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void concatFiles(
		ReadableArray sources,
		String destination,
		String separator,
		boolean overwrite,
		boolean createParentDirectories,
		Promise promise
	) {
		runOnIo(promise, () -> {
			File tempFile = null;
			try {
				File dst = new File(FileSystemUtils.normalizeFilePath(destination));
				if (dst.exists() && dst.isDirectory()) {
					promise.reject("EISDIR", "Destination is a directory: " + dst.getAbsolutePath());
					return;
				}
				if (dst.exists() && !overwrite) {
					promise.reject("EEXIST", "Destination already exists: " + dst.getAbsolutePath());
					return;
				}
				List<String> sourceList = new ArrayList<>(sources.size());
				for (int i = 0; i < sources.size(); i++) {
					String item = sources.getString(i);
					if (item == null || item.isEmpty()) {
						promise.reject("EINVAL", "Source path at index " + i + " is empty");
						return;
					}
					sourceList.add(item);
				}
				if (createParentDirectories) {
					FileSystemUtils.ensureParentDirectory(dst);
				}

				tempFile = FileSystemUtils.siblingTempFile(dst, "concat");
				byte[] sepBytes = (separator != null && !separator.isEmpty())
					? separator.getBytes(StandardCharsets.UTF_8)
					: null;
				long totalWritten = 0L;

				try (FileOutputStream out = new FileOutputStream(tempFile)) {
					for (int i = 0; i < sourceList.size(); i++) {
						if (i > 0 && sepBytes != null) {
							out.write(sepBytes);
							totalWritten += sepBytes.length;
						}
						try (InputStream in = FileSystemUtils.openReadableStream(appContext, sourceList.get(i))) {
							totalWritten += FileSystemUtils.copyStream(in, out);
						}
					}
					out.getFD().sync();
				}

				FileSystemUtils.atomicReplace(tempFile, dst, overwrite);
				tempFile = null;
				promise.resolve((double) totalWritten);
			} catch (FileSystemException e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				FileSystemUtils.deleteQuietly(tempFile);
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void hash(String path, String algorithm, Promise promise) {
		runOnIo(promise, () -> {
			try (InputStream in = FileSystemUtils.openReadableStream(appContext, path)) {
				String digest = FileSystemUtils.hashStream(in, algorithm != null ? algorithm : "");
				promise.resolve(digest);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void readAsset(String assetPath, String encoding, Promise promise) {
		runOnIo(promise, () -> {
			if (assetPath == null || assetPath.isEmpty()) {
				promise.reject("EINVAL", "Asset path must be a non-empty string");
				return;
			}
			String cleaned = assetPath;
			while (cleaned.startsWith("/")) {
				cleaned = cleaned.substring(1);
			}
			try (InputStream in = appContext.getAssets().open(cleaned)) {
				byte[] bytes = FileSystemUtils.readAllBytes(in);
				String decoded = FileSystemUtils.decodeBytes(bytes, encoding);
				promise.resolve(decoded);
			} catch (FileNotFoundException e) {
				promise.reject("ENOENT", "Android asset not found: " + cleaned, e);
			} catch (FileSystemException e) {
				promise.reject(e.getCode(), e.getMessage(), e);
			} catch (IOException e) {
				promise.reject("EIO", e.getMessage(), e);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void getStorageInfo(Promise promise) {
		runOnIo(promise, () -> {
			try {
				StatFs statFs = new StatFs(appContext.getFilesDir().getAbsolutePath());
				WritableMap info = Arguments.createMap();
				info.putDouble("freeBytes", (double) statFs.getAvailableBytes());
				info.putDouble("totalBytes", (double) statFs.getTotalBytes());
				promise.resolve(info);
			} catch (Exception e) {
				promise.reject("EIO", e.getMessage(), e);
			}
		});
	}

	@Override
	public void downloadFile(String taskId, ReadableMap options, Promise promise) {
		transferManager.downloadFile(taskId, options, promise);
	}

	@Override
	public void uploadFile(String taskId, ReadableMap options, Promise promise) {
		transferManager.uploadFile(taskId, options, promise);
	}

	@Override
	public void cancelTask(String taskId) {
		transferManager.cancelTask(taskId);
	}

	@Override
	public void startBackgroundDownload(String taskId, ReadableMap options, Promise promise) {
		if (invalidated) {
			promise.reject("ECANCELLED", "FileSystem module invalidated");
			return;
		}
		backgroundManager.startBackgroundDownload(taskId, options, bgListenerToken, promise);
	}

	@Override
	public void startBackgroundUpload(String taskId, ReadableMap options, Promise promise) {
		if (invalidated) {
			promise.reject("ECANCELLED", "FileSystem module invalidated");
			return;
		}
		backgroundManager.startBackgroundUpload(taskId, options, bgListenerToken, promise);
	}

	@Override
	public void getBackgroundTasks(Promise promise) {
		backgroundManager.getBackgroundTasks(promise);
	}

	@Override
	public void getBackgroundTask(String taskId, Promise promise) {
		backgroundManager.getBackgroundTask(taskId, promise);
	}

	@Override
	public void pauseBackgroundTask(String taskId, Promise promise) {
		backgroundManager.pauseBackgroundTask(taskId, promise);
	}

	@Override
	public void resumeBackgroundTask(String taskId, Promise promise) {
		backgroundManager.resumeBackgroundTask(taskId, promise);
	}

	@Override
	public void cancelBackgroundTask(String taskId, Promise promise) {
		backgroundManager.cancelBackgroundTask(taskId, promise);
	}

	@Override
	public void removeBackgroundTask(String taskId, Promise promise) {
		backgroundManager.removeBackgroundTask(taskId, promise);
	}

	@Override
	public void clearFinishedBackgroundTasks(Promise promise) {
		backgroundManager.clearFinishedBackgroundTasks(promise);
	}

	@Override
	public void invalidate() {
		invalidated = true;
		String token = bgListenerToken;
		bgListenerToken = null;
		backgroundManager.removeEventListener(token);
		backgroundManager.cancelEphemeralTasksForOwner(token);
		// Cancel foreground and ephemeral one-shot tasks; persistent background transfers survive JS reload.
		transferManager.invalidate();
		ioExecutor.shutdownNow();
		transferExecutor.shutdownNow();
		super.invalidate();
	}
}
