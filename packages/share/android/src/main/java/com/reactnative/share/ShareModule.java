package com.reactnative.share;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableMap;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

public class ShareModule extends NativeShareSpec implements ActivityEventListener, LifecycleEventListener {

	public static final String NAME = "RNShare";

	private static final int REQUEST_CODE_SHARE = 21320;
	private static final int REQUEST_CODE_PREVIEW = 21321;
	private static final int REQUEST_CODE_OPEN_WITH = 21322;
	private static final long CHOOSER_RESULT_GRACE_MS = 250L;

	private final Context appContext;
	private final ExecutorService ioExecutor;
	private final Handler mainHandler;
	private final Object sessionLock = new Object();

	@Nullable
	private ActiveSession activeSession;
	private volatile boolean invalidated = false;

	public ShareModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
		this.appContext = reactContext.getApplicationContext();
		this.ioExecutor = Executors.newSingleThreadExecutor();
		this.mainHandler = new Handler(Looper.getMainLooper());
		reactContext.addActivityEventListener(this);
		reactContext.addLifecycleEventListener(this);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	@Override
	public void share(ReadableMap options, Promise promise) {
		final ShareRequest request;
		try {
			request = parseShareRequest(options);
		} catch (ShareException e) {
			promise.reject(e.getCode(), e.getMessage(), e);
			return;
		}

		ActiveSession session = tryBeginSession(REQUEST_CODE_SHARE, "shared", promise);
		if (session == null) {
			return;
		}

		submitIoTask(
			() -> {
				if (invalidated || session.isSettled()) {
					settleReject(session, "ECANCELLED", "Share module invalidated.", null);
					return;
				}
				try {
					if (!request.url.isEmpty()) {
						String urlScheme = ShareFileHelper.extractUriScheme(request.url);
						if (urlScheme == null) {
							settleReject(
								session,
								"EINVAL",
								"Invalid url \"" + request.url + "\": must include a URI scheme such as https://.",
								null
							);
							return;
						}
						if ("file".equals(urlScheme) || "content".equals(urlScheme)) {
							settleReject(
								session,
								"EINVAL",
								"Use 'file' or 'files' instead of 'url' for local files.",
								null
							);
							return;
						}
					}

					List<ShareFileHelper.PreparedFile> preparedFiles = new ArrayList<>(request.files.size());
					Set<String> usedNames = new HashSet<>();

					for (FileRequest fileReq : request.files) {
						String mime = !fileReq.mimeType.isEmpty() ? fileReq.mimeType : request.defaultMimeType;
						ShareFileHelper.PreparedFile prepared = ShareFileHelper.resolveAndPrepareFile(
							appContext,
							fileReq.path,
							mime,
							fileReq.filename,
							session.stagingSessionId,
							usedNames,
							"*/*"
						);
						preparedFiles.add(prepared);
					}

					String combinedText = combineMessageAndUrl(request.message, request.url);
					if (combinedText.trim().isEmpty() && preparedFiles.isEmpty()) {
						settleReject(session, "EINVAL", "Nothing to share.", null);
						return;
					}

					Intent targetIntent = new Intent();
					ClipData clipData = null;

					if (preparedFiles.isEmpty()) {
						targetIntent.setAction(Intent.ACTION_SEND);
						targetIntent.setType("text/plain");
						targetIntent.putExtra(Intent.EXTRA_TEXT, combinedText);
					} else if (preparedFiles.size() == 1) {
						ShareFileHelper.PreparedFile single = preparedFiles.get(0);
						targetIntent.setAction(Intent.ACTION_SEND);
						targetIntent.setType(single.mimeType);
						targetIntent.putExtra(Intent.EXTRA_STREAM, single.uri);
						clipData = ShareFileHelper.buildClipData(preparedFiles, single.mimeType);
						targetIntent.setClipData(clipData);
						targetIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
						if (!combinedText.trim().isEmpty()) {
							targetIntent.putExtra(Intent.EXTRA_TEXT, combinedText);
						}
					} else {
						ArrayList<Uri> uris = new ArrayList<>(preparedFiles.size());
						for (ShareFileHelper.PreparedFile f : preparedFiles) {
							uris.add(f.uri);
						}
						String commonMimeType = ShareFileHelper.computeCommonMimeType(preparedFiles);
						targetIntent.setAction(Intent.ACTION_SEND_MULTIPLE);
						targetIntent.setType(commonMimeType);
						targetIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
						clipData = ShareFileHelper.buildClipData(preparedFiles, commonMimeType);
						targetIntent.setClipData(clipData);
						targetIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
						if (!combinedText.trim().isEmpty()) {
							targetIntent.putExtra(Intent.EXTRA_TEXT, combinedText);
						}
					}

					if (!request.subject.isEmpty()) {
						targetIntent.putExtra(Intent.EXTRA_SUBJECT, request.subject);
					}
					if (!request.title.isEmpty()) {
						targetIntent.putExtra(Intent.EXTRA_TITLE, request.title);
					}

					final ClipData finalClipData = clipData;
					final boolean hasFiles = !preparedFiles.isEmpty();
					mainHandler.post(() -> launchChooserOnMain(session, targetIntent, request.title, finalClipData, hasFiles));
				} catch (ShareException e) {
					settleReject(session, e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					settleReject(session, "EFAILED", e.getMessage() != null ? e.getMessage() : "Share failed.", e);
				}
			},
			() -> settleReject(session, "ECANCELLED", "Share module invalidated.", null)
		);
	}

	@Override
	public void previewFile(ReadableMap options, Promise promise) {
		String rawPath = getString(options, "path");
		String mimeType = getString(options, "mimeType");
		String filename = getString(options, "filename");

		ActiveSession session = tryBeginSession(REQUEST_CODE_PREVIEW, null, promise);
		if (session == null) {
			return;
		}

		submitIoTask(
			() -> {
				if (invalidated || session.isSettled()) {
					settleReject(session, "ECANCELLED", "Share module invalidated.", null);
					return;
				}
				try {
					ShareFileHelper.PreparedFile prepared = ShareFileHelper.resolveAndPrepareFile(
						appContext,
						rawPath,
						mimeType,
						filename,
						session.stagingSessionId,
						null,
						"application/octet-stream"
					);

					Intent viewIntent = new Intent(Intent.ACTION_VIEW);
					viewIntent.setDataAndType(prepared.uri, prepared.mimeType);
					viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
					ClipData clipData = new ClipData(
						prepared.displayName,
						new String[]{prepared.mimeType},
						new ClipData.Item(prepared.uri)
					);
					viewIntent.setClipData(clipData);

					mainHandler.post(() -> {
						if (invalidated || session.isSettled()) {
							settleReject(session, "ECANCELLED", "Share module invalidated.", null);
							return;
						}
						Activity activity = getCurrentActivity();
						if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
							settleReject(session, "ENOACTIVITY", "No active Activity available to preview file.", null);
							return;
						}
						try {
							activity.startActivityForResult(viewIntent, REQUEST_CODE_PREVIEW);
						} catch (ActivityNotFoundException e) {
							settleReject(
								session,
								"ENOAPP",
								"No application available to open file: " + prepared.displayName,
								e
							);
						} catch (Exception e) {
							settleReject(
								session,
								"EFAILED",
								e.getMessage() != null ? e.getMessage() : "Failed to preview file.",
								e
							);
						}
					});
				} catch (ShareException e) {
					settleReject(session, e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					settleReject(session, "EFAILED", e.getMessage() != null ? e.getMessage() : "Preview failed.", e);
				}
			},
			() -> settleReject(session, "ECANCELLED", "Share module invalidated.", null)
		);
	}

	@Override
	public void openWith(ReadableMap options, Promise promise) {
		String rawPath = getString(options, "path");
		String title = getString(options, "title");
		String mimeType = getString(options, "mimeType");
		String filename = getString(options, "filename");

		ActiveSession session = tryBeginSession(REQUEST_CODE_OPEN_WITH, "opened", promise);
		if (session == null) {
			return;
		}

		submitIoTask(
			() -> {
				if (invalidated || session.isSettled()) {
					settleReject(session, "ECANCELLED", "Share module invalidated.", null);
					return;
				}
				try {
					ShareFileHelper.PreparedFile prepared = ShareFileHelper.resolveAndPrepareFile(
						appContext,
						rawPath,
						mimeType,
						filename,
						session.stagingSessionId,
						null,
						"application/octet-stream"
					);

					Intent viewIntent = new Intent(Intent.ACTION_VIEW);
					viewIntent.setDataAndType(prepared.uri, prepared.mimeType);
					viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
					ClipData clipData = new ClipData(
						prepared.displayName,
						new String[]{prepared.mimeType},
						new ClipData.Item(prepared.uri)
					);
					viewIntent.setClipData(clipData);

					if (!ShareFileHelper.hasMatchingActivity(appContext, viewIntent)) {
						settleReject(
							session,
							"ENOAPP",
							"No application available to open file: " + prepared.displayName,
							null
						);
						return;
					}

					mainHandler.post(() -> launchChooserOnMain(session, viewIntent, title, clipData, true));
				} catch (ShareException e) {
					settleReject(session, e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					settleReject(session, "EFAILED", e.getMessage() != null ? e.getMessage() : "Open-with failed.", e);
				}
			},
			() -> settleReject(session, "ECANCELLED", "Share module invalidated.", null)
		);
	}

	@Override
	public void canPreviewFile(String path, String mimeType, Promise promise) {
		submitIoTask(
			() -> {
				if (invalidated) {
					promise.resolve(false);
					return;
				}
				try {
					boolean canPreview = ShareFileHelper.canPreviewFile(appContext, path, mimeType);
					promise.resolve(canPreview);
				} catch (Exception ignored) {
					promise.resolve(false);
				}
			},
			() -> promise.resolve(false)
		);
	}

	@Override
	public void clearCache(Promise promise) {
		submitIoTask(
			() -> {
				if (invalidated) {
					promise.reject("ECANCELLED", "Share module invalidated.");
					return;
				}
				try {
					ShareFileHelper.clearStagingCacheExcluding(appContext, getActiveStagingSessionId());
					promise.resolve(null);
				} catch (ShareException e) {
					promise.reject(e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					promise.reject("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to clear staging cache.", e);
				}
			},
			() -> promise.reject("ECANCELLED", "Share module invalidated.")
		);
	}

	private void submitIoTask(@NonNull Runnable task, @NonNull Runnable onRejected) {
		if (invalidated) {
			onRejected.run();
			return;
		}
		try {
			ioExecutor.execute(task);
		} catch (RejectedExecutionException ignored) {
			onRejected.run();
		}
	}

	@Nullable
	private String getActiveStagingSessionId() {
		synchronized (sessionLock) {
			return activeSession != null ? activeSession.stagingSessionId : null;
		}
	}

	private void launchChooserOnMain(
		@NonNull ActiveSession session,
		@NonNull Intent targetIntent,
		@NonNull String title,
		@Nullable ClipData clipData,
		boolean grantReadPermission
	) {
		if (invalidated || session.isSettled()) {
			settleReject(session, "ECANCELLED", "Share module invalidated.", null);
			return;
		}
		Activity activity = getCurrentActivity();
		if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
			settleReject(session, "ENOACTIVITY", "No active Activity available to launch chooser.", null);
			return;
		}

		ShareChooserReceiver.registerCallback(session.requestId, component -> mainHandler.post(() -> {
			if (session.isSettled()) {
				return;
			}
			cancelGraceRunnable(session);
			WritableMap result = Arguments.createMap();
			result.putString("action", session.successAction != null ? session.successAction : "shared");
			if (component != null) {
				result.putString("activityType", component.flattenToShortString());
			}
			settleResolve(session, result);
		}));

		try {
			IntentSender sender = ShareChooserReceiver.createIntentSender(appContext, session.requestId);
			Intent chooser = Intent.createChooser(targetIntent, title.isEmpty() ? null : title, sender);
			if (grantReadPermission) {
				chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
			}
			if (clipData != null) {
				chooser.setClipData(clipData);
			}
			activity.startActivityForResult(chooser, session.requestCode);
		} catch (ActivityNotFoundException e) {
			settleReject(session, "ENOAPP", "No application available to handle this action.", e);
		} catch (Exception e) {
			settleReject(session, "EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to launch chooser.", e);
		}
	}

	@Nullable
	private ActiveSession tryBeginSession(
		int requestCode,
		@Nullable String successAction,
		@NonNull Promise promise
	) {
		synchronized (sessionLock) {
			if (invalidated) {
				promise.reject("ECANCELLED", "Share module invalidated.");
				return null;
			}
			if (activeSession != null && !activeSession.isSettled()) {
				promise.reject("EBUSY", "Another share or preview presentation is already active.");
				return null;
			}
			ActiveSession session = new ActiveSession(
				UUID.randomUUID().toString(),
				ShareFileHelper.createSessionId(),
				requestCode,
				successAction,
				promise
			);
			activeSession = session;
			return session;
		}
	}

	private void clearActiveSession(@NonNull ActiveSession session) {
		ShareChooserReceiver.unregisterCallback(session.requestId);
		synchronized (sessionLock) {
			if (activeSession == session) {
				activeSession = null;
			}
		}
	}

	private void settleResolve(@NonNull ActiveSession session, @Nullable Object value) {
		if (!session.settled.compareAndSet(false, true)) {
			return;
		}
		cancelGraceRunnable(session);
		clearActiveSession(session);
		session.promise.resolve(value);
	}

	private void settleReject(
		@NonNull ActiveSession session,
		@NonNull String code,
		@Nullable String message,
		@Nullable Throwable error
	) {
		if (!session.settled.compareAndSet(false, true)) {
			return;
		}
		cancelGraceRunnable(session);
		clearActiveSession(session);
		String safeMessage = message != null ? message : "Share operation failed.";
		if (error != null) {
			session.promise.reject(code, safeMessage, error);
		} else {
			session.promise.reject(code, safeMessage);
		}
	}

	private void cancelGraceRunnable(@NonNull ActiveSession session) {
		Runnable runnable = session.graceRunnable.getAndSet(null);
		if (runnable != null) {
			mainHandler.removeCallbacks(runnable);
		}
	}

	@Override
	public void onActivityResult(Activity activity, int requestCode, int resultCode, @Nullable Intent data) {
		if (requestCode != REQUEST_CODE_SHARE
			&& requestCode != REQUEST_CODE_PREVIEW
			&& requestCode != REQUEST_CODE_OPEN_WITH) {
			return;
		}

		final ActiveSession session;
		synchronized (sessionLock) {
			session = activeSession;
		}
		if (session == null || session.requestCode != requestCode || session.isSettled()) {
			return;
		}

		if (requestCode == REQUEST_CODE_PREVIEW) {
			settleResolve(session, null);
			return;
		}

		// Chooser Activity can deliver onActivityResult slightly before the async
		// IntentSender BroadcastReceiver executes. Give the broadcast a short grace window.
		cancelGraceRunnable(session);
		Runnable grace = () -> {
			if (session.isSettled()) {
				return;
			}
			WritableMap result = Arguments.createMap();
			if (resultCode == Activity.RESULT_OK) {
				result.putString("action", session.successAction != null ? session.successAction : "shared");
			} else {
				result.putString("action", "dismissed");
			}
			settleResolve(session, result);
		};
		session.graceRunnable.set(grace);
		mainHandler.postDelayed(grace, CHOOSER_RESULT_GRACE_MS);
	}

	@Override
	public void onNewIntent(Intent intent) {
		// No-op.
	}

	@Override
	public void onHostResume() {
		// No-op.
	}

	@Override
	public void onHostPause() {
		// No-op.
	}

	@Override
	public void onHostDestroy() {
		cancelPendingSession("Host Activity destroyed before share session completed.");
	}

	@Override
	public void invalidate() {
		invalidated = true;
		cancelPendingSession("Share module invalidated.");
		ReactApplicationContext reactContext = getReactApplicationContext();
		reactContext.removeActivityEventListener(this);
		reactContext.removeLifecycleEventListener(this);
		ioExecutor.shutdownNow();
		super.invalidate();
	}

	private void cancelPendingSession(@NonNull String reason) {
		ActiveSession pending;
		synchronized (sessionLock) {
			pending = activeSession;
		}
		if (pending != null) {
			settleReject(pending, "ECANCELLED", reason, null);
		}
	}

	@NonNull
	private static ShareRequest parseShareRequest(@Nullable ReadableMap options) throws ShareException {
		String message = getString(options, "message");
		String url = getString(options, "url").trim();
		String title = getString(options, "title");
		String subject = getString(options, "subject");
		String defaultMimeType = getString(options, "mimeType");
		List<FileRequest> files = new ArrayList<>();

		if (options != null && options.hasKey("files") && !options.isNull("files")) {
			if (options.getType("files") != ReadableType.Array) {
				throw new ShareException("EINVAL", "'files' must be an array.");
			}
			ReadableArray array = options.getArray("files");
			if (array != null) {
				for (int i = 0; i < array.size(); i++) {
					if (array.getType(i) != ReadableType.Map) {
						throw new ShareException("EINVAL", "Each file entry must be an object.");
					}
					ReadableMap item = array.getMap(i);
					if (item == null) {
						throw new ShareException("EINVAL", "Each file entry must be an object.");
					}
					files.add(new FileRequest(
						getString(item, "path"),
						getString(item, "mimeType"),
						getString(item, "filename")
					));
				}
			}
		}

		return new ShareRequest(message, url, title, subject, defaultMimeType, files);
	}

	@NonNull
	private static String combineMessageAndUrl(@NonNull String message, @NonNull String url) {
		if (message.trim().isEmpty()) {
			return url;
		}
		if (url.isEmpty()) {
			return message;
		}
		return message + "\n" + url;
	}

	@NonNull
	private static String getString(@Nullable ReadableMap map, @NonNull String key) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return "";
		}
		if (map.getType(key) == ReadableType.String) {
			String value = map.getString(key);
			return value != null ? value : "";
		}
		return "";
	}

	private static final class ActiveSession {
		@NonNull
		final String requestId;
		@NonNull
		final String stagingSessionId;
		final int requestCode;
		@Nullable
		final String successAction;
		@NonNull
		final Promise promise;
		final AtomicBoolean settled = new AtomicBoolean(false);
		final AtomicReference<Runnable> graceRunnable = new AtomicReference<>(null);

		ActiveSession(
			@NonNull String requestId,
			@NonNull String stagingSessionId,
			int requestCode,
			@Nullable String successAction,
			@NonNull Promise promise
		) {
			this.requestId = requestId;
			this.stagingSessionId = stagingSessionId;
			this.requestCode = requestCode;
			this.successAction = successAction;
			this.promise = promise;
		}

		boolean isSettled() {
			return settled.get();
		}
	}

	private static final class FileRequest {
		@NonNull
		final String path;
		@NonNull
		final String mimeType;
		@NonNull
		final String filename;

		FileRequest(@NonNull String path, @NonNull String mimeType, @NonNull String filename) {
			this.path = path;
			this.mimeType = mimeType;
			this.filename = filename;
		}
	}

	private static final class ShareRequest {
		@NonNull
		final String message;
		@NonNull
		final String url;
		@NonNull
		final String title;
		@NonNull
		final String subject;
		@NonNull
		final String defaultMimeType;
		@NonNull
		final List<FileRequest> files;

		ShareRequest(
			@NonNull String message,
			@NonNull String url,
			@NonNull String title,
			@NonNull String subject,
			@NonNull String defaultMimeType,
			@NonNull List<FileRequest> files
		) {
			this.message = message;
			this.url = url;
			this.title = title;
			this.subject = subject;
			this.defaultMimeType = defaultMimeType;
			this.files = files;
		}
	}
}
