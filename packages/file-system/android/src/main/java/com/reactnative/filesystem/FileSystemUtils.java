package com.reactnative.filesystem;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.Os;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableMap;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.UUID;

import okhttp3.Headers;
import okhttp3.HttpUrl;

final class FileSystemUtils {

	static final int STREAM_BUFFER_SIZE = 64 * 1024;

	private FileSystemUtils() {
	}

	static boolean isContentUri(@Nullable String rawPath) {
		return rawPath != null && rawPath.startsWith("content://");
	}

	static void validateHttpUrl(@Nullable String url) throws FileSystemException {
		if (url == null || url.isEmpty()) {
			throw new FileSystemException("EINVAL", "URL must be a non-empty http(s) URL");
		}
		HttpUrl parsed = HttpUrl.parse(url);
		if (parsed == null) {
			throw new FileSystemException("EINVAL", "Invalid HTTP(S) URL: " + url);
		}
		String scheme = parsed.scheme();
		if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
			throw new FileSystemException("EINVAL", "Invalid HTTP(S) URL: " + url);
		}
	}

	@NonNull
	static String trimTrailingSlash(@Nullable String path) {
		if (path == null) {
			return "";
		}
		String result = path;
		while (result.length() > 1 && result.endsWith("/")) {
			result = result.substring(0, result.length() - 1);
		}
		return result;
	}

	@NonNull
	private static String decodePercentEncodedPath(@NonNull String input) {
		int len = input.length();
		if (input.indexOf('%') < 0) {
			return input;
		}
		ByteArrayOutputStream out = new ByteArrayOutputStream(len);
		for (int i = 0; i < len; ) {
			char c = input.charAt(i);
			if (c == '%' && i + 2 < len) {
				int hi = Character.digit(input.charAt(i + 1), 16);
				int lo = Character.digit(input.charAt(i + 2), 16);
				if (hi >= 0 && lo >= 0) {
					out.write((hi << 4) | lo);
					i += 3;
					continue;
				}
			}
			// Preserve non-ASCII characters by encoding as UTF-8 bytes.
			if (c < 0x80) {
				out.write((byte) c);
				i += 1;
			} else {
				int codePoint = input.codePointAt(i);
				int charCount = Character.charCount(codePoint);
				byte[] utf8 = input.substring(i, i + charCount).getBytes(StandardCharsets.UTF_8);
				out.write(utf8, 0, utf8.length);
				i += charCount;
			}
		}
		return new String(out.toByteArray(), StandardCharsets.UTF_8);
	}

	@NonNull
	static String normalizeFilePath(@Nullable String rawPath) throws FileSystemException {
		if (rawPath == null || rawPath.isEmpty()) {
			throw new FileSystemException("EINVAL", "Path must be a non-empty string");
		}
		if (isContentUri(rawPath)) {
			throw new FileSystemException("EINVAL", "Target path cannot be a content:// URI: " + rawPath);
		}
		String resolved = rawPath;
		if (rawPath.startsWith("file://")) {
			String stripped = rawPath.substring("file://".length());
			if (stripped.startsWith("localhost/")) {
				stripped = stripped.substring("localhost".length());
			}
			resolved = decodePercentEncodedPath(stripped);
		}
		if (resolved.isEmpty()) {
			throw new FileSystemException("EINVAL", "Resolved path is empty");
		}
		return trimTrailingSlash(resolved);
	}

	static boolean isSymbolicLink(@NonNull File file) {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			try {
				return Files.isSymbolicLink(file.toPath());
			} catch (Exception ignored) {
			}
		}
		try {
			File parent = file.getParentFile();
			File canonicalFile;
			if (parent == null) {
				canonicalFile = file;
			} else {
				File canonicalParent = parent.getCanonicalFile();
				canonicalFile = new File(canonicalParent, file.getName());
			}
			return !canonicalFile.getCanonicalFile().equals(canonicalFile.getAbsoluteFile());
		} catch (IOException ignored) {
			return false;
		}
	}

	static boolean existsOrSymlink(@NonNull File file) {
		return file.exists() || isSymbolicLink(file);
	}

	static boolean isRealDirectory(@NonNull File file) {
		return !isSymbolicLink(file) && file.isDirectory();
	}

	static boolean pathIsInsideOrEqual(@NonNull File parent, @NonNull File candidate) {
		try {
			String p = trimTrailingSlash(parent.getCanonicalPath());
			String c = trimTrailingSlash(candidate.getCanonicalPath());
			if (c.equals(p)) {
				return true;
			}
			if ("/".equals(p)) {
				return c.startsWith("/");
			}
			return c.startsWith(p + File.separator);
		} catch (IOException ignored) {
			String p = trimTrailingSlash(parent.getAbsolutePath());
			String c = trimTrailingSlash(candidate.getAbsolutePath());
			return c.equals(p) || c.startsWith(p + File.separator);
		}
	}

	@NonNull
	static File ensureParentDirectory(@NonNull File target) throws FileSystemException {
		File parent = target.getParentFile();
		if (parent == null) {
			return target;
		}
		if (parent.exists()) {
			if (!parent.isDirectory()) {
				throw new FileSystemException("ENOTDIR", "Parent path is not a directory: " + parent.getAbsolutePath());
			}
			return target;
		}
		if (!parent.mkdirs() && !parent.isDirectory()) {
			throw new FileSystemException("EIO", "Failed to create parent directory: " + parent.getAbsolutePath());
		}
		return target;
	}

	@NonNull
	static File siblingTempFile(@NonNull File target, @NonNull String suffix) {
		File parent = target.getParentFile();
		String name = "." + target.getName() + "." + UUID.randomUUID().toString() + "." + suffix;
		return parent != null ? new File(parent, name) : new File(name);
	}

	static void atomicReplace(@NonNull File sourceTemp, @NonNull File destination, boolean overwrite)
		throws FileSystemException {
		if (!existsOrSymlink(sourceTemp)) {
			throw new FileSystemException("ENOENT", "Source does not exist: " + sourceTemp.getAbsolutePath());
		}
		File parent = destination.getParentFile();
		if (parent != null) {
			if (!parent.exists()) {
				throw new FileSystemException("ENOENT", "Parent directory does not exist: " + parent.getAbsolutePath());
			}
			if (!parent.isDirectory()) {
				throw new FileSystemException("ENOTDIR", "Parent path is not a directory: " + parent.getAbsolutePath());
			}
		}

		boolean srcIsDir = isRealDirectory(sourceTemp);
		boolean dstExists = existsOrSymlink(destination);
		boolean dstIsDir = dstExists && isRealDirectory(destination);

		if (dstExists && !overwrite) {
			throw new FileSystemException("EEXIST", "Destination already exists: " + destination.getAbsolutePath());
		}
		if (!srcIsDir && dstIsDir) {
			throw new FileSystemException("EISDIR", "Destination is a directory: " + destination.getAbsolutePath());
		}
		if (srcIsDir && dstExists && !dstIsDir) {
			throw new FileSystemException("ENOTDIR", "Destination is not a directory: " + destination.getAbsolutePath());
		}
		if (srcIsDir && (pathIsInsideOrEqual(sourceTemp, destination)
			|| (dstExists && pathIsInsideOrEqual(destination, sourceTemp)))) {
			throw new FileSystemException(
				"EINVAL",
				"Cannot replace overlapping directories: " + sourceTemp.getAbsolutePath() + " -> " + destination.getAbsolutePath()
			);
		}

		if (!srcIsDir) {
			// Fast path: same-mount atomic rename (no pre-delete of destination on API 24-25).
			if (trySameMountRename(sourceTemp, destination, overwrite)) {
				return;
			}
			// Cross-mount fallback: copy into sibling temp file + fsync + atomic replace, then delete source.
			File sibling = siblingTempFile(destination, "move");
			boolean replaced = false;
			try {
				copyFileStream(sourceTemp, sibling);
				if (!trySameMountRename(sibling, destination, overwrite)) {
					throw new FileSystemException(
						"EIO",
						"Failed to atomically replace destination: " + destination.getAbsolutePath()
					);
				}
				replaced = true;
			} catch (IOException e) {
				throw new FileSystemException(
					"EIO",
					"Failed to move file to " + destination.getAbsolutePath() + ": " + e.getMessage(),
					e
				);
			} finally {
				if (!replaced) {
					deleteQuietly(sibling);
				}
			}
			deleteRecursively(sourceTemp);
			return;
		}

		// Directory replacement: try zero-copy same-mount rename first; if cross-mount, stage the
		// full copy into a sibling temp directory before touching the existing destination so a
		// crash or ENOSPC mid-copy leaves the existing destination intact.
		if (!dstIsDir) {
			if (trySameMountRename(sourceTemp, destination, overwrite)) {
				return;
			}
		} else if (mayShareDevice(sourceTemp, destination)) {
			File probeBackup = siblingTempFile(destination, "backup");
			if (trySameMountRename(destination, probeBackup, true)) {
				if (trySameMountRename(sourceTemp, destination, true)) {
					deleteQuietly(probeBackup);
					return;
				}
				// Cross-mount despite matching st_dev (e.g., bind mount): restore destination
				// immediately before starting the slow recursive copy.
				if (!trySameMountRename(probeBackup, destination, true)) {
					throw new FileSystemException(
						"EIO",
						"Failed to restore destination directory after cross-mount rename attempt: "
							+ destination.getAbsolutePath()
					);
				}
			}
		}

		File siblingDir = siblingTempFile(destination, "movedir");
		File backupDir = null;
		boolean replaced = false;
		try {
			copyDirectoryRecursive(sourceTemp, siblingDir);
			if (dstIsDir && existsOrSymlink(destination)) {
				backupDir = siblingTempFile(destination, "backup");
				if (!trySameMountRename(destination, backupDir, true)) {
					backupDir = null;
					deleteRecursively(destination);
				}
			}
			if (!trySameMountRename(siblingDir, destination, overwrite)) {
				throw new FileSystemException(
					"EIO",
					"Failed to move directory to " + destination.getAbsolutePath()
				);
			}
			replaced = true;
		} catch (IOException e) {
			throw new FileSystemException(
				"EIO",
				"Failed to move directory to " + destination.getAbsolutePath() + ": " + e.getMessage(),
				e
			);
		} finally {
			if (!replaced) {
				deleteQuietly(siblingDir);
				if (backupDir != null && !existsOrSymlink(destination)) {
					try {
						trySameMountRename(backupDir, destination, true);
					} catch (FileSystemException ignored) {
					}
				}
			}
		}
		deleteQuietly(backupDir);
		deleteRecursively(sourceTemp);
	}

	private static boolean mayShareDevice(@NonNull File a, @NonNull File b) {
		try {
			return Os.stat(a.getPath()).st_dev == Os.stat(b.getPath()).st_dev;
		} catch (ErrnoException ignored) {
			return true;
		}
	}

	private static boolean trySameMountRename(
		@NonNull File source,
		@NonNull File destination,
		boolean overwrite
	) throws FileSystemException {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			return Api26.tryAtomicMove(source, destination, overwrite);
		}
		if (!overwrite && existsOrSymlink(destination)) {
			throw new FileSystemException("EEXIST", "Destination already exists: " + destination.getAbsolutePath());
		}
		return source.renameTo(destination);
	}

	@RequiresApi(Build.VERSION_CODES.O)
	private static final class Api26 {
		static boolean tryAtomicMove(
			@NonNull File source,
			@NonNull File destination,
			boolean overwrite
		) throws FileSystemException {
			try {
				if (overwrite) {
					Files.move(
						source.toPath(),
						destination.toPath(),
						StandardCopyOption.REPLACE_EXISTING,
						StandardCopyOption.ATOMIC_MOVE
					);
				} else {
					Files.move(
						source.toPath(),
						destination.toPath(),
						StandardCopyOption.ATOMIC_MOVE
					);
				}
				return true;
			} catch (FileAlreadyExistsException e) {
				throw new FileSystemException(
					"EEXIST",
					"Destination already exists: " + destination.getAbsolutePath(),
					e
				);
			} catch (IOException ignored) {
				return false;
			}
		}
	}

	static void deleteRecursively(@NonNull File target) throws FileSystemException {
		if (!isSymbolicLink(target) && target.isDirectory()) {
			File[] children = target.listFiles();
			if (children != null) {
				for (File child : children) {
					deleteRecursively(child);
				}
			}
		}
		if (existsOrSymlink(target) && !target.delete()) {
			throw new FileSystemException("EIO", "Failed to delete: " + target.getAbsolutePath());
		}
	}

	static void deleteQuietly(@Nullable File file) {
		if (file == null) {
			return;
		}
		try {
			if (existsOrSymlink(file)) {
				deleteRecursively(file);
			}
		} catch (Exception ignored) {
		}
	}

	static void copyFileStream(@NonNull File source, @NonNull File destination) throws IOException {
		try (InputStream in = new FileInputStream(source);
			 FileOutputStream out = new FileOutputStream(destination)) {
			copyStream(in, out);
			out.getFD().sync();
		}
	}

	static long copyStream(@NonNull InputStream in, @NonNull OutputStream out) throws IOException {
		byte[] buffer = new byte[STREAM_BUFFER_SIZE];
		long total = 0L;
		int read;
		while ((read = in.read(buffer)) != -1) {
			out.write(buffer, 0, read);
			total += read;
		}
		return total;
	}

	static void copyDirectoryRecursive(@NonNull File sourceDir, @NonNull File destDir) throws IOException {
		if (!destDir.exists() && !destDir.mkdirs()) {
			throw new IOException("Failed to create directory: " + destDir.getAbsolutePath());
		}
		File[] children = sourceDir.listFiles();
		if (children == null) {
			throw new IOException("Failed to list directory: " + sourceDir.getAbsolutePath());
		}
		for (File child : children) {
			File childDest = new File(destDir, child.getName());
			if (!isSymbolicLink(child) && child.isDirectory()) {
				copyDirectoryRecursive(child, childDest);
			} else if (child.isFile()) {
				copyFileStream(child, childDest);
			}
		}
	}

	@NonNull
	static WritableMap buildStatMap(@NonNull File file) {
		boolean isDir = file.isDirectory();
		boolean isFile = file.isFile();
		String type = isDir ? "directory" : (isFile ? "file" : "other");

		WritableMap map = Arguments.createMap();
		map.putString("name", file.getName());
		map.putString("path", trimTrailingSlash(file.getAbsolutePath()));
		map.putDouble("size", isDir ? 0.0 : (double) file.length());
		map.putDouble("mtime", (double) file.lastModified());
		map.putString("type", type);
		map.putBoolean("isFile", isFile);
		map.putBoolean("isDirectory", isDir);
		return map;
	}

	@NonNull
	static WritableMap buildContentUriStatMap(@NonNull Context context, @NonNull String rawUri)
		throws FileSystemException {
		Uri uri = Uri.parse(rawUri);
		ContentResolver resolver = context.getContentResolver();
		String name = uri.getLastPathSegment() != null ? uri.getLastPathSegment() : "";
		long size = -1L;

		try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
			if (cursor != null && cursor.moveToFirst()) {
				int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
				if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
					name = cursor.getString(nameIdx);
				}
				int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
				if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
					size = cursor.getLong(sizeIdx);
				}
			}
		} catch (SecurityException e) {
			throw new FileSystemException("EIO", "Permission denied accessing URI: " + rawUri, e);
		} catch (IllegalArgumentException e) {
			throw new FileSystemException("ENOENT", "Invalid content URI: " + rawUri, e);
		}

		if (size < 0L) {
			try (ParcelFileDescriptor pfd = resolver.openFileDescriptor(uri, "r")) {
				if (pfd != null) {
					long statSize = pfd.getStatSize();
					if (statSize >= 0L) {
						size = statSize;
					}
				}
			} catch (FileNotFoundException | IllegalArgumentException e) {
				throw new FileSystemException("ENOENT", "Content URI not found: " + rawUri, e);
			} catch (IOException | SecurityException e) {
				throw new FileSystemException("EIO", "Failed to stat URI: " + rawUri, e);
			}
		}

		WritableMap map = Arguments.createMap();
		map.putString("name", name);
		map.putString("path", rawUri);
		map.putDouble("size", Math.max(0L, size));
		map.putDouble("mtime", 0.0);
		map.putString("type", "file");
		map.putBoolean("isFile", true);
		map.putBoolean("isDirectory", false);
		return map;
	}

	static boolean contentUriExists(@NonNull Context context, @NonNull String rawUri) {
		try (ParcelFileDescriptor pfd = context.getContentResolver().openFileDescriptor(Uri.parse(rawUri), "r")) {
			return pfd != null;
		} catch (Exception ignored) {
			return false;
		}
	}

	@NonNull
	static InputStream openReadableStream(@NonNull Context context, @NonNull String rawPath)
		throws FileSystemException {
		if (isContentUri(rawPath)) {
			try {
				InputStream stream = context.getContentResolver().openInputStream(Uri.parse(rawPath));
				if (stream == null) {
					throw new FileSystemException("ENOENT", "Content URI returned null stream: " + rawPath);
				}
				return stream;
			} catch (FileNotFoundException | IllegalArgumentException e) {
				throw new FileSystemException("ENOENT", "Content URI not found: " + rawPath, e);
			} catch (SecurityException e) {
				throw new FileSystemException("EIO", "Permission denied opening URI: " + rawPath, e);
			}
		}

		File file = new File(normalizeFilePath(rawPath));
		if (!file.exists()) {
			throw new FileSystemException("ENOENT", "File does not exist: " + file.getAbsolutePath());
		}
		if (file.isDirectory()) {
			throw new FileSystemException("EISDIR", "Path is a directory: " + file.getAbsolutePath());
		}
		try {
			return new FileInputStream(file);
		} catch (FileNotFoundException e) {
			throw new FileSystemException("ENOENT", "File does not exist: " + file.getAbsolutePath(), e);
		}
	}

	@NonNull
	static byte[] readAllBytes(@NonNull InputStream in) throws IOException {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		copyStream(in, out);
		return out.toByteArray();
	}

	@NonNull
	static String decodeBytes(@NonNull byte[] bytes, @Nullable String encoding) throws FileSystemException {
		String enc = encoding == null ? "utf8" : encoding.toLowerCase(Locale.US);
		if (enc.isEmpty() || "utf8".equals(enc) || "utf-8".equals(enc)) {
			CharsetDecoder decoder = StandardCharsets.UTF_8.newDecoder()
				.onMalformedInput(CodingErrorAction.REPORT)
				.onUnmappableCharacter(CodingErrorAction.REPORT);
			try {
				CharBuffer decoded = decoder.decode(ByteBuffer.wrap(bytes));
				return decoded.toString();
			} catch (CharacterCodingException e) {
				throw new FileSystemException("EENCODING", "File contains invalid UTF-8 byte sequence", e);
			}
		}
		if ("base64".equals(enc)) {
			return Base64.encodeToString(bytes, Base64.NO_WRAP);
		}
		throw new FileSystemException("EINVAL", "Unsupported encoding: " + encoding);
	}

	@NonNull
	static byte[] encodeString(@NonNull String contents, @Nullable String encoding) throws FileSystemException {
		String enc = encoding == null ? "utf8" : encoding.toLowerCase(Locale.US);
		if (enc.isEmpty() || "utf8".equals(enc) || "utf-8".equals(enc)) {
			return contents.getBytes(StandardCharsets.UTF_8);
		}
		if ("base64".equals(enc)) {
			if (contents.isEmpty()) {
				return new byte[0];
			}
			try {
				return Base64.decode(contents, Base64.DEFAULT);
			} catch (IllegalArgumentException e) {
				throw new FileSystemException("EENCODING", "Invalid Base64 content", e);
			}
		}
		throw new FileSystemException("EINVAL", "Unsupported encoding: " + encoding);
	}

	@NonNull
	static String hashStream(@NonNull InputStream in, @NonNull String algorithm)
		throws FileSystemException, IOException {
		String normalized = algorithm.toLowerCase(Locale.US).replace("-", "");
		String jcaAlgorithm;
		switch (normalized) {
			case "md5":
				jcaAlgorithm = "MD5";
				break;
			case "sha1":
				jcaAlgorithm = "SHA-1";
				break;
			case "sha256":
				jcaAlgorithm = "SHA-256";
				break;
			case "sha512":
				jcaAlgorithm = "SHA-512";
				break;
			default:
				throw new FileSystemException("EINVAL", "Unsupported hash algorithm: " + algorithm);
		}

		MessageDigest digest;
		try {
			digest = MessageDigest.getInstance(jcaAlgorithm);
		} catch (NoSuchAlgorithmException e) {
			throw new FileSystemException("EINVAL", "Hash algorithm unavailable: " + algorithm, e);
		}

		byte[] buffer = new byte[STREAM_BUFFER_SIZE];
		int read;
		while ((read = in.read(buffer)) != -1) {
			digest.update(buffer, 0, read);
		}

		return toHex(digest.digest());
	}

	@NonNull
	private static String toHex(@NonNull byte[] bytes) {
		StringBuilder hex = new StringBuilder(bytes.length * 2);
		for (byte b : bytes) {
			int value = b & 0xff;
			if (value < 0x10) {
				hex.append('0');
			}
			hex.append(Integer.toHexString(value));
		}
		return hex.toString();
	}

	static long resolveContentLength(@NonNull Context context, @NonNull String rawPath) throws FileSystemException {
		if (isContentUri(rawPath)) {
			Uri uri = Uri.parse(rawPath);
			ContentResolver resolver = context.getContentResolver();
			try (Cursor cursor = resolver.query(uri, new String[]{OpenableColumns.SIZE}, null, null, null)) {
				if (cursor != null && cursor.moveToFirst()) {
					int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
					if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
						return cursor.getLong(sizeIdx);
					}
				}
			} catch (SecurityException e) {
				throw new FileSystemException("EIO", "Permission denied querying URI: " + rawPath, e);
			} catch (IllegalArgumentException e) {
				throw new FileSystemException("ENOENT", "Invalid content URI: " + rawPath, e);
			}
			try (ParcelFileDescriptor pfd = resolver.openFileDescriptor(uri, "r")) {
				if (pfd != null) {
					return pfd.getStatSize();
				}
			} catch (FileNotFoundException | IllegalArgumentException e) {
				throw new FileSystemException("ENOENT", "Content URI not found: " + rawPath, e);
			} catch (IOException | SecurityException ignored) {
			}
			return -1L;
		}
		File file = new File(normalizeFilePath(rawPath));
		if (!file.exists()) {
			throw new FileSystemException("ENOENT", "File does not exist: " + file.getAbsolutePath());
		}
		if (file.isDirectory()) {
			throw new FileSystemException("EISDIR", "Path is a directory: " + file.getAbsolutePath());
		}
		return file.length();
	}

	@NonNull
	static String resolveDisplayName(@NonNull Context context, @NonNull String rawPath) {
		if (isContentUri(rawPath)) {
			Uri uri = Uri.parse(rawPath);
			try (Cursor cursor = context.getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
				if (cursor != null && cursor.moveToFirst()) {
					int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
					if (idx >= 0 && !cursor.isNull(idx)) {
						String displayName = cursor.getString(idx);
						if (displayName != null && !displayName.isEmpty()) {
							return displayName;
						}
					}
				}
			} catch (Exception ignored) {
			}
			String segment = uri.getLastPathSegment();
			return segment != null && !segment.isEmpty() ? segment : "upload.bin";
		}
		try {
			return new File(normalizeFilePath(rawPath)).getName();
		} catch (FileSystemException ignored) {
			return "upload.bin";
		}
	}

	// Shared HTTP & ReadableMap helpers for transfer manager.

	static boolean isTimeoutIOException(@NonNull IOException e) {
		if (e instanceof SocketTimeoutException) {
			return true;
		}
		if (e instanceof InterruptedIOException) {
			String msg = e.getMessage();
			return msg != null && msg.toLowerCase(Locale.US).contains("timeout");
		}
		return false;
	}

	@NonNull
	static String readBoundedText(@NonNull InputStream in, int maxBytes) throws IOException {
		ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(maxBytes, 4096));
		byte[] buf = new byte[Math.min(maxBytes, 4096)];
		int remaining = maxBytes;
		int read;
		while (remaining > 0 && (read = in.read(buf, 0, Math.min(buf.length, remaining))) != -1) {
			out.write(buf, 0, read);
			remaining -= read;
		}
		return new String(out.toByteArray(), StandardCharsets.UTF_8);
	}

	@NonNull
	static WritableMap buildHeadersWritableMap(@NonNull Headers headers) {
		WritableMap map = Arguments.createMap();
		for (int i = 0; i < headers.size(); i++) {
			map.putString(headers.name(i).toLowerCase(Locale.US), headers.value(i));
		}
		return map;
	}

	@NonNull
	static String getString(@NonNull ReadableMap map, @NonNull String key, @NonNull String fallback) {
		if (!map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		if (map.getType(key) == ReadableType.String) {
			String value = map.getString(key);
			return value != null ? value : fallback;
		}
		return fallback;
	}

	static boolean getBool(@NonNull ReadableMap map, @NonNull String key, boolean fallback) {
		if (!map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		if (map.getType(key) == ReadableType.Boolean) {
			return map.getBoolean(key);
		}
		return fallback;
	}

	static double getDouble(@NonNull ReadableMap map, @NonNull String key, double fallback) {
		if (!map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		if (map.getType(key) == ReadableType.Number) {
			return map.getDouble(key);
		}
		return fallback;
	}

	@Nullable
	static String readScalarAsString(@NonNull ReadableMap map, @NonNull String key) {
		if (!map.hasKey(key) || map.isNull(key)) {
			return null;
		}
		switch (map.getType(key)) {
			case String:
				return map.getString(key);
			case Number:
				return String.valueOf(map.getDouble(key));
			case Boolean:
				return String.valueOf(map.getBoolean(key));
			default:
				return null;
		}
	}
}
