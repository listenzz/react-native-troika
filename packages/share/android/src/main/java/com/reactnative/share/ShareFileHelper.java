package com.reactnative.share;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

final class ShareFileHelper {

	private static final String STAGING_DIR_NAME = "sdcx-share-staging";
	private static final long STAGING_TTL_MS = 24L * 60L * 60L * 1000L;
	private static final long LEGACY_SECONDS_THRESHOLD = 1_000_000_000_000L;
	private static final int MAX_RETAINED_SESSIONS = 5;
	private static final int MAX_FILENAME_LENGTH = 200;
	private static final int STREAM_BUFFER_SIZE = 64 * 1024;

	private static final Map<String, String> EXTENSION_MIME_MAP;

	static {
		Map<String, String> map = new HashMap<>();
		map.put("txt", "text/plain");
		map.put("log", "text/plain");
		map.put("ini", "text/plain");
		map.put("cfg", "text/plain");
		map.put("conf", "text/plain");
		map.put("yaml", "text/plain");
		map.put("yml", "text/plain");
		map.put("toml", "text/plain");
		map.put("sh", "text/plain");
		map.put("env", "text/plain");
		map.put("properties", "text/plain");
		map.put("md", "text/markdown");
		map.put("markdown", "text/markdown");
		map.put("csv", "text/csv");
		map.put("html", "text/html");
		map.put("htm", "text/html");
		map.put("xml", "application/xml");
		map.put("json", "application/json");
		map.put("jsonl", "application/json");
		map.put("ndjson", "application/json");
		map.put("pdf", "application/pdf");
		map.put("jpg", "image/jpeg");
		map.put("jpeg", "image/jpeg");
		map.put("png", "image/png");
		map.put("gif", "image/gif");
		map.put("webp", "image/webp");
		map.put("heic", "image/heic");
		map.put("heif", "image/heif");
		map.put("bmp", "image/bmp");
		map.put("svg", "image/svg+xml");
		map.put("mp3", "audio/mpeg");
		map.put("wav", "audio/wav");
		map.put("m4a", "audio/mp4");
		map.put("ogg", "audio/ogg");
		map.put("aac", "audio/aac");
		map.put("mp4", "video/mp4");
		map.put("mov", "video/quicktime");
		map.put("webm", "video/webm");
		map.put("mkv", "video/x-matroska");
		map.put("zip", "application/zip");
		map.put("gz", "application/gzip");
		map.put("tgz", "application/gzip");
		map.put("tar", "application/x-tar");
		map.put("doc", "application/msword");
		map.put("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
		map.put("xls", "application/vnd.ms-excel");
		map.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
		map.put("ppt", "application/vnd.ms-powerpoint");
		map.put("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
		map.put("rtf", "application/rtf");
		map.put("apk", "application/vnd.android.package-archive");
		EXTENSION_MIME_MAP = Collections.unmodifiableMap(map);
	}

	static final class PreparedFile {
		@NonNull
		final Uri uri;
		@NonNull
		final String mimeType;
		@NonNull
		final String displayName;

		PreparedFile(@NonNull Uri uri, @NonNull String mimeType, @NonNull String displayName) {
			this.uri = uri;
			this.mimeType = mimeType;
			this.displayName = displayName;
		}
	}

	private ShareFileHelper() {
	}

	@NonNull
	static String getAuthority(@NonNull Context context) {
		return context.getPackageName() + ".sdcx.share.fileprovider";
	}

	@Nullable
	static String extractUriScheme(@Nullable String input) {
		if (input == null || input.isEmpty() || input.charAt(0) == '/') {
			return null;
		}
		char first = input.charAt(0);
		boolean isAlpha = (first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z');
		if (!isAlpha) {
			return null;
		}
		for (int i = 1; i < input.length(); i++) {
			char c = input.charAt(i);
			if (c == ':') {
				return input.substring(0, i).toLowerCase(Locale.US);
			}
			boolean valid = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
				|| (c >= '0' && c <= '9') || c == '+' || c == '-' || c == '.';
			if (!valid) {
				return null;
			}
		}
		return null;
	}

	static boolean isContentUri(@Nullable String path) {
		if (path == null) {
			return false;
		}
		return "content".equals(extractUriScheme(path.trim()));
	}

	@NonNull
	static String createSessionId() {
		long nowMs = System.currentTimeMillis();
		String shortUuid = UUID.randomUUID().toString().substring(0, 8).toLowerCase(Locale.US);
		return nowMs + "_" + shortUuid;
	}

	@NonNull
	static PreparedFile resolveAndPrepareFile(
		@NonNull Context context,
		@Nullable String rawPath,
		@Nullable String explicitMimeType,
		@Nullable String customFilename,
		@NonNull String sessionId,
		@Nullable Set<String> usedNames,
		@NonNull String fallbackMimeType
	) throws ShareException {
		if (rawPath == null || rawPath.trim().isEmpty()) {
			throw new ShareException("EINVAL", "File path must be a non-empty string.");
		}

		String trimmedCustomName = customFilename != null ? customFilename.trim() : "";

		if (isContentUri(rawPath)) {
			Uri contentUri = Uri.parse(rawPath.trim());
			verifyContentUriReadable(context, contentUri);
			String sourceName = resolveContentDisplayName(context, contentUri);
			if (!trimmedCustomName.isEmpty()) {
				String safeName = sanitizeFilename(trimmedCustomName, sourceName);
				File staged = stageContentUri(context, contentUri, safeName, sessionId, usedNames);
				Uri providerUri = FileProvider.getUriForFile(context, getAuthority(context), staged);
				String mime = inferMimeType(context, contentUri, staged.getName(), explicitMimeType, fallbackMimeType);
				return new PreparedFile(providerUri, mime, staged.getName());
			}
			String mime = inferMimeType(context, contentUri, sourceName, explicitMimeType, fallbackMimeType);
			return new PreparedFile(contentUri, mime, sourceName);
		}

		File file = resolveLocalFile(rawPath);
		String authority = getAuthority(context);

		if (!trimmedCustomName.isEmpty()) {
			String safeName = sanitizeFilename(trimmedCustomName, file.getName());
			File staged = stageLocalFile(context, file, safeName, sessionId, usedNames);
			Uri providerUri = FileProvider.getUriForFile(context, authority, staged);
			String mime = inferMimeType(context, null, staged.getName(), explicitMimeType, fallbackMimeType);
			return new PreparedFile(providerUri, mime, staged.getName());
		}

		Uri providerUri;
		String displayName = file.getName();
		try {
			providerUri = FileProvider.getUriForFile(context, authority, file);
		} catch (IllegalArgumentException outsideRoots) {
			String safeName = sanitizeFilename(null, file.getName());
			File staged = stageLocalFile(context, file, safeName, sessionId, usedNames);
			providerUri = FileProvider.getUriForFile(context, authority, staged);
			displayName = staged.getName();
		}

		String mime = inferMimeType(context, null, displayName, explicitMimeType, fallbackMimeType);
		return new PreparedFile(providerUri, mime, displayName);
	}

	static boolean hasMatchingActivity(@NonNull Context context, @NonNull Intent intent) {
		PackageManager pm = context.getPackageManager();
		List<ResolveInfo> matches;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
			matches = pm.queryIntentActivities(
				intent,
				PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY)
			);
		} else {
			@SuppressWarnings("deprecation")
			List<ResolveInfo> legacyMatches = pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
			matches = legacyMatches;
		}
		return matches != null && !matches.isEmpty();
	}

	static boolean canPreviewFile(
		@NonNull Context context,
		@Nullable String rawPath,
		@Nullable String explicitMimeType
	) {
		if (rawPath == null || rawPath.trim().isEmpty()) {
			return false;
		}
		try {
			Uri probeUri;
			String mimeType;
			if (isContentUri(rawPath)) {
				Uri contentUri = Uri.parse(rawPath.trim());
				verifyContentUriReadable(context, contentUri);
				String name = resolveContentDisplayName(context, contentUri);
				probeUri = contentUri;
				mimeType = inferMimeType(context, contentUri, name, explicitMimeType, "application/octet-stream");
			} else {
				File file = resolveLocalFile(rawPath);
				mimeType = inferMimeType(context, null, file.getName(), explicitMimeType, "application/octet-stream");
				String authority = getAuthority(context);
				try {
					probeUri = FileProvider.getUriForFile(context, authority, file);
				} catch (IllegalArgumentException outsideRoots) {
					probeUri = new Uri.Builder()
						.scheme("content")
						.authority(authority)
						.appendPath("probe")
						.appendPath(sanitizeFilename(null, file.getName()))
						.build();
				}
			}

			Intent intent = new Intent(Intent.ACTION_VIEW);
			intent.setDataAndType(probeUri, mimeType);
			intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
			return hasMatchingActivity(context, intent);
		} catch (Exception ignored) {
			return false;
		}
	}

	@NonNull
	static String computeCommonMimeType(@NonNull List<PreparedFile> files) {
		if (files.isEmpty()) {
			return "text/plain";
		}
		if (files.size() == 1) {
			return files.get(0).mimeType;
		}
		String first = files.get(0).mimeType;
		String firstMajor = majorTypeOf(first);
		boolean allExact = true;
		boolean allSameMajor = firstMajor != null;

		for (int i = 1; i < files.size(); i++) {
			String mime = files.get(i).mimeType;
			if (!first.equalsIgnoreCase(mime)) {
				allExact = false;
			}
			if (allSameMajor) {
				String major = majorTypeOf(mime);
				if (major == null || !firstMajor.equalsIgnoreCase(major)) {
					allSameMajor = false;
				}
			}
		}

		if (allExact) {
			return first;
		}
		if (allSameMajor) {
			return firstMajor + "/*";
		}
		return "*/*";
	}

	@Nullable
	static ClipData buildClipData(@NonNull List<PreparedFile> files, @NonNull String commonMimeType) {
		if (files.isEmpty()) {
			return null;
		}
		PreparedFile first = files.get(0);
		ClipData clipData = new ClipData(
			first.displayName,
			new String[]{commonMimeType},
			new ClipData.Item(first.uri)
		);
		for (int i = 1; i < files.size(); i++) {
			clipData.addItem(new ClipData.Item(files.get(i).uri));
		}
		return clipData;
	}

	static void sweepStaleStagingDirs(@NonNull Context context, @Nullable String excludeSessionId) {
		File root = getStagingRoot(context);
		if (!root.exists() || !root.isDirectory()) {
			return;
		}
		File[] children = root.listFiles();
		if (children == null || children.length == 0) {
			return;
		}

		long nowMs = System.currentTimeMillis();
		List<SessionDir> valid = new ArrayList<>();

		for (File child : children) {
			String name = child.getName();
			if (excludeSessionId != null && excludeSessionId.equals(name)) {
				continue;
			}
			int sep = name.indexOf('_');
			if (sep <= 0) {
				deleteRecursively(child);
				continue;
			}
			long ts;
			try {
				ts = Long.parseLong(name.substring(0, sep));
			} catch (NumberFormatException ignored) {
				deleteRecursively(child);
				continue;
			}
			if (ts > 0 && ts < LEGACY_SECONDS_THRESHOLD) {
				ts *= 1000L;
			}
			if (ts <= 0 || (nowMs - ts) > STAGING_TTL_MS) {
				deleteRecursively(child);
			} else {
				valid.add(new SessionDir(ts, name, child));
			}
		}

		if (valid.size() > MAX_RETAINED_SESSIONS) {
			Collections.sort(valid, (a, b) -> {
				int cmp = Long.compare(b.timestampMs, a.timestampMs);
				return cmp != 0 ? cmp : b.name.compareTo(a.name);
			});
			for (int i = MAX_RETAINED_SESSIONS; i < valid.size(); i++) {
				deleteRecursively(valid.get(i).dir);
			}
		}
	}

	static void clearStagingCacheExcluding(@NonNull Context context, @Nullable String activeSessionId)
		throws ShareException {
		File root = getStagingRoot(context);
		if (!root.exists()) {
			return;
		}
		if (activeSessionId == null || activeSessionId.isEmpty()) {
			if (!deleteRecursively(root)) {
				throw new ShareException("EFAILED", "Failed to clear share staging cache.");
			}
			return;
		}
		File[] children = root.listFiles();
		if (children == null) {
			return;
		}
		boolean allDeleted = true;
		for (File child : children) {
			if (activeSessionId.equals(child.getName())) {
				continue;
			}
			if (!deleteRecursively(child)) {
				allDeleted = false;
			}
		}
		if (!allDeleted) {
			throw new ShareException("EFAILED", "Failed to clear some stale share staging entries.");
		}
	}

	@NonNull
	private static File getStagingRoot(@NonNull Context context) {
		return new File(context.getCacheDir(), STAGING_DIR_NAME);
	}

	@NonNull
	private static File resolveLocalFile(@NonNull String rawPath) throws ShareException {
		String trimmed = rawPath.trim();
		String scheme = extractUriScheme(trimmed);
		String path = rawPath;

		if (scheme != null) {
			if (!"file".equals(scheme)) {
				throw new ShareException(
					"EINVAL",
					"Unsupported URI scheme \"" + scheme + ":\" for local file path."
				);
			}
			Uri uri = Uri.parse(trimmed);
			String uriPath = uri.getPath();
			String stripped = trimmed.regionMatches(true, 0, "file://", 0, 7)
				? trimmed.substring(7)
				: trimmed.substring(5);

			if (uriPath != null && !uriPath.isEmpty() && new File(uriPath).exists()) {
				path = uriPath;
			} else if (!stripped.isEmpty() && new File(stripped).exists()) {
				path = stripped;
			} else if (uriPath != null && !uriPath.isEmpty()) {
				path = uriPath;
			} else {
				path = stripped;
			}
		}

		if (path.isEmpty()) {
			throw new ShareException("EINVAL", "Invalid file path: " + rawPath);
		}

		File file = new File(path);
		try {
			file = file.getCanonicalFile();
		} catch (IOException ignored) {
			file = file.getAbsoluteFile();
		}

		if (!file.exists()) {
			throw new ShareException("ENOENT", "File does not exist: " + file.getPath());
		}
		if (file.isDirectory()) {
			throw new ShareException("EINVAL", "Path is a directory: " + file.getPath());
		}
		if (!file.canRead()) {
			throw new ShareException("ENOENT", "File is not readable: " + file.getPath());
		}
		return file;
	}

	private static void verifyContentUriReadable(@NonNull Context context, @NonNull Uri uri) throws ShareException {
		ContentResolver resolver = context.getContentResolver();
		try (AssetFileDescriptor afd = resolver.openAssetFileDescriptor(uri, "r")) {
			if (afd == null) {
				throw new ShareException("ENOENT", "Unable to open content URI: " + uri);
			}
		} catch (ShareException e) {
			throw e;
		} catch (Exception e) {
			throw new ShareException("ENOENT", "Unable to read content URI: " + uri, e);
		}
	}

	@NonNull
	private static String resolveContentDisplayName(@NonNull Context context, @NonNull Uri uri) {
		ContentResolver resolver = context.getContentResolver();
		try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
			if (cursor != null && cursor.moveToFirst()) {
				int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
				if (idx >= 0) {
					String displayName = cursor.getString(idx);
					if (displayName != null && !displayName.trim().isEmpty()) {
						return displayName.trim();
					}
				}
			}
		} catch (Exception ignored) {
			// Fall back to URI segment below.
		}
		String segment = uri.getLastPathSegment();
		return (segment != null && !segment.trim().isEmpty()) ? segment.trim() : "file";
	}

	@NonNull
	private static File stageLocalFile(
		@NonNull Context context,
		@NonNull File source,
		@NonNull String targetFilename,
		@NonNull String sessionId,
		@Nullable Set<String> usedNames
	) throws ShareException {
		File dest = prepareStagingDestination(context, targetFilename, sessionId, usedNames);
		try (InputStream in = new FileInputStream(source)) {
			copyStreamToFile(in, dest);
			return dest;
		} catch (IOException e) {
			deleteQuietly(dest);
			throw new ShareException("EFAILED", "Failed to stage file for sharing: " + e.getMessage(), e);
		}
	}

	@NonNull
	private static File stageContentUri(
		@NonNull Context context,
		@NonNull Uri sourceUri,
		@NonNull String targetFilename,
		@NonNull String sessionId,
		@Nullable Set<String> usedNames
	) throws ShareException {
		File dest = prepareStagingDestination(context, targetFilename, sessionId, usedNames);
		try (InputStream in = context.getContentResolver().openInputStream(sourceUri)) {
			if (in == null) {
				throw new ShareException("ENOENT", "Unable to open content URI stream: " + sourceUri);
			}
			copyStreamToFile(in, dest);
			return dest;
		} catch (ShareException e) {
			deleteQuietly(dest);
			throw e;
		} catch (Exception e) {
			deleteQuietly(dest);
			throw new ShareException("EFAILED", "Failed to stage content URI: " + e.getMessage(), e);
		}
	}

	@NonNull
	private static File prepareStagingDestination(
		@NonNull Context context,
		@NonNull String safeFilename,
		@NonNull String sessionId,
		@Nullable Set<String> usedNames
	) throws ShareException {
		File sessionDir = new File(getStagingRoot(context), sessionId);
		if (!sessionDir.exists()) {
			sweepStaleStagingDirs(context, sessionId);
			if (!sessionDir.mkdirs() && !sessionDir.isDirectory()) {
				throw new ShareException("EFAILED", "Failed to create share staging directory.");
			}
		}
		String uniqueName = deduplicateFilename(safeFilename, usedNames);
		return new File(sessionDir, uniqueName);
	}

	private static void copyStreamToFile(@NonNull InputStream in, @NonNull File dest) throws IOException {
		byte[] buffer = new byte[STREAM_BUFFER_SIZE];
		try (OutputStream out = new FileOutputStream(dest)) {
			int read;
			while ((read = in.read(buffer)) != -1) {
				out.write(buffer, 0, read);
			}
			out.flush();
		}
	}

	@NonNull
	static String sanitizeFilename(@Nullable String rawFilename, @NonNull String fallbackName) {
		String safeFallback = cleanFilenameSegment(fallbackName);
		if (safeFallback.isEmpty()) {
			safeFallback = "file";
		}
		if (rawFilename == null || rawFilename.isEmpty()) {
			return safeFallback;
		}
		String sanitized = cleanFilenameSegment(rawFilename);
		if (sanitized.isEmpty()) {
			return safeFallback;
		}
		String sanitizedExt = extensionOf(sanitized);
		String fallbackExt = extensionOf(safeFallback);
		if (sanitizedExt.isEmpty() && !fallbackExt.isEmpty()) {
			sanitized = sanitized + "." + fallbackExt;
		}
		return sanitized;
	}

	@NonNull
	private static String truncateSafe(@NonNull String input, int maxLen) {
		if (input.length() <= maxLen) {
			return input;
		}
		int cut = maxLen;
		if (cut > 0 && Character.isHighSurrogate(input.charAt(cut - 1))) {
			cut -= 1;
		}
		return input.substring(0, cut);
	}

	@NonNull
	private static String cleanFilenameSegment(@Nullable String input) {
		if (input == null || input.isEmpty()) {
			return "";
		}
		StringBuilder sb = new StringBuilder(input.length());
		for (int i = 0; i < input.length(); i++) {
			char c = input.charAt(i);
			if (c < 0x20 || c == 0x7F || c == '/' || c == '\\' || c == ':'
				|| c == '*' || c == '?' || c == '"' || c == '<' || c == '>' || c == '|') {
				sb.append('_');
			} else {
				sb.append(c);
			}
		}
		int start = 0;
		int end = sb.length();
		while (start < end && (Character.isWhitespace(sb.charAt(start)) || sb.charAt(start) == '.')) {
			start += 1;
		}
		while (end > start && (Character.isWhitespace(sb.charAt(end - 1)) || sb.charAt(end - 1) == '.')) {
			end -= 1;
		}
		String trimmed = sb.substring(start, end);
		if (trimmed.length() > MAX_FILENAME_LENGTH) {
			String ext = extensionOf(trimmed);
			if (!ext.isEmpty() && ext.length() < 24) {
				int stemLimit = MAX_FILENAME_LENGTH - ext.length() - 1;
				String stem = truncateSafe(stemOf(trimmed), stemLimit);
				trimmed = !stem.isEmpty() ? stem + "." + ext : truncateSafe(trimmed, MAX_FILENAME_LENGTH);
			} else {
				trimmed = truncateSafe(trimmed, MAX_FILENAME_LENGTH);
			}
		}
		return trimmed;
	}

	@NonNull
	private static String deduplicateFilename(@NonNull String filename, @Nullable Set<String> usedNames) {
		if (usedNames == null) {
			return filename;
		}
		String candidate = filename;
		String stem = stemOf(filename);
		String ext = extensionOf(filename);
		int suffix = 2;
		while (usedNames.contains(candidate.toLowerCase(Locale.US))) {
			if (!ext.isEmpty()) {
				candidate = stem + " (" + suffix + ")." + ext;
			} else {
				candidate = stem + " (" + suffix + ")";
			}
			suffix += 1;
		}
		usedNames.add(candidate.toLowerCase(Locale.US));
		return candidate;
	}

	@NonNull
	static String inferMimeType(
		@NonNull Context context,
		@Nullable Uri contentUri,
		@NonNull String filename,
		@Nullable String explicitMimeType,
		@NonNull String fallbackMimeType
	) {
		String normalizedExplicit = normalizeMimeType(explicitMimeType);
		if (normalizedExplicit != null && !"*/*".equals(normalizedExplicit)) {
			return normalizedExplicit;
		}

		if (contentUri != null) {
			try {
				String resolverType = normalizeMimeType(context.getContentResolver().getType(contentUri));
				if (resolverType != null
					&& !"application/octet-stream".equals(resolverType)
					&& !"*/*".equals(resolverType)) {
					return resolverType;
				}
			} catch (Exception ignored) {
				// Continue to extension inference.
			}
		}

		String ext = extensionOf(filename).toLowerCase(Locale.US);
		if (!ext.isEmpty()) {
			String mapped = EXTENSION_MIME_MAP.get(ext);
			if (mapped != null) {
				return mapped;
			}
			String fromSystem = normalizeMimeType(MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext));
			if (fromSystem != null) {
				return fromSystem;
			}
		}

		if (normalizedExplicit != null) {
			return normalizedExplicit;
		}
		return fallbackMimeType;
	}

	@Nullable
	private static String normalizeMimeType(@Nullable String mime) {
		if (mime == null) {
			return null;
		}
		String value = mime;
		int semi = value.indexOf(';');
		if (semi >= 0) {
			value = value.substring(0, semi);
		}
		value = value.trim().toLowerCase(Locale.US);
		int slash = value.indexOf('/');
		if (slash <= 0 || slash >= value.length() - 1 || value.indexOf('/', slash + 1) >= 0) {
			return null;
		}
		for (int i = 0; i < value.length(); i++) {
			char c = value.charAt(i);
			if (c <= 0x20 || c >= 0x7F) {
				return null;
			}
		}
		return value;
	}

	@Nullable
	private static String majorTypeOf(@NonNull String mime) {
		int slash = mime.indexOf('/');
		if (slash <= 0) {
			return null;
		}
		String major = mime.substring(0, slash).trim().toLowerCase(Locale.US);
		return (major.isEmpty() || "*".equals(major)) ? null : major;
	}

	@NonNull
	private static String extensionOf(@NonNull String filename) {
		int dot = filename.lastIndexOf('.');
		if (dot <= 0 || dot >= filename.length() - 1) {
			return "";
		}
		return filename.substring(dot + 1);
	}

	@NonNull
	private static String stemOf(@NonNull String filename) {
		int dot = filename.lastIndexOf('.');
		if (dot <= 0 || dot >= filename.length() - 1) {
			return filename;
		}
		return filename.substring(0, dot);
	}

	private static void deleteQuietly(@Nullable File file) {
		if (file != null && file.exists()) {
			//noinspection ResultOfMethodCallIgnored
			file.delete();
		}
	}

	private static boolean deleteRecursively(@NonNull File target) {
		boolean ok = true;
		if (target.isDirectory()) {
			File[] children = target.listFiles();
			if (children != null) {
				for (File child : children) {
					if (!deleteRecursively(child)) {
						ok = false;
					}
				}
			}
		}
		if (target.exists() && !target.delete()) {
			ok = false;
		}
		return ok;
	}

	private static final class SessionDir {
		final long timestampMs;
		@NonNull
		final String name;
		@NonNull
		final File dir;

		SessionDir(long timestampMs, @NonNull String name, @NonNull File dir) {
			this.timestampMs = timestampMs;
			this.name = name;
			this.dir = dir;
		}
	}
}
