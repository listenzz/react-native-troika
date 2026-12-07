package com.reactnative.mediapicker;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

final class MediaPickerLibraryHelper {

	private MediaPickerLibraryHelper() {
	}

	static WritableMap saveToLibrary(
		@NonNull Context context,
		@NonNull String rawPath,
		@NonNull String mediaType,
		@Nullable String albumName,
		@Nullable String customFileName
	) throws MediaPickerException {
		Uri sourceUri = MediaPickerFileHelper.parseLocalInputUri(rawPath);

		if ("file".equalsIgnoreCase(sourceUri.getScheme())) {
			String filePath = sourceUri.getPath();
			if (filePath == null || filePath.isEmpty()) {
				throw new MediaPickerException("EINVAL", "Invalid file URI.");
			}
			File file = new File(filePath);
			if (!file.exists()) {
				throw new MediaPickerException("ENOENT", "File does not exist: " + filePath);
			}
			if (file.isDirectory()) {
				throw new MediaPickerException("EINVAL", "Path is a directory: " + filePath);
			}
			if (!file.canRead()) {
				throw new MediaPickerException("ENOENT", "File is not readable: " + filePath);
			}
		}

		String sourceName = MediaPickerFileHelper.queryDisplayName(context, sourceUri);
		String resolvedMime = MediaPickerFileHelper.resolveMimeType(context, sourceUri, sourceName);

		boolean isVideo;
		if ("video".equals(mediaType)) {
			isVideo = true;
			if (!resolvedMime.startsWith("video/")) {
				resolvedMime = "video/mp4";
			}
		} else if ("photo".equals(mediaType)) {
			isVideo = false;
			if (!resolvedMime.startsWith("image/")) {
				resolvedMime = "image/jpeg";
			}
		} else {
			if (resolvedMime.startsWith("video/")) {
				isVideo = true;
			} else if (resolvedMime.startsWith("image/")) {
				isVideo = false;
			} else {
				if (!"file".equalsIgnoreCase(sourceUri.getScheme())) {
					try (InputStream probe = MediaPickerFileHelper.openInputStream(context, sourceUri)) {
						if (probe == null) {
							throw new MediaPickerException("ENOENT", "Unable to open source file stream.");
						}
					} catch (MediaPickerException e) {
						throw e;
					} catch (FileNotFoundException e) {
						throw new MediaPickerException("ENOENT", "Source file not found: " + sourceUri, e);
					} catch (SecurityException e) {
						throw new MediaPickerException("EPERMISSION", "Permission denied reading source file: " + sourceUri, e);
					} catch (Exception ignored) {
						// Fall through to EUNSUPPORTED below
					}
				}
				throw new MediaPickerException(
					"EUNSUPPORTED",
					"Unable to detect photo or video format for file: " + rawPath
				);
			}
		}

		String defaultExt = MediaPickerFileHelper.extensionFromMimeType(resolvedMime, isVideo ? "mp4" : "jpg");
		String fallbackName = (isVideo ? "VID_" : "IMG_") + System.currentTimeMillis() + "." + defaultExt;
		String preferredName = (customFileName != null && !customFileName.trim().isEmpty())
			? customFileName.trim()
			: (sourceName != null && !sourceName.trim().isEmpty() ? sourceName.trim() : fallbackName);
		String displayName = MediaPickerFileHelper.sanitizeFilename(preferredName, fallbackName);
		if (!MediaPickerFileHelper.isRecognizedMediaExtension(MediaPickerFileHelper.getExtension(displayName))) {
			displayName = displayName + "." + defaultExt;
		}

		String cleanAlbum = MediaPickerFileHelper.sanitizeAlbumName(albumName);

		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			return saveViaMediaStoreQ(context, sourceUri, isVideo, displayName, resolvedMime, cleanAlbum);
		}
		return saveViaLegacyPublicDir(context, sourceUri, isVideo, displayName, resolvedMime, cleanAlbum);
	}

	private static WritableMap saveViaMediaStoreQ(
		@NonNull Context context,
		@NonNull Uri sourceUri,
		boolean isVideo,
		@NonNull String displayName,
		@NonNull String mimeType,
		@NonNull String cleanAlbum
	) throws MediaPickerException {
		ContentResolver resolver = context.getContentResolver();
		Uri collection = isVideo
			? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
			: MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);

		String baseDir = isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES;
		String relativePath = cleanAlbum.isEmpty() ? baseDir : (baseDir + File.separator + cleanAlbum);

		ContentValues values = new ContentValues();
		values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
		values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
		values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
		values.put(MediaStore.MediaColumns.IS_PENDING, 1);

		Uri insertedUri = resolver.insert(collection, values);
		if (insertedUri == null) {
			throw new MediaPickerException("EFAILED", "Failed to create MediaStore entry.");
		}

		try {
			try (
				InputStream is = MediaPickerFileHelper.openInputStream(context, sourceUri);
				OutputStream os = resolver.openOutputStream(insertedUri)
			) {
				if (is == null) {
					throw new MediaPickerException("ENOENT", "Unable to open source file stream.");
				}
				if (os == null) {
					throw new MediaPickerException("EFAILED", "Unable to open MediaStore output stream.");
				}
				MediaPickerFileHelper.copyStream(is, os);
			}

			// Publish only after OutputStream is fully closed so MediaProvider indexes complete file data.
			ContentValues publishValues = new ContentValues();
			publishValues.put(MediaStore.MediaColumns.IS_PENDING, 0);
			resolver.update(insertedUri, publishValues, null, null);
		} catch (MediaPickerException e) {
			safeDeleteMediaStoreUri(resolver, insertedUri);
			throw e;
		} catch (FileNotFoundException e) {
			safeDeleteMediaStoreUri(resolver, insertedUri);
			throw new MediaPickerException("ENOENT", "Source file not found: " + sourceUri, e);
		} catch (SecurityException e) {
			safeDeleteMediaStoreUri(resolver, insertedUri);
			throw new MediaPickerException("EPERMISSION", "Permission denied reading source file: " + sourceUri, e);
		} catch (Exception e) {
			safeDeleteMediaStoreUri(resolver, insertedUri);
			throw new MediaPickerException("EFAILED", "Failed to save media to library: " + e.getMessage(), e);
		}

		WritableMap result = Arguments.createMap();
		result.putString("uri", insertedUri.toString());
		String assetId = insertedUri.getLastPathSegment();
		if (assetId != null && !assetId.isEmpty()) {
			result.putString("assetId", assetId);
		}
		if (!cleanAlbum.isEmpty()) {
			result.putString("album", cleanAlbum);
		}
		return result;
	}

	@SuppressWarnings("deprecation")
	private static WritableMap saveViaLegacyPublicDir(
		@NonNull Context context,
		@NonNull Uri sourceUri,
		boolean isVideo,
		@NonNull String displayName,
		@NonNull String mimeType,
		@NonNull String cleanAlbum
	) throws MediaPickerException {
		String dirType = isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES;
		File baseDir = Environment.getExternalStoragePublicDirectory(dirType);
		File targetDir = cleanAlbum.isEmpty() ? baseDir : new File(baseDir, cleanAlbum);
		if (!targetDir.exists() && !targetDir.mkdirs() && !targetDir.isDirectory()) {
			throw new MediaPickerException("EFAILED", "Failed to create target album directory.");
		}

		File targetFile = resolveUniqueFile(targetDir, displayName);
		try (
			InputStream is = MediaPickerFileHelper.openInputStream(context, sourceUri);
			FileOutputStream fos = new FileOutputStream(targetFile)
		) {
			if (is == null) {
				throw new MediaPickerException("ENOENT", "Unable to open source file stream.");
			}
			MediaPickerFileHelper.copyStream(is, fos);
		} catch (MediaPickerException e) {
			MediaPickerFileHelper.deleteRecursively(targetFile);
			throw e;
		} catch (FileNotFoundException e) {
			MediaPickerFileHelper.deleteRecursively(targetFile);
			throw new MediaPickerException("ENOENT", "Source file not found: " + sourceUri, e);
		} catch (SecurityException e) {
			MediaPickerFileHelper.deleteRecursively(targetFile);
			throw new MediaPickerException("EPERMISSION", "Permission denied reading source file: " + sourceUri, e);
		} catch (Exception e) {
			MediaPickerFileHelper.deleteRecursively(targetFile);
			throw new MediaPickerException("EFAILED", "Failed to write media to public gallery: " + e.getMessage(), e);
		}

		CountDownLatch latch = new CountDownLatch(1);
		AtomicReference<Uri> scannedUri = new AtomicReference<>();
		MediaScannerConnection.scanFile(
			context,
			new String[]{targetFile.getAbsolutePath()},
			new String[]{mimeType},
			(path, uri) -> {
				scannedUri.set(uri);
				latch.countDown();
			}
		);
		try {
			latch.await(5, TimeUnit.SECONDS);
		} catch (InterruptedException ignored) {
			Thread.currentThread().interrupt();
		}

		Uri finalUri = scannedUri.get();
		WritableMap result = Arguments.createMap();
		if (finalUri != null) {
			result.putString("uri", finalUri.toString());
			String assetId = finalUri.getLastPathSegment();
			if (assetId != null && !assetId.isEmpty()) {
				result.putString("assetId", assetId);
			}
		} else {
			result.putString("uri", Uri.fromFile(targetFile).toString());
		}
		if (!cleanAlbum.isEmpty()) {
			result.putString("album", cleanAlbum);
		}
		return result;
	}

	private static File resolveUniqueFile(@NonNull File dir, @NonNull String fileName) {
		File candidate = new File(dir, fileName);
		if (!candidate.exists()) {
			return candidate;
		}
		String stem = MediaPickerFileHelper.getStem(fileName);
		String ext = MediaPickerFileHelper.getExtension(fileName);
		int index = 2;
		while (candidate.exists()) {
			String nextName = ext.isEmpty()
				? (stem + "_" + index)
				: (stem + "_" + index + "." + ext.toLowerCase(Locale.US));
			candidate = new File(dir, nextName);
			index++;
		}
		return candidate;
	}

	private static void safeDeleteMediaStoreUri(@NonNull ContentResolver resolver, @NonNull Uri uri) {
		try {
			resolver.delete(uri, null, null);
		} catch (Exception ignored) {
			// Best-effort rollback
		}
	}
}
