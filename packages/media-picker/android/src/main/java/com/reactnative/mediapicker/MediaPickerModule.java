package com.reactnative.mediapicker;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ext.SdkExtensions;
import android.provider.MediaStore;

import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia;
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.PermissionAwareActivity;

import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

public class MediaPickerModule extends NativeMediaPickerSpec implements ActivityEventListener, LifecycleEventListener {

	public static final String NAME = "RNMediaPicker";

	private static final int REQUEST_CODE_PICK_SINGLE = 22410;
	private static final int REQUEST_CODE_PICK_MULTIPLE = 22411;
	private static final int REQUEST_CODE_CAPTURE_IMAGE = 22412;
	private static final int REQUEST_CODE_CAPTURE_VIDEO = 22413;
	private static final int REQUEST_CODE_CAMERA_PERMISSION = 22414;
	private static final int REQUEST_CODE_STORAGE_PERMISSION = 22415;

	private static final String EXTRA_PICK_IMAGES_IN_ORDER = "android.provider.extra.PICK_IMAGES_IN_ORDER";

	private final Context appContext;
	private final ExecutorService ioExecutor;
	private final Handler mainHandler;
	private final Object sessionLock = new Object();

	@Nullable
	private ActiveSession activeSession;
	private volatile boolean invalidated = false;

	public MediaPickerModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
		this.appContext = reactContext.getApplicationContext();
		this.ioExecutor = Executors.newFixedThreadPool(2);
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
	public void invalidate() {
		invalidated = true;
		ActiveSession toCancel;
		synchronized (sessionLock) {
			toCancel = activeSession;
			activeSession = null;
		}
		if (toCancel != null) {
			cleanupCaptureFile(toCancel);
			MediaPickerFileHelper.removeSessionDir(appContext, toCancel.sessionId);
			toCancel.rejectOnce("ECANCELLED", "MediaPicker module was invalidated.", null);
		}
		getReactApplicationContext().removeActivityEventListener(this);
		getReactApplicationContext().removeLifecycleEventListener(this);
		ioExecutor.shutdownNow();
		super.invalidate();
	}

	@Override
	public void onHostResume() {
	}

	@Override
	public void onHostPause() {
	}

	@Override
	public void onHostDestroy() {
		ActiveSession toCancel;
		synchronized (sessionLock) {
			toCancel = activeSession;
			activeSession = null;
		}
		if (toCancel != null) {
			cleanupCaptureFile(toCancel);
			MediaPickerFileHelper.removeSessionDir(appContext, toCancel.sessionId);
			toCancel.rejectOnce("ECANCELLED", "Host activity destroyed before media operation completed.", null);
		}
	}

	// region Public TurboModule methods

	@Override
	public void pickMedia(ReadableMap options, Promise promise) {
		String mediaType = getString(options, "mediaType", "photo");
		int selectionLimit = Math.max(0, getInt(options, "selectionLimit", 1));
		boolean orderedSelection = getBoolean(options, "orderedSelection", true);
		MediaPickerImageHelper.ImageConfig imageConfig = parseImageConfig(options);
		MediaPickerVideoHelper.VideoConfig videoConfig = parseVideoConfig(options);

		boolean isSingle = selectionLimit == 1;
		int requestCode = isSingle ? REQUEST_CODE_PICK_SINGLE : REQUEST_CODE_PICK_MULTIPLE;
		ActiveSession session = tryBeginSession(
			requestCode,
			selectionLimit,
			false,
			"",
			imageConfig,
			videoConfig,
			promise
		);
		if (session == null) {
			return;
		}

		mainHandler.post(() -> {
			if (invalidated || session.isSettled()) {
				settleReject(session, "ECANCELLED", "MediaPicker module invalidated.", null);
				return;
			}

			Activity activity = getReactApplicationContext().getCurrentActivity();
			if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
				settleReject(session, "ENOACTIVITY", "No active Activity available to launch media picker.", null);
				return;
			}

			try {
				Intent pickerIntent = buildPickMediaIntent(mediaType, selectionLimit, orderedSelection);
				activity.startActivityForResult(pickerIntent, requestCode);
			} catch (ActivityNotFoundException e) {
				settleReject(session, "EUNSUPPORTED", "No system media picker activity found.", e);
			} catch (Exception e) {
				settleReject(
					session,
					"EFAILED",
					e.getMessage() != null ? e.getMessage() : "Failed to launch media picker.",
					e
				);
			}
		});
	}

	@Override
	public void captureMedia(ReadableMap options, Promise promise) {
		String mediaType = getString(options, "mediaType", "photo");
		boolean isVideo = "video".equals(mediaType);
		String cameraDevice = getString(options, "cameraDevice", "back");
		boolean useFront = "front".equals(cameraDevice);
		int durationLimit = Math.max(0, getInt(options, "durationLimit", 0));
		String videoQuality = getString(options, "videoQuality", "high");
		boolean saveToAlbum = getBoolean(options, "saveToAlbum", false);
		String album = getString(options, "album", "");
		MediaPickerImageHelper.ImageConfig imageConfig = parseImageConfig(options);
		MediaPickerVideoHelper.VideoConfig videoConfig = parseVideoConfig(options);

		int requestCode = isVideo ? REQUEST_CODE_CAPTURE_VIDEO : REQUEST_CODE_CAPTURE_IMAGE;
		ActiveSession session = tryBeginSession(
			requestCode,
			1,
			saveToAlbum,
			album,
			imageConfig,
			videoConfig,
			promise
		);
		if (session == null) {
			return;
		}

		mainHandler.post(() -> {
			if (invalidated || session.isSettled()) {
				settleReject(session, "ECANCELLED", "MediaPicker module invalidated.", null);
				return;
			}

			Activity activity = getReactApplicationContext().getCurrentActivity();
			if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
				settleReject(session, "ENOACTIVITY", "No active Activity available to launch camera.", null);
				return;
			}

			if (!hasCameraHardware(appContext) || !hasCameraActivity(appContext, isVideo)) {
				settleReject(session, "ECAMERA_UNAVAILABLE", "Camera is not available on this device.", null);
				return;
			}

			List<String> neededPermissions = new ArrayList<>();
			if (isPermissionDeclaredInManifest(appContext, Manifest.permission.CAMERA)
				&& ContextCompat.checkSelfPermission(appContext, Manifest.permission.CAMERA)
					!= PackageManager.PERMISSION_GRANTED) {
				neededPermissions.add(Manifest.permission.CAMERA);
			}
			if (saveToAlbum
				&& Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
				&& ContextCompat.checkSelfPermission(appContext, Manifest.permission.WRITE_EXTERNAL_STORAGE)
					!= PackageManager.PERMISSION_GRANTED) {
				neededPermissions.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
			}

			Runnable launchCamera = () -> launchCameraIntentOnMain(
				session,
				isVideo,
				useFront,
				durationLimit,
				videoQuality
			);

			if (neededPermissions.isEmpty()) {
				launchCamera.run();
				return;
			}

			if (!(activity instanceof PermissionAwareActivity)) {
				settleReject(
					session,
					"EPERMISSION",
					"Required camera or storage permission was not granted.",
					null
				);
				return;
			}

			String[] permArray = neededPermissions.toArray(new String[0]);
			((PermissionAwareActivity) activity).requestPermissions(
				permArray,
				REQUEST_CODE_CAMERA_PERMISSION,
				(reqCode, permissions, grantResults) -> {
					if (reqCode != REQUEST_CODE_CAMERA_PERMISSION) {
						return false;
					}
					if (invalidated || session.isSettled()) {
						return true;
					}
					if (grantResults.length < permArray.length) {
						settleReject(session, "EPERMISSION", "Camera or storage permission was denied.", null);
						return true;
					}
					for (int grantResult : grantResults) {
						if (grantResult != PackageManager.PERMISSION_GRANTED) {
							settleReject(session, "EPERMISSION", "Camera or storage permission was denied.", null);
							return true;
						}
					}
					mainHandler.post(launchCamera);
					return true;
				}
			);
		});
	}

	@Override
	public void saveToLibrary(ReadableMap options, Promise promise) {
		if (invalidated) {
			promise.reject("ECANCELLED", "MediaPicker module has been invalidated.");
			return;
		}
		String rawPath = getString(options, "path", "");
		String mediaType = getString(options, "mediaType", "auto");
		String album = getString(options, "album", "");
		String fileName = getString(options, "fileName", "");

		Runnable performSave = () -> submitIoTask(
			() -> {
				if (invalidated) {
					promise.reject("ECANCELLED", "MediaPicker module invalidated.");
					return;
				}
				try {
					WritableMap saved = MediaPickerLibraryHelper.saveToLibrary(
						appContext,
						rawPath,
						mediaType,
						album,
						fileName
					);
					promise.resolve(saved);
				} catch (MediaPickerException e) {
					promise.reject(e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					promise.reject(
						"EFAILED",
						e.getMessage() != null ? e.getMessage() : "Failed to save media to library.",
						e
					);
				}
			},
			() -> promise.reject("ECANCELLED", "MediaPicker module invalidated.")
		);

		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			performSave.run();
			return;
		}

		if (ContextCompat.checkSelfPermission(appContext, Manifest.permission.WRITE_EXTERNAL_STORAGE)
			== PackageManager.PERMISSION_GRANTED) {
			performSave.run();
			return;
		}

		mainHandler.post(() -> {
			if (invalidated) {
				promise.reject("ECANCELLED", "MediaPicker module invalidated.");
				return;
			}
			Activity activity = getReactApplicationContext().getCurrentActivity();
			if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
				promise.reject("ENOACTIVITY", "No active Activity available to request storage permission.");
				return;
			}
			if (!(activity instanceof PermissionAwareActivity)) {
				promise.reject("EPERMISSION", "WRITE_EXTERNAL_STORAGE permission is required on Android 9 and below.");
				return;
			}
			((PermissionAwareActivity) activity).requestPermissions(
				new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE},
				REQUEST_CODE_STORAGE_PERMISSION,
				(reqCode, permissions, grantResults) -> {
					if (reqCode != REQUEST_CODE_STORAGE_PERMISSION) {
						return false;
					}
					if (invalidated) {
						promise.reject("ECANCELLED", "MediaPicker module invalidated.");
						return true;
					}
					if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
						performSave.run();
					} else {
						promise.reject("EPERMISSION", "Storage write permission was denied.");
					}
					return true;
				}
			);
		});
	}

	@Override
	public void isCameraAvailable(Promise promise) {
		boolean available = hasCameraHardware(appContext)
			&& (hasCameraActivity(appContext, false) || hasCameraActivity(appContext, true));
		promise.resolve(available);
	}

	@Override
	public void clearCache(Promise promise) {
		submitIoTask(
			() -> {
				if (invalidated) {
					promise.reject("ECANCELLED", "MediaPicker module invalidated.");
					return;
				}
				String activeSessionId = getActiveSessionId();
				try {
					MediaPickerFileHelper.clearCacheExcluding(appContext, activeSessionId);
					promise.resolve(null);
				} catch (MediaPickerException e) {
					promise.reject(e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					promise.reject("EFAILED", e.getMessage() != null ? e.getMessage() : "Failed to clear cache.", e);
				}
			},
			() -> promise.reject("ECANCELLED", "MediaPicker module invalidated.")
		);
	}

	// endregion

	// region ActivityEventListener

	@Override
	public void onActivityResult(Activity activity, int requestCode, int resultCode, @Nullable Intent data) {
		ActiveSession session;
		synchronized (sessionLock) {
			session = activeSession;
		}
		if (session == null || session.requestCode != requestCode) {
			return;
		}
		if (!session.markProcessingStarted()) {
			return;
		}

		if (resultCode != Activity.RESULT_OK) {
			cleanupCaptureFile(session);
			MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
			WritableMap canceled = Arguments.createMap();
			canceled.putBoolean("canceled", true);
			canceled.putArray("assets", Arguments.createArray());
			settleResolve(session, canceled);
			return;
		}

		if (requestCode == REQUEST_CODE_PICK_SINGLE || requestCode == REQUEST_CODE_PICK_MULTIPLE) {
			List<Uri> pickedUris = extractPickedUris(requestCode, resultCode, data, session.selectionLimit);
			if (pickedUris.isEmpty()) {
				WritableMap canceled = Arguments.createMap();
				canceled.putBoolean("canceled", true);
				canceled.putArray("assets", Arguments.createArray());
				settleResolve(session, canceled);
				return;
			}
			processPickedUrisAsync(session, pickedUris);
			return;
		}

		if (requestCode == REQUEST_CODE_CAPTURE_IMAGE || requestCode == REQUEST_CODE_CAPTURE_VIDEO) {
			boolean isVideo = requestCode == REQUEST_CODE_CAPTURE_VIDEO;
			Uri fallbackDataUri = data != null ? data.getData() : null;
			processCapturedMediaAsync(session, isVideo, fallbackDataUri);
		}
	}

	@Override
	public void onNewIntent(Intent intent) {
	}

	// endregion

	// region Internal Helpers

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

	private void launchCameraIntentOnMain(
		@NonNull ActiveSession session,
		boolean isVideo,
		boolean useFront,
		int durationLimit,
		@NonNull String videoQuality
	) {
		if (invalidated || session.isSettled()) {
			settleReject(session, "ECANCELLED", "MediaPicker module invalidated.", null);
			return;
		}
		Activity activity = getReactApplicationContext().getCurrentActivity();
		if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
			settleReject(session, "ENOACTIVITY", "No active Activity available to launch camera.", null);
			return;
		}

		try {
			// Avoid disk sweep on UI thread; stale cache cleanup runs on ioExecutor after capture.
			File sessionDir = MediaPickerFileHelper.ensureSessionDir(appContext, session.sessionId, false);
			String ext = isVideo ? "mp4" : "jpg";
			String fileName = "capture_" + UUID.randomUUID().toString().substring(0, 8).toLowerCase(Locale.US) + "." + ext;
			File outputFile = new File(sessionDir, fileName);
			Uri contentUri = MediaPickerFileHelper.getFileProviderUri(appContext, outputFile);
			session.captureOutputFile = outputFile;

			Intent cameraIntent = new Intent(
				isVideo ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE
			);
			cameraIntent.putExtra(MediaStore.EXTRA_OUTPUT, contentUri);
			cameraIntent.setClipData(ClipData.newRawUri(fileName, contentUri));
			cameraIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);

			if (isVideo) {
				int qualityExtra = "low".equals(videoQuality) ? 0 : 1;
				cameraIntent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, qualityExtra);
				if (durationLimit > 0) {
					cameraIntent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, durationLimit);
				}
			}

			if (useFront) {
				cameraIntent.putExtra("android.intent.extras.CAMERA_FACING", 1);
				cameraIntent.putExtra("android.intent.extras.LENS_FACING_FRONT", 1);
				cameraIntent.putExtra("android.intent.extra.USE_FRONT_CAMERA", true);
			}

			if (cameraIntent.resolveActivity(appContext.getPackageManager()) == null) {
				cleanupCaptureFile(session);
				MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
				settleReject(session, "ECAMERA_UNAVAILABLE", "No camera app available to handle capture.", null);
				return;
			}

			activity.startActivityForResult(cameraIntent, session.requestCode);
		} catch (ActivityNotFoundException e) {
			cleanupCaptureFile(session);
			MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
			settleReject(session, "ECAMERA_UNAVAILABLE", "No camera app available to handle capture.", e);
		} catch (MediaPickerException e) {
			cleanupCaptureFile(session);
			MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
			settleReject(session, e.getCode(), e.getMessage(), e);
		} catch (Exception e) {
			cleanupCaptureFile(session);
			MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
			settleReject(
				session,
				"EFAILED",
				e.getMessage() != null ? e.getMessage() : "Failed to launch camera.",
				e
			);
		}
	}

	private void processPickedUrisAsync(@NonNull ActiveSession session, @NonNull List<Uri> pickedUris) {
		submitIoTask(
			() -> {
				if (invalidated || session.isSettled()) {
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					return;
				}
				try {
					File sessionDir = MediaPickerFileHelper.ensureSessionDir(appContext, session.sessionId, true);
					Set<String> usedNames = new HashSet<>();
					WritableArray assetsArray = Arguments.createArray();

					for (int i = 0; i < pickedUris.size(); i++) {
						if (invalidated || session.isSettled()) {
							MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
							return;
						}
						Uri uri = pickedUris.get(i);
						String displayName = MediaPickerFileHelper.queryDisplayName(appContext, uri);
						String mimeType = MediaPickerFileHelper.resolveMimeType(appContext, uri, displayName);
						boolean isVideo = mimeType.startsWith("video/");
						boolean isImage = mimeType.startsWith("image/");
						if (!isVideo && !isImage) {
							throw new MediaPickerException(
								"EUNSUPPORTED",
								"Selected item has an unsupported media type: " + mimeType
							);
						}

						Long creationTimeMs = MediaPickerFileHelper.queryCreationTimeMs(appContext, uri);
						String assetId = MediaPickerFileHelper.extractMediaStoreId(uri);

						String ext = MediaPickerFileHelper.extensionFromMimeType(mimeType, isVideo ? "mp4" : "jpg");
						String preferredName;
						if (displayName != null && !displayName.isEmpty()) {
							preferredName = MediaPickerFileHelper.isRecognizedMediaExtension(
								MediaPickerFileHelper.getExtension(displayName)
							)
								? displayName
								: (displayName + "." + ext);
						} else {
							preferredName = "media_" + (i + 1) + "." + ext;
						}

						File stagedFile = MediaPickerFileHelper.copyUriToSession(
							appContext,
							uri,
							sessionDir,
							preferredName,
							usedNames
						);

						WritableMap assetMap;
						if (isVideo) {
							assetMap = MediaPickerVideoHelper.processVideoFile(
								stagedFile,
								sessionDir,
								mimeType,
								creationTimeMs,
								assetId,
								session.videoConfig,
								usedNames
							);
						} else {
							assetMap = MediaPickerImageHelper.processImageFile(
								stagedFile,
								sessionDir,
								mimeType,
								creationTimeMs,
								assetId,
								session.imageConfig,
								usedNames
							);
						}
						assetsArray.pushMap(assetMap);
					}

					if (invalidated || session.isSettled()) {
						MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
						return;
					}

					WritableMap result = Arguments.createMap();
					result.putBoolean("canceled", false);
					result.putArray("assets", assetsArray);
					settleResolve(session, result);
				} catch (MediaPickerException e) {
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					settleReject(session, e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					settleReject(
						session,
						"EFAILED",
						e.getMessage() != null ? e.getMessage() : "Failed to process selected media.",
						e
					);
				}
			},
			() -> {
				MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
				settleReject(session, "ECANCELLED", "MediaPicker module invalidated.", null);
			}
		);
	}

	private void processCapturedMediaAsync(
		@NonNull ActiveSession session,
		boolean isVideo,
		@Nullable Uri fallbackDataUri
	) {
		submitIoTask(
			() -> {
				if (invalidated || session.isSettled()) {
					cleanupCaptureFile(session);
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					return;
				}
				try {
					File sessionDir = MediaPickerFileHelper.ensureSessionDir(appContext, session.sessionId, true);
					File stagedFile = session.captureOutputFile;

					if (stagedFile == null || !stagedFile.exists() || stagedFile.length() == 0L) {
						cleanupCaptureFile(session);
						if (fallbackDataUri != null) {
							String name = MediaPickerFileHelper.queryDisplayName(appContext, fallbackDataUri);
							String fallbackMime = MediaPickerFileHelper.resolveMimeType(appContext, fallbackDataUri, name);
							String ext = MediaPickerFileHelper.extensionFromMimeType(fallbackMime, isVideo ? "mp4" : "jpg");
							String preferredName;
							if (name != null && !name.isEmpty()) {
								preferredName = MediaPickerFileHelper.isRecognizedMediaExtension(
									MediaPickerFileHelper.getExtension(name)
								)
									? name
									: (name + "." + ext);
							} else {
								preferredName = "capture." + ext;
							}
							stagedFile = MediaPickerFileHelper.copyUriToSession(
								appContext,
								fallbackDataUri,
								sessionDir,
								preferredName,
								null
							);
						} else {
							throw new MediaPickerException("EFAILED", "Captured media file is empty or missing.");
						}
					}

					String mimeType = MediaPickerFileHelper.resolveMimeType(
						appContext,
						Uri.fromFile(stagedFile),
						stagedFile.getName()
					);
					if (isVideo && !mimeType.startsWith("video/")) {
						mimeType = "video/mp4";
					} else if (!isVideo && !mimeType.startsWith("image/")) {
						mimeType = "image/jpeg";
					}

					long nowMs = System.currentTimeMillis();
					WritableMap assetMap;
					if (isVideo) {
						assetMap = MediaPickerVideoHelper.processVideoFile(
							stagedFile,
							sessionDir,
							mimeType,
							nowMs,
							null,
							session.videoConfig,
							null
						);
					} else {
						assetMap = MediaPickerImageHelper.processImageFile(
							stagedFile,
							sessionDir,
							mimeType,
							nowMs,
							null,
							session.imageConfig,
							null
						);
					}

					if (session.saveToAlbum) {
						String finalPath = assetMap.getString("path");
						String finalFileName = assetMap.getString("fileName");
						if (finalPath != null) {
							WritableMap saved = MediaPickerLibraryHelper.saveToLibrary(
								appContext,
								finalPath,
								isVideo ? "video" : "photo",
								session.album,
								finalFileName
							);
							if (saved.hasKey("assetId")) {
								String savedId = saved.getString("assetId");
								if (savedId != null && !savedId.isEmpty()) {
									assetMap.putString("assetId", savedId);
								}
							}
						}
					}

					if (invalidated || session.isSettled()) {
						MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
						return;
					}

					WritableArray assetsArray = Arguments.createArray();
					assetsArray.pushMap(assetMap);

					WritableMap result = Arguments.createMap();
					result.putBoolean("canceled", false);
					result.putArray("assets", assetsArray);
					settleResolve(session, result);
				} catch (MediaPickerException e) {
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					settleReject(session, e.getCode(), e.getMessage(), e);
				} catch (Exception e) {
					MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
					settleReject(
						session,
						"EFAILED",
						e.getMessage() != null ? e.getMessage() : "Failed to process captured media.",
						e
					);
				}
			},
			() -> {
				cleanupCaptureFile(session);
				MediaPickerFileHelper.removeSessionDir(appContext, session.sessionId);
				settleReject(session, "ECANCELLED", "MediaPicker module invalidated.", null);
			}
		);
	}

	private Intent buildPickMediaIntent(
		@NonNull String mediaType,
		int selectionLimit,
		boolean orderedSelection
	) {
		PickVisualMedia.VisualMediaType visualMediaType;
		if ("photo".equals(mediaType)) {
			visualMediaType = PickVisualMedia.ImageOnly.INSTANCE;
		} else if ("video".equals(mediaType)) {
			visualMediaType = PickVisualMedia.VideoOnly.INSTANCE;
		} else {
			visualMediaType = PickVisualMedia.ImageAndVideo.INSTANCE;
		}

		PickVisualMediaRequest request = new PickVisualMediaRequest.Builder()
			.setMediaType(visualMediaType)
			.build();

		Intent intent;
		if (selectionLimit == 1) {
			intent = new PickVisualMedia().createIntent(appContext, request);
		} else if (selectionLimit == 0) {
			intent = new PickMultipleVisualMedia().createIntent(appContext, request);
		} else {
			int systemMax = getSystemPickImagesMaxLimit();
			if (systemMax < 2) {
				intent = new PickVisualMedia().createIntent(appContext, request);
			} else {
				int clamped = Math.min(selectionLimit, systemMax);
				intent = new PickMultipleVisualMedia(clamped).createIntent(appContext, request);
			}
		}

		if (orderedSelection && selectionLimit != 1 && isOrderedPickSupported()
			&& MediaStore.ACTION_PICK_IMAGES.equals(intent.getAction())) {
			intent.putExtra(EXTRA_PICK_IMAGES_IN_ORDER, true);
		}

		return intent;
	}

	@SuppressLint("NewApi")
	private static int getSystemPickImagesMaxLimit() {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
			return MediaStore.getPickImagesMaxLimit();
		}
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
			&& SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2) {
			return MediaStore.getPickImagesMaxLimit();
		}
		return Integer.MAX_VALUE;
	}

	private static boolean isOrderedPickSupported() {
		if (Build.VERSION.SDK_INT >= 35) {
			return true;
		}
		return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
			&& SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 12;
	}

	private List<Uri> extractPickedUris(
		int requestCode,
		int resultCode,
		@Nullable Intent data,
		int selectionLimit
	) {
		List<Uri> uris = new ArrayList<>();
		if (requestCode == REQUEST_CODE_PICK_SINGLE) {
			Uri single = new PickVisualMedia().parseResult(resultCode, data);
			if (single != null) {
				uris.add(single);
			}
		} else {
			List<Uri> parsed = new PickMultipleVisualMedia().parseResult(resultCode, data);
			if (parsed != null && !parsed.isEmpty()) {
				uris.addAll(parsed);
			}
		}

		// Defensive fallback if an OEM picker returns ClipData or Data directly
		if (uris.isEmpty() && data != null) {
			ClipData clipData = data.getClipData();
			if (clipData != null && clipData.getItemCount() > 0) {
				for (int i = 0; i < clipData.getItemCount(); i++) {
					Uri itemUri = clipData.getItemAt(i).getUri();
					if (itemUri != null) {
						uris.add(itemUri);
					}
				}
			} else if (data.getData() != null) {
				uris.add(data.getData());
			}
		}

		if (selectionLimit > 0 && uris.size() > selectionLimit) {
			return new ArrayList<>(uris.subList(0, selectionLimit));
		}
		return uris;
	}

	private static boolean hasCameraHardware(@NonNull Context context) {
		PackageManager pm = context.getPackageManager();
		return pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
			|| pm.hasSystemFeature(PackageManager.FEATURE_CAMERA);
	}

	private static boolean hasCameraActivity(@NonNull Context context, boolean isVideo) {
		Intent intent = new Intent(
			isVideo ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE
		);
		return intent.resolveActivity(context.getPackageManager()) != null;
	}

	@SuppressWarnings("deprecation")
	private static boolean isPermissionDeclaredInManifest(@NonNull Context context, @NonNull String permission) {
		try {
			PackageInfo info = context.getPackageManager().getPackageInfo(
				context.getPackageName(),
				PackageManager.GET_PERMISSIONS
			);
			if (info.requestedPermissions != null) {
				for (String p : info.requestedPermissions) {
					if (permission.equals(p)) {
						return true;
					}
				}
			}
		} catch (Exception ignored) {
			return false;
		}
		return false;
	}

	private static void cleanupCaptureFile(@NonNull ActiveSession session) {
		File f = session.captureOutputFile;
		if (f != null && f.exists()) {
			//noinspection ResultOfMethodCallIgnored
			f.delete();
		}
		session.captureOutputFile = null;
	}

	@Nullable
	private String getActiveSessionId() {
		synchronized (sessionLock) {
			return activeSession != null ? activeSession.sessionId : null;
		}
	}

	@Nullable
	private ActiveSession tryBeginSession(
		int requestCode,
		int selectionLimit,
		boolean saveToAlbum,
		@NonNull String album,
		@NonNull MediaPickerImageHelper.ImageConfig imageConfig,
		@NonNull MediaPickerVideoHelper.VideoConfig videoConfig,
		@NonNull Promise promise
	) {
		synchronized (sessionLock) {
			if (invalidated) {
				promise.reject("ECANCELLED", "MediaPicker module has been invalidated.");
				return null;
			}
			if (activeSession != null) {
				promise.reject("EBUSY", "Another media picker or camera session is already active.");
				return null;
			}
			ActiveSession session = new ActiveSession(
				requestCode,
				MediaPickerFileHelper.createSessionId(),
				selectionLimit,
				saveToAlbum,
				album,
				imageConfig,
				videoConfig,
				promise
			);
			activeSession = session;
			return session;
		}
	}

	private void settleResolve(@NonNull ActiveSession session, @NonNull WritableMap result) {
		synchronized (sessionLock) {
			if (activeSession == session) {
				activeSession = null;
			}
		}
		session.resolveOnce(result);
	}

	private void settleReject(
		@NonNull ActiveSession session,
		@NonNull String code,
		@NonNull String message,
		@Nullable Throwable cause
	) {
		synchronized (sessionLock) {
			if (activeSession == session) {
				activeSession = null;
			}
		}
		session.rejectOnce(code, message, cause);
	}

	private static MediaPickerImageHelper.ImageConfig parseImageConfig(@Nullable ReadableMap options) {
		return new MediaPickerImageHelper.ImageConfig(
			getInt(options, "maxWidth", 0),
			getInt(options, "maxHeight", 0),
			getDouble(options, "quality", 0.9),
			getBoolean(options, "normalizeOrientation", false),
			getBoolean(options, "convertHeicToJpeg", true)
		);
	}

	private static MediaPickerVideoHelper.VideoConfig parseVideoConfig(@Nullable ReadableMap options) {
		return new MediaPickerVideoHelper.VideoConfig(
			getBoolean(options, "includeVideoThumbnail", false),
			getInt(options, "videoThumbnailMaxSize", 640)
		);
	}

	private static String getString(@Nullable ReadableMap map, @NonNull String key, @NonNull String fallback) {
		if (map != null && map.hasKey(key) && map.getType(key) == ReadableType.String) {
			String value = map.getString(key);
			if (value != null) {
				return value;
			}
		}
		return fallback;
	}

	private static int getInt(@Nullable ReadableMap map, @NonNull String key, int fallback) {
		if (map != null && map.hasKey(key) && map.getType(key) == ReadableType.Number) {
			return (int) Math.round(map.getDouble(key));
		}
		return fallback;
	}

	private static double getDouble(@Nullable ReadableMap map, @NonNull String key, double fallback) {
		if (map != null && map.hasKey(key) && map.getType(key) == ReadableType.Number) {
			return map.getDouble(key);
		}
		return fallback;
	}

	private static boolean getBoolean(@Nullable ReadableMap map, @NonNull String key, boolean fallback) {
		if (map != null && map.hasKey(key) && map.getType(key) == ReadableType.Boolean) {
			return map.getBoolean(key);
		}
		return fallback;
	}

	// endregion

	private static final class ActiveSession {
		final int requestCode;
		final String sessionId;
		final int selectionLimit;
		final boolean saveToAlbum;
		final String album;
		final MediaPickerImageHelper.ImageConfig imageConfig;
		final MediaPickerVideoHelper.VideoConfig videoConfig;
		private final Promise promise;
		private final AtomicBoolean settled = new AtomicBoolean(false);
		private final AtomicBoolean processingStarted = new AtomicBoolean(false);

		@Nullable
		volatile File captureOutputFile;

		ActiveSession(
			int requestCode,
			@NonNull String sessionId,
			int selectionLimit,
			boolean saveToAlbum,
			@NonNull String album,
			@NonNull MediaPickerImageHelper.ImageConfig imageConfig,
			@NonNull MediaPickerVideoHelper.VideoConfig videoConfig,
			@NonNull Promise promise
		) {
			this.requestCode = requestCode;
			this.sessionId = sessionId;
			this.selectionLimit = selectionLimit;
			this.saveToAlbum = saveToAlbum;
			this.album = album;
			this.imageConfig = imageConfig;
			this.videoConfig = videoConfig;
			this.promise = promise;
		}

		boolean isSettled() {
			return settled.get();
		}

		boolean markProcessingStarted() {
			return !settled.get() && processingStarted.compareAndSet(false, true);
		}

		void resolveOnce(@NonNull WritableMap result) {
			if (settled.compareAndSet(false, true)) {
				promise.resolve(result);
			}
		}

		void rejectOnce(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
			if (settled.compareAndSet(false, true)) {
				if (cause != null) {
					promise.reject(code, message, cause);
				} else {
					promise.reject(code, message);
				}
			}
		}
	}
}
