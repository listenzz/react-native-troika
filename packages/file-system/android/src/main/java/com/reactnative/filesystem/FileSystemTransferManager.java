package com.reactnative.filesystem;

import android.content.Context;
import android.os.SystemClock;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.network.OkHttpClientProvider;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;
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

final class FileSystemTransferManager {

	interface ProgressEmitter {
		void emit(
			@NonNull String taskId,
			@NonNull String direction,
			long bytesTransferred,
			long totalBytes,
			double progress
		);
	}

	private static final class TaskHandle {
		final AtomicBoolean cancelled = new AtomicBoolean(false);
		final AtomicBoolean settled = new AtomicBoolean(false);
		volatile Call call;

		void cancel() {
			cancelled.set(true);
			Call current = call;
			if (current != null) {
				current.cancel();
			}
		}
	}

	private final Context appContext;
	private final ExecutorService executor;
	private final ProgressEmitter progressEmitter;
	private final ConcurrentHashMap<String, TaskHandle> tasks = new ConcurrentHashMap<>();
	private volatile boolean invalidated = false;

	FileSystemTransferManager(
		@NonNull Context appContext,
		@NonNull ExecutorService executor,
		@NonNull ProgressEmitter progressEmitter
	) {
		this.appContext = appContext;
		this.executor = executor;
		this.progressEmitter = progressEmitter;
	}

	void downloadFile(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@NonNull Promise promise
	) {
		if (invalidated) {
			promise.reject("ECANCELLED", "FileSystem module invalidated");
			return;
		}
		TaskHandle handle = new TaskHandle();
		tasks.put(taskId, handle);
		try {
			executor.execute(() -> runDownload(taskId, options, handle, promise));
		} catch (RejectedExecutionException e) {
			tasks.remove(taskId, handle);
			promise.reject("ECANCELLED", "FileSystem module invalidated", e);
		}
	}

	void uploadFile(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@NonNull Promise promise
	) {
		if (invalidated) {
			promise.reject("ECANCELLED", "FileSystem module invalidated");
			return;
		}
		TaskHandle handle = new TaskHandle();
		tasks.put(taskId, handle);
		try {
			executor.execute(() -> runUpload(taskId, options, handle, promise));
		} catch (RejectedExecutionException e) {
			tasks.remove(taskId, handle);
			promise.reject("ECANCELLED", "FileSystem module invalidated", e);
		}
	}

	void cancelTask(@NonNull String taskId) {
		TaskHandle handle = tasks.get(taskId);
		if (handle != null) {
			handle.cancel();
		}
	}

	void invalidate() {
		invalidated = true;
		for (TaskHandle handle : tasks.values()) {
			handle.cancel();
		}
		tasks.clear();
	}

	private void runDownload(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@NonNull TaskHandle handle,
		@NonNull Promise promise
	) {
		File writeFile = null;
		boolean atomic = FileSystemUtils.getBool(options, "atomic", true);
		try {
			if (handle.cancelled.get() || invalidated) {
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Download cancelled", null);
				return;
			}

			String url = FileSystemUtils.getString(options, "url", "");
			FileSystemUtils.validateHttpUrl(url);
			String destPath = FileSystemUtils.normalizeFilePath(FileSystemUtils.getString(options, "destination", ""));
			File destFile = new File(destPath);
			if (destFile.exists() && destFile.isDirectory()) {
				rejectOnce(taskId, handle, promise, "EISDIR", "Destination is a directory: " + destPath, null);
				return;
			}

			String method = FileSystemUtils.getString(options, "method", "GET");
			if (method.isEmpty()) {
				method = "GET";
			}
			boolean createParentDirs = FileSystemUtils.getBool(options, "createParentDirectories", true);
			long connectTimeoutMs = Math.max(1000L, (long) FileSystemUtils.getDouble(options, "connectTimeoutMs", 15000.0));
			long readTimeoutMs = Math.max(1000L, (long) FileSystemUtils.getDouble(options, "readTimeoutMs", 30000.0));
			long timeoutMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "timeoutMs", 0.0));
			long progressIntervalMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "progressIntervalMs", 100.0));
			int maxErrorBodyBytes = Math.max(0, (int) FileSystemUtils.getDouble(options, "maxErrorBodyBytes", 16384.0));
			boolean emitProgress = FileSystemUtils.getBool(options, "emitProgress", false);

			Request.Builder reqBuilder = new Request.Builder().url(url);
			applyHeaders(reqBuilder, options, false);
			if (!"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method)) {
				reqBuilder.method(method.toUpperCase(Locale.US), RequestBody.create(new byte[0], null));
			} else if ("HEAD".equalsIgnoreCase(method)) {
				reqBuilder.head();
			} else {
				reqBuilder.get();
			}

			OkHttpClient client = buildClient(connectTimeoutMs, readTimeoutMs, timeoutMs);
			Call call = client.newCall(reqBuilder.build());
			handle.call = call;
			if (handle.cancelled.get() || invalidated) {
				call.cancel();
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Download cancelled", null);
				return;
			}

			try (Response response = call.execute()) {
				int statusCode = response.code();
				WritableMap responseHeaders = FileSystemUtils.buildHeadersWritableMap(response.headers());
				ResponseBody body = response.body();
				long contentLength = body != null ? body.contentLength() : -1L;

				if (response.isSuccessful()) {
					if (destFile.exists() && destFile.isDirectory()) {
						throw new FileSystemException("EISDIR", "Destination is a directory: " + destPath);
					}
					if (createParentDirs) {
						FileSystemUtils.ensureParentDirectory(destFile);
					} else {
						File parent = destFile.getParentFile();
						if (parent != null) {
							if (!parent.exists()) {
								throw new FileSystemException("ENOENT", "Parent directory does not exist: " + parent.getAbsolutePath());
							}
							if (!parent.isDirectory()) {
								throw new FileSystemException("ENOTDIR", "Parent path is not a directory: " + parent.getAbsolutePath());
							}
						}
					}
					writeFile = atomic ? FileSystemUtils.siblingTempFile(destFile, "download") : destFile;

					long bytesWritten = 0L;
					long lastEmitMs = 0L;
					if (emitProgress) {
						lastEmitMs = SystemClock.uptimeMillis();
						progressEmitter.emit(taskId, "download", 0L, contentLength, contentLength > 0 ? 0.0 : -1.0);
					}

					FileOutputStream out = null;
					try {
						try {
							out = new FileOutputStream(writeFile);
						} catch (FileNotFoundException e) {
							File parent = writeFile.getParentFile();
							if (parent != null && !parent.exists()) {
								throw new FileSystemException("ENOENT", "Parent directory does not exist: " + parent.getAbsolutePath(), e);
							}
							throw new FileSystemException("EIO", "Failed to open output file: " + writeFile.getAbsolutePath(), e);
						}
						if (body != null) {
							InputStream in = body.byteStream();
							byte[] buffer = new byte[FileSystemUtils.STREAM_BUFFER_SIZE];
							int read;
							while ((read = in.read(buffer)) != -1) {
								if (handle.cancelled.get() || invalidated) {
									throw new FileSystemException("ECANCELLED", "Download cancelled");
								}
								try {
									out.write(buffer, 0, read);
								} catch (IOException e) {
									throw new FileSystemException("EIO", "Failed writing downloaded file: " + e.getMessage(), e);
								}
								bytesWritten += read;
								if (emitProgress) {
									long now = SystemClock.uptimeMillis();
									if (now - lastEmitMs >= progressIntervalMs) {
										lastEmitMs = now;
										double progress = contentLength > 0
											? Math.min(1.0, Math.max(0.0, (double) bytesWritten / (double) contentLength))
											: -1.0;
										progressEmitter.emit(taskId, "download", bytesWritten, contentLength, progress);
									}
								}
							}
						}
						try {
							out.flush();
							out.getFD().sync();
							out.close();
							out = null;
						} catch (IOException e) {
							throw new FileSystemException("EIO", "Failed flushing downloaded file: " + e.getMessage(), e);
						}
					} finally {
						if (out != null) {
							try {
								out.close();
							} catch (IOException ignored) {
							}
						}
					}

					if (handle.cancelled.get() || invalidated) {
						throw new FileSystemException("ECANCELLED", "Download cancelled");
					}

					if (atomic) {
						FileSystemUtils.atomicReplace(writeFile, destFile, true);
					}
					writeFile = null;

					if (emitProgress) {
						double finalProgress = contentLength > 0 ? 1.0 : -1.0;
						progressEmitter.emit(taskId, "download", bytesWritten, contentLength, finalProgress);
					}

					WritableMap result = Arguments.createMap();
					result.putInt("statusCode", statusCode);
					result.putDouble("bytesWritten", (double) bytesWritten);
					result.putDouble("contentLength", (double) contentLength);
					result.putMap("headers", responseHeaders);
					result.putString("path", destPath);
					resolveOnce(taskId, handle, promise, result);
				} else {
					WritableMap result = Arguments.createMap();
					result.putInt("statusCode", statusCode);
					result.putDouble("bytesWritten", 0.0);
					result.putDouble("contentLength", (double) contentLength);
					result.putMap("headers", responseHeaders);
					result.putString("path", destPath);
					if (maxErrorBodyBytes > 0) {
						String errorBody = body != null ? FileSystemUtils.readBoundedText(body.byteStream(), maxErrorBodyBytes) : "";
						result.putString("errorBody", errorBody);
					}
					resolveOnce(taskId, handle, promise, result);
				}
			}
		} catch (FileSystemException e) {
			FileSystemUtils.deleteQuietly(writeFile);
			rejectOnce(taskId, handle, promise, e.getCode(), e.getMessage() != null ? e.getMessage() : e.getCode(), e);
		} catch (IllegalArgumentException e) {
			FileSystemUtils.deleteQuietly(writeFile);
			rejectOnce(taskId, handle, promise, "EINVAL", e.getMessage() != null ? e.getMessage() : "Invalid download options", e);
		} catch (IOException e) {
			FileSystemUtils.deleteQuietly(writeFile);
			if (handle.cancelled.get() || invalidated) {
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Download cancelled", e);
			} else if (FileSystemUtils.isTimeoutIOException(e)) {
				rejectOnce(taskId, handle, promise, "ETIMEOUT", e.getMessage() != null ? e.getMessage() : "Download timed out", e);
			} else {
				rejectOnce(taskId, handle, promise, "ENETWORK", e.getMessage() != null ? e.getMessage() : "Download network error", e);
			}
		} catch (Exception e) {
			FileSystemUtils.deleteQuietly(writeFile);
			rejectOnce(taskId, handle, promise, "EIO", e.getMessage() != null ? e.getMessage() : "Unexpected download error", e);
		} finally {
			tasks.remove(taskId, handle);
		}
	}

	private void runUpload(
		@NonNull String taskId,
		@NonNull ReadableMap options,
		@NonNull TaskHandle handle,
		@NonNull Promise promise
	) {
		try {
			if (handle.cancelled.get() || invalidated) {
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Upload cancelled", null);
				return;
			}

			String url = FileSystemUtils.getString(options, "url", "");
			FileSystemUtils.validateHttpUrl(url);
			String filePath = FileSystemUtils.getString(options, "filePath", "");
			if (filePath.isEmpty()) {
				rejectOnce(taskId, handle, promise, "EINVAL", "Upload filePath must not be empty", null);
				return;
			}

			// Validate source exists and resolve length before initiating HTTP request.
			long contentLength = FileSystemUtils.resolveContentLength(appContext, filePath);

			String mode = FileSystemUtils.getString(options, "mode", "binary").toLowerCase(Locale.US);
			boolean isMultipart = "multipart".equals(mode);
			String defaultMethod = isMultipart ? "POST" : "PUT";
			String method = FileSystemUtils.getString(options, "method", defaultMethod).toUpperCase(Locale.US);
			if (method.isEmpty()) {
				method = defaultMethod;
			}
			String mimeType = FileSystemUtils.getString(options, "mimeType", "application/octet-stream");
			if (!isMultipart) {
				String headerContentType = findHeaderIgnoreCase(options, "content-type");
				if (headerContentType != null && !headerContentType.isEmpty()) {
					mimeType = headerContentType;
				}
			}
			if (mimeType.isEmpty()) {
				mimeType = "application/octet-stream";
			}

			long connectTimeoutMs = Math.max(1000L, (long) FileSystemUtils.getDouble(options, "connectTimeoutMs", 15000.0));
			long readTimeoutMs = Math.max(1000L, (long) FileSystemUtils.getDouble(options, "readTimeoutMs", 60000.0));
			long timeoutMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "timeoutMs", 0.0));
			long progressIntervalMs = Math.max(0L, (long) FileSystemUtils.getDouble(options, "progressIntervalMs", 100.0));
			int maxResponseBodyBytes = Math.max(0, (int) FileSystemUtils.getDouble(options, "maxResponseBodyBytes", 65536.0));
			boolean emitProgress = FileSystemUtils.getBool(options, "emitProgress", false);

			long[] bytesSentHolder = new long[]{0L};
			MediaType mediaType = MediaType.parse(mimeType);
			RequestBody streamingFileBody = new StreamingUploadRequestBody(
				appContext,
				filePath,
				mediaType,
				contentLength,
				handle,
				bytesSentHolder,
				emitProgress,
				progressIntervalMs,
				taskId,
				progressEmitter
			);

			RequestBody requestBody;
			if (isMultipart) {
				MultipartBody.Builder multipartBuilder = new MultipartBody.Builder().setType(MultipartBody.FORM);
				if (options.hasKey("fields") && options.getType("fields") == ReadableType.Map) {
					ReadableMap fields = options.getMap("fields");
					if (fields != null) {
						ReadableMapKeySetIterator it = fields.keySetIterator();
						while (it.hasNextKey()) {
							String key = it.nextKey();
							String value = FileSystemUtils.readScalarAsString(fields, key);
							if (value != null) {
								multipartBuilder.addFormDataPart(key, value);
							}
						}
					}
				}
				String fieldName = FileSystemUtils.getString(options, "fieldName", "file");
				if (fieldName.isEmpty()) {
					fieldName = "file";
				}
				String fileName = FileSystemUtils.getString(options, "fileName", "");
				if (fileName.isEmpty()) {
					fileName = FileSystemUtils.resolveDisplayName(appContext, filePath);
				}
				multipartBuilder.addFormDataPart(fieldName, fileName, streamingFileBody);
				requestBody = multipartBuilder.build();
			} else {
				requestBody = streamingFileBody;
			}

			Request.Builder reqBuilder = new Request.Builder()
				.url(url)
				.method(method, requestBody);
			applyHeaders(reqBuilder, options, isMultipart);

			OkHttpClient client = buildClient(connectTimeoutMs, readTimeoutMs, timeoutMs);
			Call call = client.newCall(reqBuilder.build());
			handle.call = call;
			if (handle.cancelled.get() || invalidated) {
				call.cancel();
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Upload cancelled", null);
				return;
			}

			try (Response response = call.execute()) {
				int statusCode = response.code();
				WritableMap responseHeaders = FileSystemUtils.buildHeadersWritableMap(response.headers());
				ResponseBody body = response.body();
				String bodyText = (body != null && maxResponseBodyBytes > 0)
					? FileSystemUtils.readBoundedText(body.byteStream(), maxResponseBodyBytes)
					: "";

				WritableMap result = Arguments.createMap();
				result.putInt("statusCode", statusCode);
				result.putMap("headers", responseHeaders);
				result.putString("body", bodyText);
				result.putDouble("bytesSent", (double) bytesSentHolder[0]);
				resolveOnce(taskId, handle, promise, result);
			}
		} catch (FileSystemException e) {
			rejectOnce(taskId, handle, promise, e.getCode(), e.getMessage() != null ? e.getMessage() : e.getCode(), e);
		} catch (IllegalArgumentException e) {
			rejectOnce(taskId, handle, promise, "EINVAL", e.getMessage() != null ? e.getMessage() : "Invalid upload options", e);
		} catch (IOException e) {
			FileSystemException fsCause = unwrapFileSystemException(e);
			if (handle.cancelled.get() || invalidated) {
				rejectOnce(taskId, handle, promise, "ECANCELLED", "Upload cancelled", e);
			} else if (fsCause != null) {
				rejectOnce(
					taskId,
					handle,
					promise,
					fsCause.getCode(),
					fsCause.getMessage() != null ? fsCause.getMessage() : fsCause.getCode(),
					fsCause
				);
			} else if (FileSystemUtils.isTimeoutIOException(e)) {
				rejectOnce(taskId, handle, promise, "ETIMEOUT", e.getMessage() != null ? e.getMessage() : "Upload timed out", e);
			} else {
				rejectOnce(taskId, handle, promise, "ENETWORK", e.getMessage() != null ? e.getMessage() : "Upload network error", e);
			}
		} catch (Exception e) {
			rejectOnce(taskId, handle, promise, "EIO", e.getMessage() != null ? e.getMessage() : "Unexpected upload error", e);
		} finally {
			tasks.remove(taskId, handle);
		}
	}

	@NonNull
	private OkHttpClient buildClient(long connectTimeoutMs, long readTimeoutMs, long timeoutMs) {
		OkHttpClient.Builder builder = OkHttpClientProvider.getOkHttpClient().newBuilder()
			.connectTimeout(connectTimeoutMs, TimeUnit.MILLISECONDS)
			.readTimeout(readTimeoutMs, TimeUnit.MILLISECONDS)
			.writeTimeout(readTimeoutMs, TimeUnit.MILLISECONDS);
		if (timeoutMs > 0L) {
			builder.callTimeout(timeoutMs, TimeUnit.MILLISECONDS);
		} else {
			builder.callTimeout(0L, TimeUnit.MILLISECONDS);
		}
		return builder.build();
	}

	private void resolveOnce(
		@NonNull String taskId,
		@NonNull TaskHandle handle,
		@NonNull Promise promise,
		@NonNull WritableMap result
	) {
		if (handle.settled.compareAndSet(false, true)) {
			tasks.remove(taskId, handle);
			promise.resolve(result);
		}
	}

	private void rejectOnce(
		@NonNull String taskId,
		@NonNull TaskHandle handle,
		@NonNull Promise promise,
		@NonNull String code,
		@NonNull String message,
		@Nullable Throwable cause
	) {
		if (handle.settled.compareAndSet(false, true)) {
			tasks.remove(taskId, handle);
			if (cause != null) {
				promise.reject(code, message, cause);
			} else {
				promise.reject(code, message);
			}
		}
	}

	private static void applyHeaders(
		@NonNull Request.Builder builder,
		@NonNull ReadableMap options,
		boolean skipContentType
	) {
		if (!options.hasKey("headers") || options.getType("headers") != ReadableType.Map) {
			return;
		}
		ReadableMap headers = options.getMap("headers");
		if (headers == null) {
			return;
		}
		ReadableMapKeySetIterator it = headers.keySetIterator();
		while (it.hasNextKey()) {
			String key = it.nextKey();
			if (skipContentType && "content-type".equalsIgnoreCase(key)) {
				continue;
			}
			String value = FileSystemUtils.readScalarAsString(headers, key);
			if (value != null) {
				builder.header(key, value);
			}
		}
	}

	@Nullable
	private static String findHeaderIgnoreCase(@NonNull ReadableMap options, @NonNull String targetName) {
		if (!options.hasKey("headers") || options.getType("headers") != ReadableType.Map) {
			return null;
		}
		ReadableMap headers = options.getMap("headers");
		if (headers == null) {
			return null;
		}
		ReadableMapKeySetIterator it = headers.keySetIterator();
		while (it.hasNextKey()) {
			String key = it.nextKey();
			if (targetName.equalsIgnoreCase(key)) {
				return FileSystemUtils.readScalarAsString(headers, key);
			}
		}
		return null;
	}

	@Nullable
	private static FileSystemException unwrapFileSystemException(@Nullable Throwable error) {
		Throwable current = error;
		int depth = 0;
		while (current != null && depth < 16) {
			if (current instanceof FileSystemException) {
				return (FileSystemException) current;
			}
			current = current.getCause();
			depth++;
		}
		return null;
	}

	private static final class StreamingUploadRequestBody extends RequestBody {

		private final Context context;
		private final String filePath;
		@Nullable
		private final MediaType contentType;
		private final long contentLength;
		private final TaskHandle handle;
		private final long[] bytesSentHolder;
		private final boolean emitProgress;
		private final long progressIntervalMs;
		private final String taskId;
		private final ProgressEmitter progressEmitter;

		StreamingUploadRequestBody(
			@NonNull Context context,
			@NonNull String filePath,
			@Nullable MediaType contentType,
			long contentLength,
			@NonNull TaskHandle handle,
			@NonNull long[] bytesSentHolder,
			boolean emitProgress,
			long progressIntervalMs,
			@NonNull String taskId,
			@NonNull ProgressEmitter progressEmitter
		) {
			this.context = context;
			this.filePath = filePath;
			this.contentType = contentType;
			this.contentLength = contentLength;
			this.handle = handle;
			this.bytesSentHolder = bytesSentHolder;
			this.emitProgress = emitProgress;
			this.progressIntervalMs = progressIntervalMs;
			this.taskId = taskId;
			this.progressEmitter = progressEmitter;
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
				while (true) {
					try {
						read = stream.read(buffer);
					} catch (IOException e) {
						throw new IOException(
							e.getMessage(),
							new FileSystemException("EIO", "Failed reading upload source: " + e.getMessage(), e)
						);
					}
					if (read == -1) {
						break;
					}
					if (handle.cancelled.get()) {
						throw new IOException(
							"Upload cancelled",
							new FileSystemException("ECANCELLED", "Upload cancelled")
						);
					}
					sink.write(buffer, 0, read);
					sent += read;
					bytesSentHolder[0] = sent;

					if (emitProgress) {
						long now = SystemClock.uptimeMillis();
						boolean isDone = contentLength > 0 && sent >= contentLength;
						if (isDone || now - lastEmitMs >= progressIntervalMs) {
							lastEmitMs = now;
							double progress = contentLength > 0
								? Math.min(1.0, Math.max(0.0, (double) sent / (double) contentLength))
								: -1.0;
							progressEmitter.emit(taskId, "upload", sent, contentLength, progress);
						}
					}
				}
				sink.flush();
			}
		}
	}
}
