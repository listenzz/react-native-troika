package com.reactnative.mediapicker;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

final class MediaPickerFileHelper {

	static final String CACHE_DIR_NAME = "sdcx-media-picker";
	private static final long CACHE_TTL_SECONDS = 24L * 60L * 60L;
	private static final int MAX_RETAINED_SESSIONS = 10;
	private static final int MAX_FILENAME_LENGTH = 180;
	private static final int BUFFER_SIZE = 64 * 1024;

	private MediaPickerFileHelper() {
	}

	static String getAuthority(@NonNull Context context) {
		return context.getPackageName() + ".sdcx.mediapicker.fileprovider";
	}

	static Uri getFileProviderUri(@NonNull Context context, @NonNull File file) {
		return FileProvider.getUriForFile(context, getAuthority(context), file);
	}

	static File getCacheRoot(@NonNull Context context) {
		return new File(context.getCacheDir(), CACHE_DIR_NAME);
	}

	static String createSessionId() {
		long nowSeconds = System.currentTimeMillis() / 1000L;
		String shortUuid = UUID.randomUUID().toString().substring(0, 8).toLowerCase(Locale.US);
		return nowSeconds + "_" + shortUuid;
	}

	static File ensureSessionDir(
		@NonNull Context context,
		@NonNull String sessionId,
		boolean sweepStale
	) throws MediaPickerException {
		if (sweepStale) {
			sweepStaleCacheDirsExcluding(context, sessionId);
		}
		File sessionDir = new File(getCacheRoot(context), sessionId);
		if (sessionDir.exists() && sessionDir.isDirectory()) {
			return sessionDir;
		}
		if (!sessionDir.mkdirs() && !sessionDir.isDirectory()) {
			throw new MediaPickerException("EFAILED", "Failed to create media picker cache directory.");
		}
		return sessionDir;
	}

	static void removeSessionDir(@NonNull Context context, @Nullable String sessionId) {
		if (sessionId == null || sessionId.isEmpty()) {
			return;
		}
		deleteRecursively(new File(getCacheRoot(context), sessionId));
	}

	static void sweepStaleCacheDirsExcluding(@NonNull Context context, @Nullable String activeSessionId) {
		File root = getCacheRoot(context);
		if (!root.exists() || !root.isDirectory()) {
			return;
		}
		File[] entries = root.listFiles();
		if (entries == null || entries.length == 0) {
			return;
		}

		long nowSeconds = System.currentTimeMillis() / 1000L;
		List<SessionDir> validSessions = new ArrayList<>();

		for (File entry : entries) {
			String name = entry.getName();
			if (activeSessionId != null && activeSessionId.equals(name)) {
				continue;
			}
			int sep = name.indexOf('_');
			if (sep <= 0) {
				deleteRecursively(entry);
				continue;
			}
			long ts = 0L;
			try {
				ts = Long.parseLong(name.substring(0, sep));
			} catch (NumberFormatException ignored) {
				ts = 0L;
			}
			if (ts <= 0L || (nowSeconds - ts) > CACHE_TTL_SECONDS) {
				deleteRecursively(entry);
			} else {
				validSessions.add(new SessionDir(ts, entry));
			}
		}

		if (validSessions.size() > MAX_RETAINED_SESSIONS) {
			Collections.sort(validSessions, (a, b) -> Long.compare(b.timestampSec, a.timestampSec));
			for (int i = MAX_RETAINED_SESSIONS; i < validSessions.size(); i++) {
				deleteRecursively(validSessions.get(i).dir);
			}
		}
	}

	static void clearCacheExcluding(@NonNull Context context, @Nullable String activeSessionId) throws MediaPickerException {
		File root = getCacheRoot(context);
		if (!root.exists()) {
			return;
		}
		if (activeSessionId == null || activeSessionId.isEmpty()) {
			if (!deleteRecursively(root) && root.exists()) {
				throw new MediaPickerException("EFAILED", "Failed to clear media picker cache directory.");
			}
			return;
		}
		File[] entries = root.listFiles();
		if (entries == null) {
			return;
		}
		for (File entry : entries) {
			if (activeSessionId.equals(entry.getName())) {
				continue;
			}
			if (!deleteRecursively(entry) && entry.exists()) {
				throw new MediaPickerException("EFAILED", "Failed to clear media picker cache directory.");
			}
		}
	}

	static boolean deleteRecursively(@Nullable File file) {
		if (file == null || !file.exists()) {
			return true;
		}
		if (file.isDirectory()) {
			File[] children = file.listFiles();
			if (children != null) {
				for (File child : children) {
					deleteRecursively(child);
				}
			}
		}
		return file.delete();
	}

	@NonNull
	static Uri parseLocalInputUri(@Nullable String rawPath) throws MediaPickerException {
		if (rawPath == null) {
			throw new MediaPickerException("EINVAL", "File path must be a non-empty string.");
		}
		String trimmed = rawPath.trim();
		if (trimmed.isEmpty()) {
			throw new MediaPickerException("EINVAL", "File path must be a non-empty string.");
		}
		Uri parsed = Uri.parse(trimmed);
		String scheme = parsed.getScheme();
		if (scheme == null) {
			return Uri.fromFile(new File(trimmed));
		}
		String lower = scheme.toLowerCase(Locale.US);
		if ("file".equals(lower)
			|| ContentResolver.SCHEME_CONTENT.equals(lower)
			|| ContentResolver.SCHEME_ANDROID_RESOURCE.equals(lower)) {
			return parsed;
		}
		throw new MediaPickerException("EINVAL", "Unsupported URI scheme \"" + scheme + ":\" for saveToLibrary.");
	}

	@Nullable
	static InputStream openInputStream(@NonNull Context context, @NonNull Uri uri) throws IOException {
		String scheme = uri.getScheme();
		if (ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(scheme)
			|| ContentResolver.SCHEME_ANDROID_RESOURCE.equalsIgnoreCase(scheme)) {
			return context.getContentResolver().openInputStream(uri);
		}
		if ("file".equalsIgnoreCase(scheme) && uri.getPath() != null) {
			return new FileInputStream(new File(uri.getPath()));
		}
		return context.getContentResolver().openInputStream(uri);
	}

	static void copyStream(@NonNull InputStream input, @NonNull OutputStream output) throws IOException {
		byte[] buffer = new byte[BUFFER_SIZE];
		int read;
		while ((read = input.read(buffer)) != -1) {
			output.write(buffer, 0, read);
		}
		output.flush();
	}

	static File copyUriToSession(
		@NonNull Context context,
		@NonNull Uri sourceUri,
		@NonNull File sessionDir,
		@NonNull String preferredName,
		@Nullable Set<String> usedNames
	) throws MediaPickerException {
		String safeName = sanitizeFilename(preferredName, "media");
		String uniqueName = deduplicateFilename(safeName, usedNames);
		File dest = new File(sessionDir, uniqueName);

		try (InputStream is = openInputStream(context, sourceUri)) {
			if (is == null) {
				throw new MediaPickerException("ENOENT", "Unable to open media stream for URI: " + sourceUri);
			}
			try (FileOutputStream fos = new FileOutputStream(dest)) {
				copyStream(is, fos);
			}
		} catch (MediaPickerException e) {
			deleteRecursively(dest);
			throw e;
		} catch (FileNotFoundException e) {
			deleteRecursively(dest);
			throw new MediaPickerException("ENOENT", "Source media not found: " + sourceUri, e);
		} catch (SecurityException e) {
			deleteRecursively(dest);
			throw new MediaPickerException("EPERMISSION", "Permission denied reading source media: " + sourceUri, e);
		} catch (Exception e) {
			deleteRecursively(dest);
			throw new MediaPickerException("EFAILED", "Failed to copy selected media: " + e.getMessage(), e);
		}

		return dest;
	}

	private static boolean isUnsafePathChar(char c) {
		return c < 0x20 || c == 0x7F
			|| c == '/' || c == '\\' || c == ':' || c == '*' || c == '?'
			|| c == '"' || c == '<' || c == '>' || c == '|';
	}

	static String sanitizeFilename(@Nullable String rawName, @NonNull String fallback) {
		String candidate = rawName != null ? rawName.trim() : "";
		if (candidate.isEmpty()) {
			candidate = fallback;
		}
		int lastSlash = Math.max(candidate.lastIndexOf('/'), candidate.lastIndexOf('\\'));
		if (lastSlash >= 0 && lastSlash + 1 < candidate.length()) {
			candidate = candidate.substring(lastSlash + 1);
		}
		StringBuilder sb = new StringBuilder(candidate.length());
		for (int i = 0; i < candidate.length(); i++) {
			char c = candidate.charAt(i);
			sb.append(isUnsafePathChar(c) ? '_' : c);
		}
		String cleaned = sb.toString().trim();
		if (cleaned.isEmpty() || ".".equals(cleaned) || "..".equals(cleaned)) {
			cleaned = fallback;
		}
		if (cleaned.length() > MAX_FILENAME_LENGTH) {
			String ext = getExtension(cleaned);
			String stem = getStem(cleaned);
			int maxStem = ext.isEmpty() ? MAX_FILENAME_LENGTH : Math.max(1, MAX_FILENAME_LENGTH - ext.length() - 1);
			if (stem.length() > maxStem) {
				stem = stem.substring(0, maxStem);
			}
			cleaned = ext.isEmpty() ? stem : stem + "." + ext;
		}
		return cleaned;
	}

	static String sanitizeAlbumName(@Nullable String rawAlbum) {
		if (rawAlbum == null) {
			return "";
		}
		String trimmed = rawAlbum.trim();
		if (trimmed.isEmpty()) {
			return "";
		}
		StringBuilder sb = new StringBuilder(trimmed.length());
		for (int i = 0; i < trimmed.length(); i++) {
			char c = trimmed.charAt(i);
			sb.append(isUnsafePathChar(c) ? '_' : c);
		}
		String cleaned = sb.toString().trim();
		if (".".equals(cleaned) || "..".equals(cleaned)) {
			return "";
		}
		return cleaned;
	}

	static String deduplicateFilename(@NonNull String filename, @Nullable Set<String> usedNames) {
		if (usedNames == null) {
			return filename;
		}
		String candidate = filename;
		String stem = getStem(filename);
		String ext = getExtension(filename);
		int suffix = 2;
		while (usedNames.contains(candidate.toLowerCase(Locale.US))) {
			candidate = ext.isEmpty() ? (stem + "_" + suffix) : (stem + "_" + suffix + "." + ext);
			suffix++;
		}
		usedNames.add(candidate.toLowerCase(Locale.US));
		return candidate;
	}

	static String getExtension(@NonNull String fileName) {
		int dot = fileName.lastIndexOf('.');
		if (dot > 0 && dot + 1 < fileName.length()) {
			return fileName.substring(dot + 1).toLowerCase(Locale.US);
		}
		return "";
	}

	static String getStem(@NonNull String fileName) {
		int dot = fileName.lastIndexOf('.');
		if (dot > 0) {
			return fileName.substring(0, dot);
		}
		return fileName;
	}

	static boolean isRecognizedMediaExtension(@Nullable String ext) {
		String mime = mimeTypeFromExtension(ext);
		return mime != null && (mime.startsWith("image/") || mime.startsWith("video/"));
	}

	@Nullable
	static String queryDisplayName(@NonNull Context context, @NonNull Uri uri) {
		if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
			return new File(uri.getPath()).getName();
		}
		if (ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(uri.getScheme())) {
			try (Cursor cursor = context.getContentResolver().query(
				uri,
				new String[]{OpenableColumns.DISPLAY_NAME},
				null,
				null,
				null
			)) {
				if (cursor != null && cursor.moveToFirst()) {
					int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
					if (idx >= 0) {
						String name = cursor.getString(idx);
						if (name != null && !name.trim().isEmpty()) {
							return name.trim();
						}
					}
				}
			} catch (Exception ignored) {
				// Best-effort query
			}
		}
		String last = uri.getLastPathSegment();
		return last != null && !last.isEmpty() ? last : null;
	}

	@Nullable
	static Long queryCreationTimeMs(@NonNull Context context, @NonNull Uri uri) {
		if (!ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(uri.getScheme())) {
			return null;
		}
		String[] projection = new String[]{
			MediaStore.MediaColumns.DATE_TAKEN,
			MediaStore.MediaColumns.DATE_ADDED,
		};
		try (Cursor cursor = context.getContentResolver().query(uri, projection, null, null, null)) {
			if (cursor != null && cursor.moveToFirst()) {
				int takenIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_TAKEN);
				if (takenIdx >= 0 && !cursor.isNull(takenIdx)) {
					long taken = cursor.getLong(takenIdx);
					if (taken > 0L) {
						return taken;
					}
				}
				int addedIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
				if (addedIdx >= 0 && !cursor.isNull(addedIdx)) {
					long addedSec = cursor.getLong(addedIdx);
					if (addedSec > 0L) {
						return addedSec * 1000L;
					}
				}
			}
		} catch (Exception ignored) {
			// Some picker URIs do not expose MediaStore date columns
		}
		return null;
	}

	@Nullable
	static String extractMediaStoreId(@NonNull Uri uri) {
		if (!ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(uri.getScheme())) {
			return null;
		}
		String last = uri.getLastPathSegment();
		if (last == null || last.isEmpty()) {
			return null;
		}
		int colon = last.lastIndexOf(':');
		String candidate = colon >= 0 && colon + 1 < last.length() ? last.substring(colon + 1) : last;
		for (int i = 0; i < candidate.length(); i++) {
			if (!Character.isDigit(candidate.charAt(i))) {
				return null;
			}
		}
		return candidate;
	}

	static String resolveMimeType(@NonNull Context context, @NonNull Uri uri, @Nullable String fileNameHint) {
		String resolverMime = null;
		if (ContentResolver.SCHEME_CONTENT.equalsIgnoreCase(uri.getScheme())) {
			try {
				resolverMime = context.getContentResolver().getType(uri);
			} catch (Exception ignored) {
				resolverMime = null;
			}
		}
		if (resolverMime != null && !resolverMime.isEmpty() && !"application/octet-stream".equalsIgnoreCase(resolverMime)) {
			return resolverMime.toLowerCase(Locale.US);
		}

		String name = fileNameHint != null ? fileNameHint : uri.getLastPathSegment();
		if (name != null) {
			String ext = getExtension(name);
			String extMime = mimeTypeFromExtension(ext);
			if (extMime != null && !"application/octet-stream".equalsIgnoreCase(extMime)) {
				return extMime;
			}
		}

		String sniffed = sniffMimeType(context, uri);
		if (sniffed != null) {
			return sniffed;
		}
		return "application/octet-stream";
	}

	@Nullable
	static String mimeTypeFromExtension(@Nullable String ext) {
		if (ext == null || ext.isEmpty()) {
			return null;
		}
		String lower = ext.toLowerCase(Locale.US);
		switch (lower) {
			case "jpg":
			case "jpeg":
				return "image/jpeg";
			case "png":
				return "image/png";
			case "gif":
				return "image/gif";
			case "webp":
				return "image/webp";
			case "heic":
				return "image/heic";
			case "heif":
				return "image/heif";
			case "avif":
				return "image/avif";
			case "bmp":
				return "image/bmp";
			case "mp4":
			case "m4v":
				return "video/mp4";
			case "mov":
				return "video/quicktime";
			case "webm":
				return "video/webm";
			case "mkv":
				return "video/x-matroska";
			case "3gp":
				return "video/3gpp";
			default:
				String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(lower);
				return mapped != null ? mapped.toLowerCase(Locale.US) : null;
		}
	}

	static String extensionFromMimeType(@Nullable String mimeType, @NonNull String fallback) {
		if (mimeType == null || mimeType.isEmpty()) {
			return fallback;
		}
		String lower = mimeType.toLowerCase(Locale.US);
		switch (lower) {
			case "image/jpeg":
			case "image/jpg":
				return "jpg";
			case "image/png":
				return "png";
			case "image/gif":
				return "gif";
			case "image/webp":
				return "webp";
			case "image/heic":
				return "heic";
			case "image/heif":
				return "heif";
			case "image/avif":
				return "avif";
			case "video/mp4":
				return "mp4";
			case "video/quicktime":
				return "mov";
			case "video/webm":
				return "webm";
			case "video/3gpp":
				return "3gp";
			default:
				String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(lower);
				return (ext != null && !ext.isEmpty()) ? ext.toLowerCase(Locale.US) : fallback;
		}
	}

	@Nullable
	static String sniffMimeType(@NonNull Context context, @NonNull Uri uri) {
		byte[] header = new byte[16];
		int totalRead = 0;
		try (InputStream is = openInputStream(context, uri)) {
			if (is == null) {
				return null;
			}
			while (totalRead < header.length) {
				int n = is.read(header, totalRead, header.length - totalRead);
				if (n <= 0) {
					break;
				}
				totalRead += n;
			}
		} catch (Exception ignored) {
			return null;
		}
		if (totalRead < 4) {
			return null;
		}
		if ((header[0] & 0xFF) == 0xFF && (header[1] & 0xFF) == 0xD8 && (header[2] & 0xFF) == 0xFF) {
			return "image/jpeg";
		}
		if ((header[0] & 0xFF) == 0x89 && header[1] == 'P' && header[2] == 'N' && header[3] == 'G') {
			return "image/png";
		}
		if (header[0] == 'G' && header[1] == 'I' && header[2] == 'F' && header[3] == '8') {
			return "image/gif";
		}
		if (totalRead >= 12 && header[0] == 'R' && header[1] == 'I' && header[2] == 'F' && header[3] == 'F'
			&& header[8] == 'W' && header[9] == 'E' && header[10] == 'B' && header[11] == 'P') {
			return "image/webp";
		}
		if (totalRead >= 12 && header[4] == 'f' && header[5] == 't' && header[6] == 'y' && header[7] == 'p') {
			String brand = new String(header, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.US);
			if (brand.startsWith("avif") || brand.startsWith("avis")) {
				return "image/avif";
			}
			if (brand.startsWith("heic") || brand.startsWith("heix")
				|| brand.startsWith("hevc") || brand.startsWith("hevx")
				|| brand.startsWith("heim") || brand.startsWith("heis")
				|| brand.startsWith("mif1") || brand.startsWith("msf1")) {
				return "image/heic";
			}
			if (brand.startsWith("qt")) {
				return "video/quicktime";
			}
			return "video/mp4";
		}
		if (header[0] == 0x1A && header[1] == 0x45 && (header[2] & 0xFF) == 0xDF && (header[3] & 0xFF) == 0xA3) {
			return "video/webm";
		}
		return null;
	}

	static boolean isHeicMimeOrExt(@Nullable String mimeType, @Nullable String fileName) {
		if (mimeType != null) {
			String lower = mimeType.toLowerCase(Locale.US);
			if ("image/heic".equals(lower) || "image/heif".equals(lower)) {
				return true;
			}
		}
		if (fileName != null) {
			String ext = getExtension(fileName);
			return "heic".equals(ext) || "heif".equals(ext);
		}
		return false;
	}

	private static final class SessionDir {
		final long timestampSec;
		final File dir;

		SessionDir(long timestampSec, File dir) {
			this.timestampSec = timestampSec;
			this.dir = dir;
		}
	}
}
