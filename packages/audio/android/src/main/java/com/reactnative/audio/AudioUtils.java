package com.reactnative.audio;

import android.content.Context;
import android.net.Uri;
import android.text.TextUtils;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReadableType;

import java.io.File;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

final class AudioUtils {

	enum SourceKind {
		FILE,
		RAW_RES,
		ASSET,
		CONTENT,
		HTTP
	}

	static final class ResolvedSource {
		@NonNull
		final SourceKind kind;
		@Nullable
		final File file;
		final int rawResId;
		@Nullable
		final String assetPath;
		@Nullable
		final Uri uri;

		private ResolvedSource(
			@NonNull SourceKind kind,
			@Nullable File file,
			int rawResId,
			@Nullable String assetPath,
			@Nullable Uri uri
		) {
			this.kind = kind;
			this.file = file;
			this.rawResId = rawResId;
			this.assetPath = assetPath;
			this.uri = uri;
		}

		static ResolvedSource file(@NonNull File file) {
			return new ResolvedSource(SourceKind.FILE, file, 0, null, Uri.fromFile(file));
		}

		static ResolvedSource rawRes(int resId) {
			return new ResolvedSource(SourceKind.RAW_RES, null, resId, null, null);
		}

		static ResolvedSource asset(@NonNull String assetPath) {
			return new ResolvedSource(SourceKind.ASSET, null, 0, assetPath, null);
		}

		static ResolvedSource content(@NonNull Uri uri) {
			return new ResolvedSource(SourceKind.CONTENT, null, 0, null, uri);
		}

		static ResolvedSource http(@NonNull Uri uri) {
			return new ResolvedSource(SourceKind.HTTP, null, 0, null, uri);
		}
	}

	private AudioUtils() {}

	static boolean optBool(@Nullable ReadableMap map, @NonNull String key, boolean fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		if (map.getType(key) == ReadableType.Boolean) {
			return map.getBoolean(key);
		}
		return fallback;
	}

	static double optDouble(@Nullable ReadableMap map, @NonNull String key, double fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		if (map.getType(key) == ReadableType.Number) {
			double v = map.getDouble(key);
			return Double.isFinite(v) ? v : fallback;
		}
		return fallback;
	}

	static int optInt(@Nullable ReadableMap map, @NonNull String key, int fallback) {
		return (int) Math.round(optDouble(map, key, fallback));
	}

	@Nullable
	static String optString(@Nullable ReadableMap map, @NonNull String key) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return null;
		}
		if (map.getType(key) == ReadableType.String) {
			return map.getString(key);
		}
		return null;
	}

	@NonNull
	static Map<String, String> optHeaders(@Nullable ReadableMap map, @NonNull String key) {
		if (map == null || !map.hasKey(key) || map.isNull(key) || map.getType(key) != ReadableType.Map) {
			return Collections.emptyMap();
		}
		ReadableMap raw = map.getMap(key);
		if (raw == null) {
			return Collections.emptyMap();
		}
		Map<String, String> result = new LinkedHashMap<>();
		ReadableMapKeySetIterator it = raw.keySetIterator();
		while (it.hasNextKey()) {
			String k = it.nextKey();
			if (TextUtils.isEmpty(k) || raw.isNull(k)) {
				continue;
			}
			ReadableType type = raw.getType(k);
			if (type == ReadableType.String) {
				result.put(k, raw.getString(k));
			} else if (type == ReadableType.Number) {
				result.put(k, String.valueOf(raw.getDouble(k)));
			} else if (type == ReadableType.Boolean) {
				result.put(k, String.valueOf(raw.getBoolean(k)));
			}
		}
		return result;
	}

	static boolean hasSchemePrefix(@Nullable String value, @NonNull String prefix) {
		if (value == null || value.length() < prefix.length()) {
			return false;
		}
		return value.regionMatches(true, 0, prefix, 0, prefix.length());
	}

	@Nullable
	static String extractUriScheme(@NonNull String value) {
		int colon = value.indexOf(':');
		if (colon <= 0) {
			return null;
		}
		char first = value.charAt(0);
		if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
			return null;
		}
		for (int i = 1; i < colon; i++) {
			char c = value.charAt(i);
			boolean valid = (c >= 'a' && c <= 'z')
				|| (c >= 'A' && c <= 'Z')
				|| (c >= '0' && c <= '9')
				|| c == '+' || c == '.' || c == '-';
			if (!valid) {
				return null;
			}
		}
		return value.substring(0, colon).toLowerCase(Locale.ROOT);
	}

	@Nullable
	static String normalizeFilePath(@Nullable String rawPath) {
		if (rawPath == null) {
			return null;
		}
		String trimmed = rawPath.trim();
		if (trimmed.isEmpty()) {
			return null;
		}
		if (hasSchemePrefix(trimmed, "file://")) {
			Uri parsed = Uri.parse(trimmed);
			String path = parsed.getPath();
			if (!TextUtils.isEmpty(path)) {
				return path;
			}
			return trimmed.substring("file://".length());
		}
		return trimmed;
	}

	@NonNull
	static File resolveOutputFile(@NonNull String rawPath) throws AudioException {
		String trimmed = rawPath.trim();
		if (trimmed.isEmpty()) {
			throw new AudioException("EINVAL", "Recording outputPath is empty");
		}
		String scheme = extractUriScheme(trimmed);
		if (scheme != null && !"file".equals(scheme)) {
			throw new AudioException(
				"EINVAL",
				"Recording outputPath does not support URI scheme \"" + scheme + ":\""
			);
		}
		String path = normalizeFilePath(trimmed);
		if (TextUtils.isEmpty(path)) {
			throw new AudioException("EINVAL", "Invalid recording outputPath: " + trimmed);
		}
		File file = new File(path);
		if (file.exists() && file.isDirectory()) {
			throw new AudioException("EINVAL", "Recording outputPath is a directory: " + path);
		}
		return file;
	}

	@NonNull
	static ResolvedSource resolveSource(
		@NonNull Context context,
		@Nullable String rawUri,
		boolean isBundledAsset
	) throws AudioException {
		if (rawUri == null || rawUri.trim().isEmpty()) {
			throw new AudioException("EINVAL", "Audio source URI is empty");
		}
		String trimmed = rawUri.trim();

		if (hasSchemePrefix(trimmed, "http://") || hasSchemePrefix(trimmed, "https://")) {
			Uri uri = Uri.parse(trimmed);
			if (uri == null || TextUtils.isEmpty(uri.getHost())) {
				throw new AudioException("EINVAL", "Invalid audio URL: " + trimmed);
			}
			return ResolvedSource.http(uri);
		}

		if (hasSchemePrefix(trimmed, "content://")) {
			return ResolvedSource.content(Uri.parse(trimmed));
		}

		if (hasSchemePrefix(trimmed, "asset://")) {
			String path = trimmed.substring("asset://".length());
			while (path.startsWith("/")) {
				path = path.substring(1);
			}
			if (path.isEmpty()) {
				throw new AudioException("EINVAL", "Empty asset path: " + trimmed);
			}
			return ResolvedSource.asset(path);
		}

		if (hasSchemePrefix(trimmed, "file:///android_asset/")) {
			String path = trimmed.substring("file:///android_asset/".length());
			if (path.isEmpty()) {
				throw new AudioException("EINVAL", "Empty android_asset path: " + trimmed);
			}
			return ResolvedSource.asset(path);
		}

		if (hasSchemePrefix(trimmed, "file://") || trimmed.startsWith("/")) {
			String path = normalizeFilePath(trimmed);
			if (TextUtils.isEmpty(path)) {
				throw new AudioException("EINVAL", "Invalid audio file path: " + trimmed);
			}
			File file = new File(path);
			if (!file.exists() || file.isDirectory()) {
				throw new AudioException("ENOENT", "Audio file not found: " + path);
			}
			return ResolvedSource.file(file);
		}

		// Metro Android release assets resolve to bare res/raw resource names without scheme
		if (isBundledAsset || extractUriScheme(trimmed) == null) {
			String resName = trimmed;
			int dot = resName.lastIndexOf('.');
			if (dot > 0) {
				resName = resName.substring(0, dot);
			}
			int rawId = context.getResources().getIdentifier(resName, "raw", context.getPackageName());
			if (rawId != 0) {
				return ResolvedSource.rawRes(rawId);
			}
			int drawableId = context.getResources().getIdentifier(resName, "drawable", context.getPackageName());
			if (drawableId != 0) {
				return ResolvedSource.rawRes(drawableId);
			}
			throw new AudioException("ENOENT", "Bundled audio resource not found: " + trimmed);
		}

		throw new AudioException("EINVAL", "Unsupported audio source URI: " + trimmed);
	}

	static double amplitudeToDecibels(int amplitude) {
		if (amplitude <= 0) {
			return -160.0;
		}
		double ratio = Math.min(1.0, amplitude / 32767.0);
		double db = 20.0 * Math.log10(ratio);
		return Double.isFinite(db) ? Math.max(-160.0, Math.min(0.0, db)) : -160.0;
	}

	static double normalizeDecibels(double decibels) {
		if (!Double.isFinite(decibels) || decibels <= -60.0) {
			return 0.0;
		}
		if (decibels >= 0.0) {
			return 1.0;
		}
		double linear = (decibels + 60.0) / 60.0;
		double shaped = Math.pow(linear, 1.35);
		return Math.max(0.0, Math.min(1.0, shaped));
	}

	@NonNull
	static File getTempRecordingsDir(@NonNull Context context) {
		File dir = new File(context.getCacheDir(), "sdcx_audio");
		if (!dir.exists()) {
			dir.mkdirs();
		}
		return dir;
	}

	@NonNull
	static File createTempRecordingFile(@NonNull Context context, @NonNull String extension) {
		File dir = getTempRecordingsDir(context);
		String ext = TextUtils.isEmpty(extension) ? "m4a" : extension;
		String suffix = UUID.randomUUID().toString().replace("-", "").substring(0, 6);
		String name = "rec_" + System.currentTimeMillis() + "_" + suffix + "." + ext;
		return new File(dir, name);
	}
}
