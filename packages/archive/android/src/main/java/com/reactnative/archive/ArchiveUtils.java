package com.reactnative.archive;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;

import java.io.File;
import java.io.FileDescriptor;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.zip.GZIPInputStream;

final class ArchiveUtils {

	static final int STREAM_BUFFER_SIZE = 64 * 1024;
	static final long DEFAULT_MAX_ENTRIES = 100_000L;
	static final long DEFAULT_MAX_TOTAL_BYTES = 1024L * 1024L * 1024L;

	private ArchiveUtils() {
	}

	static final class SourceItem {
		final File file;
		final String archivePath;
		final boolean isDirectory;
		final long fileSize;
		final long mtimeMs;

		SourceItem(@NonNull File file, @NonNull String archivePath, boolean isDirectory, long fileSize, long mtimeMs) {
			this.file = file;
			this.archivePath = archivePath;
			this.isDirectory = isDirectory;
			this.fileSize = fileSize;
			this.mtimeMs = mtimeMs;
		}
	}

	static final class CollectedSources {
		final List<SourceItem> items;
		final long totalBytes;

		CollectedSources(@NonNull List<SourceItem> items, long totalBytes) {
			this.items = items;
			this.totalBytes = totalBytes;
		}
	}

	static final class ResolvedExtractionTarget {
		final File file;
		final String normalizedEntryPath;
		final boolean skipEmptyRoot;

		ResolvedExtractionTarget(@NonNull File file, @NonNull String normalizedEntryPath, boolean skipEmptyRoot) {
			this.file = file;
			this.normalizedEntryPath = normalizedEntryPath;
			this.skipEmptyRoot = skipEmptyRoot;
		}
	}

	static final class CountingInputStream extends FilterInputStream {
		private long bytesRead = 0L;

		CountingInputStream(@NonNull InputStream in) {
			super(in);
		}

		@Override
		public int read() throws IOException {
			int b = super.read();
			if (b != -1) {
				bytesRead += 1L;
			}
			return b;
		}

		@Override
		public int read(byte[] b, int off, int len) throws IOException {
			int n = super.read(b, off, len);
			if (n > 0) {
				bytesRead += n;
			}
			return n;
		}

		@Override
		public long skip(long n) throws IOException {
			long skipped = super.skip(n);
			if (skipped > 0) {
				bytesRead += skipped;
			}
			return skipped;
		}

		long getBytesRead() {
			return bytesRead;
		}
	}

	private static final class OwnedFdOutputStream extends FileOutputStream {
		private final FileDescriptor ownedFd;
		private boolean closed = false;

		OwnedFdOutputStream(@NonNull FileDescriptor fd) {
			super(fd);
			this.ownedFd = fd;
		}

		@Override
		public void close() throws IOException {
			if (closed) {
				return;
			}
			closed = true;
			IOException primary = null;
			try {
				super.close();
			} catch (IOException e) {
				primary = e;
			}
			try {
				if (ownedFd.valid()) {
					Os.close(ownedFd);
				}
			} catch (ErrnoException e) {
				if (primary == null) {
					primary = new IOException(e.getMessage(), e);
				}
			}
			if (primary != null) {
				throw primary;
			}
		}
	}

	@Nullable
	private static String extractUriScheme(@NonNull String path) {
		int len = path.length();
		if (len < 2) {
			return null;
		}
		char first = path.charAt(0);
		boolean firstIsAlpha = (first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z');
		if (!firstIsAlpha) {
			return null;
		}
		for (int i = 1; i < len; i++) {
			char ch = path.charAt(i);
			if (ch == ':') {
				return path.substring(0, i).toLowerCase(Locale.US);
			}
			boolean valid = (ch >= 'A' && ch <= 'Z')
				|| (ch >= 'a' && ch <= 'z')
				|| (ch >= '0' && ch <= '9')
				|| ch == '+' || ch == '.' || ch == '-';
			if (!valid) {
				return null;
			}
		}
		return null;
	}

	static boolean isContentUri(@Nullable String rawPath) {
		if (rawPath == null) {
			return false;
		}
		String trimmed = rawPath.trim();
		return "content".equals(extractUriScheme(trimmed));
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
	static String normalizeFilePath(@Nullable String rawPath) throws ArchiveException {
		if (rawPath == null || rawPath.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Path must be a non-empty string");
		}
		String trimmed = rawPath.trim();
		String scheme = extractUriScheme(trimmed);
		String resolved = rawPath;
		if (scheme != null) {
			if (!"file".equals(scheme)) {
				throw new ArchiveException("EINVAL", "Unsupported URI scheme \"" + scheme + ":\": " + trimmed);
			}
			Uri uri = Uri.parse(trimmed);
			String uriPath = uri.getPath();
			if (uriPath != null && !uriPath.isEmpty()) {
				resolved = uriPath;
			} else if (trimmed.length() > 7 && trimmed.substring(0, 7).equalsIgnoreCase("file://")) {
				resolved = trimmed.substring(7);
			} else {
				throw new ArchiveException("EINVAL", "Invalid file URI: " + trimmed);
			}
		}
		if (resolved.isEmpty()) {
			throw new ArchiveException("EINVAL", "Resolved path is empty");
		}
		return trimTrailingSlash(resolved);
	}

	@NonNull
	static InputStream openReadableStream(@NonNull Context context, @Nullable String rawPath) throws ArchiveException {
		if (rawPath == null || rawPath.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
		}
		String trimmed = rawPath.trim();
		if (isContentUri(trimmed)) {
			try {
				ContentResolver resolver = context.getContentResolver();
				InputStream stream = resolver.openInputStream(Uri.parse(trimmed));
				if (stream == null) {
					throw new ArchiveException("ENOENT", "Unable to open content URI: " + trimmed);
				}
				return stream;
			} catch (FileNotFoundException e) {
				throw new ArchiveException("ENOENT", "Content URI not found: " + trimmed, e);
			} catch (SecurityException e) {
				throw new ArchiveException("EIO", "Permission denied for content URI: " + trimmed, e);
			}
		}
		File file = new File(normalizeFilePath(rawPath));
		if (!file.exists()) {
			throw new ArchiveException("ENOENT", "Source file does not exist: " + file.getAbsolutePath());
		}
		if (file.isDirectory()) {
			throw new ArchiveException("EISDIR", "Source path is a directory: " + file.getAbsolutePath());
		}
		try {
			return new FileInputStream(file);
		} catch (FileNotFoundException e) {
			throw new ArchiveException("ENOENT", "Source file not found: " + file.getAbsolutePath(), e);
		}
	}

	static long querySourceSize(@NonNull Context context, @NonNull String rawPath) throws ArchiveException {
		if (rawPath.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
		}
		String trimmed = rawPath.trim();
		if (isContentUri(trimmed)) {
			try (Cursor cursor = context.getContentResolver().query(
				Uri.parse(trimmed),
				new String[]{OpenableColumns.SIZE},
				null,
				null,
				null
			)) {
				if (cursor != null && cursor.moveToFirst()) {
					int idx = cursor.getColumnIndex(OpenableColumns.SIZE);
					if (idx >= 0 && !cursor.isNull(idx)) {
						return cursor.getLong(idx);
					}
				}
			} catch (Exception ignored) {
				// Fall through to indeterminate size.
			}
			return -1L;
		}
		File file = new File(normalizeFilePath(rawPath));
		if (!file.exists()) {
			throw new ArchiveException("ENOENT", "Source file does not exist: " + file.getAbsolutePath());
		}
		if (file.isDirectory()) {
			throw new ArchiveException("EISDIR", "Source path is a directory: " + file.getAbsolutePath());
		}
		return file.length();
	}

	@NonNull
	static String canonicalPathForComparison(@NonNull File file) {
		try {
			return trimTrailingSlash(file.getCanonicalPath());
		} catch (IOException ignored) {
			File parent = file.getParentFile();
			if (parent != null) {
				try {
					return trimTrailingSlash(new File(parent.getCanonicalFile(), file.getName()).getPath());
				} catch (IOException ignoredAgain) {
					// Fall through.
				}
			}
			return trimTrailingSlash(file.getAbsolutePath());
		}
	}

	static boolean pathsReferToSameFile(@NonNull File fileA, @NonNull File fileB) {
		try {
			StructStat stA = Os.stat(fileA.getAbsolutePath());
			StructStat stB = Os.stat(fileB.getAbsolutePath());
			if (stA.st_dev == stB.st_dev && stA.st_ino == stB.st_ino) {
				return true;
			}
		} catch (ErrnoException ignored) {
			// Fall back to canonical path comparison if one does not exist yet.
		}
		return canonicalPathForComparison(fileA).equals(canonicalPathForComparison(fileB));
	}

	@NonNull
	static FileOutputStream openOutputFileForWrite(@NonNull File writeFile, boolean overwrite) throws ArchiveException {
		int flags = OsConstants.O_WRONLY | OsConstants.O_CREAT | (overwrite ? OsConstants.O_TRUNC : OsConstants.O_EXCL);
		try {
			FileDescriptor fd = Os.open(writeFile.getAbsolutePath(), flags, 0644);
			return new OwnedFdOutputStream(fd);
		} catch (ErrnoException e) {
			String code = "EIO";
			if (e.errno == OsConstants.EEXIST) {
				code = "EEXIST";
			} else if (e.errno == OsConstants.EISDIR) {
				code = "EISDIR";
			} else if (e.errno == OsConstants.ENOTDIR) {
				code = "ENOTDIR";
			} else if (e.errno == OsConstants.ENOENT) {
				code = "ENOENT";
			}
			throw new ArchiveException(code, "Failed to open output file: " + writeFile.getAbsolutePath(), e);
		}
	}

	static boolean isSymbolicLink(@NonNull File file) {
		try {
			StructStat st = Os.lstat(file.getAbsolutePath());
			return OsConstants.S_ISLNK(st.st_mode);
		} catch (ErrnoException e) {
			return false;
		}
	}

	static void validateDestinationForWrite(@NonNull File destination, boolean overwrite, boolean createParents)
		throws ArchiveException {
		File parent = destination.getParentFile();
		if (parent != null) {
			if (parent.exists()) {
				if (!parent.isDirectory()) {
					throw new ArchiveException("ENOTDIR", "Parent path is not a directory: " + parent.getAbsolutePath());
				}
			} else if (createParents) {
				if (!parent.mkdirs() && !parent.isDirectory()) {
					throw new ArchiveException("EIO", "Failed to create parent directory: " + parent.getAbsolutePath());
				}
			} else {
				throw new ArchiveException("ENOENT", "Parent directory does not exist: " + parent.getAbsolutePath());
			}
		}

		if (destination.exists() || isSymbolicLink(destination)) {
			if (destination.isDirectory()) {
				throw new ArchiveException("EISDIR", "Destination is a directory: " + destination.getAbsolutePath());
			}
			if (!overwrite) {
				throw new ArchiveException("EEXIST", "Destination already exists: " + destination.getAbsolutePath());
			}
		}
	}

	@NonNull
	static File ensureDestinationDirectory(@NonNull File destDir) throws ArchiveException {
		if (destDir.exists()) {
			if (!destDir.isDirectory()) {
				throw new ArchiveException("ENOTDIR", "Destination path is not a directory: " + destDir.getAbsolutePath());
			}
		} else {
			if (!destDir.mkdirs() && !destDir.isDirectory()) {
				throw new ArchiveException("EIO", "Failed to create destination directory: " + destDir.getAbsolutePath());
			}
		}
		try {
			return destDir.getCanonicalFile();
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed to canonicalize destination directory: " + destDir.getAbsolutePath(), e);
		}
	}

	@NonNull
	static File siblingTempFile(@NonNull File destination) {
		File parent = destination.getParentFile();
		String name = "." + destination.getName() + ".sdcx-tmp-" + UUID.randomUUID().toString();
		return parent != null ? new File(parent, name) : new File(name);
	}

	static void atomicReplace(@NonNull File tempFile, @NonNull File destination, boolean overwrite)
		throws ArchiveException {
		if (destination.exists() || isSymbolicLink(destination)) {
			if (destination.isDirectory()) {
				throw new ArchiveException("EISDIR", "Destination is a directory: " + destination.getAbsolutePath());
			}
			if (!overwrite) {
				throw new ArchiveException("EEXIST", "Destination already exists: " + destination.getAbsolutePath());
			}
		}

		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
			if (!overwrite) {
				try {
					Files.move(tempFile.toPath(), destination.toPath());
					return;
				} catch (FileAlreadyExistsException e) {
					throw new ArchiveException("EEXIST", "Destination already exists: " + destination.getAbsolutePath(), e);
				} catch (IOException e) {
					throw new ArchiveException("EIO", "Failed to move temporary file to destination: " + destination.getAbsolutePath(), e);
				}
			}
			try {
				Files.move(
					tempFile.toPath(),
					destination.toPath(),
					StandardCopyOption.REPLACE_EXISTING,
					StandardCopyOption.ATOMIC_MOVE
				);
				return;
			} catch (IOException ignored) {
				try {
					Files.move(
						tempFile.toPath(),
						destination.toPath(),
						StandardCopyOption.REPLACE_EXISTING
					);
					return;
				} catch (IOException e) {
					throw new ArchiveException("EIO", "Failed to replace destination file: " + destination.getAbsolutePath(), e);
				}
			}
		}

		if (overwrite && (destination.exists() || isSymbolicLink(destination)) && !destination.delete()) {
			throw new ArchiveException("EIO", "Failed to remove existing destination file: " + destination.getAbsolutePath());
		}
		if (!overwrite && (destination.exists() || isSymbolicLink(destination))) {
			throw new ArchiveException("EEXIST", "Destination already exists: " + destination.getAbsolutePath());
		}
		if (!tempFile.renameTo(destination)) {
			throw new ArchiveException("EIO", "Failed to move temporary file to destination: " + destination.getAbsolutePath());
		}
	}

	static void deleteQuietly(@Nullable File file) {
		if (file != null && file.exists()) {
			//noinspection ResultOfMethodCallIgnored
			file.delete();
		}
	}

	private static boolean hasWindowsDrivePrefix(@NonNull String segment) {
		if (segment.length() < 2) {
			return false;
		}
		char first = segment.charAt(0);
		boolean asciiLetter = (first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z');
		return asciiLetter && segment.charAt(1) == ':';
	}

	@NonNull
	static ResolvedExtractionTarget validateAndResolveExtractionPath(
		@Nullable String rawEntryPath,
		@NonNull File canonicalDestDir,
		boolean isDirectory
	) throws ArchiveException {
		if (rawEntryPath == null || rawEntryPath.isEmpty()) {
			throw new ArchiveException("EPATH_TRAVERSAL", "Archive entry path is empty");
		}
		if (rawEntryPath.indexOf('\0') >= 0) {
			throw new ArchiveException("EPATH_TRAVERSAL", "Archive entry path contains NUL byte");
		}

		String posix = rawEntryPath.replace('\\', '/');
		if (posix.startsWith("/") || hasWindowsDrivePrefix(posix)) {
			throw new ArchiveException("EPATH_TRAVERSAL", "Absolute archive entry path is forbidden: " + rawEntryPath);
		}

		String[] parts = posix.split("/", -1);
		List<String> cleanParts = new ArrayList<>(parts.length);
		for (String part : parts) {
			if (part.isEmpty() || ".".equals(part)) {
				continue;
			}
			if ("..".equals(part) || hasWindowsDrivePrefix(part)) {
				throw new ArchiveException("EPATH_TRAVERSAL", "Path traversal detected in archive entry: " + rawEntryPath);
			}
			cleanParts.add(part);
		}

		if (cleanParts.isEmpty()) {
			if (isDirectory) {
				return new ResolvedExtractionTarget(canonicalDestDir, "", true);
			}
			throw new ArchiveException("EPATH_TRAVERSAL", "Invalid file archive entry path: " + rawEntryPath);
		}

		StringBuilder relBuilder = new StringBuilder();
		for (int i = 0; i < cleanParts.size(); i++) {
			if (i > 0) {
				relBuilder.append('/');
			}
			relBuilder.append(cleanParts.get(i));
		}
		String normalizedRelative = relBuilder.toString();
		File resolved = new File(canonicalDestDir, normalizedRelative);

		String canonicalRoot = canonicalDestDir.getPath();
		String rootPrefix = canonicalRoot.equals("/") ? "/" : canonicalRoot + File.separator;
		try {
			String resolvedCanonical = resolved.getCanonicalPath();
			if (!resolvedCanonical.startsWith(rootPrefix)) {
				throw new ArchiveException("EPATH_TRAVERSAL", "Resolved path escapes destination directory: " + rawEntryPath);
			}
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed canonicalizing extraction path: " + rawEntryPath, e);
		}

		return new ResolvedExtractionTarget(resolved, normalizedRelative, false);
	}

	static void createExtractionDirectory(@NonNull File resolvedDir, @NonNull File canonicalDestDir)
		throws ArchiveException {
		ensureNoSymlinkEscapeInHierarchy(resolvedDir, canonicalDestDir);
	}

	private static void ensureNoSymlinkEscapeInHierarchy(@NonNull File targetDir, @NonNull File canonicalDestDir)
		throws ArchiveException {
		String rootPath = canonicalDestDir.getPath();
		if (targetDir.getPath().equals(rootPath)) {
			return;
		}
		String rootPrefix = rootPath.equals("/") ? "/" : rootPath + File.separator;
		String targetPath = targetDir.getPath();
		if (!targetPath.startsWith(rootPrefix)) {
			throw new ArchiveException("EPATH_TRAVERSAL", "Directory escapes destination: " + targetPath);
		}

		String relative = targetPath.substring(rootPrefix.length());
		String[] parts = relative.split("/");
		File current = canonicalDestDir;
		for (String part : parts) {
			if (part.isEmpty()) {
				continue;
			}
			current = new File(current, part);
			if (isSymbolicLink(current)) {
				throw new ArchiveException("EPATH_TRAVERSAL", "Symlink component blocked during extraction: " + current.getAbsolutePath());
			}
			if (current.exists()) {
				if (!current.isDirectory()) {
					throw new ArchiveException("ENOTDIR", "Expected directory component but found file: " + current.getAbsolutePath());
				}
			} else if (!current.mkdir() && !current.isDirectory()) {
				throw new ArchiveException("EIO", "Failed to create directory: " + current.getAbsolutePath());
			}
		}

		try {
			String realPath = targetDir.getCanonicalPath();
			if (!realPath.equals(rootPath) && !realPath.startsWith(rootPrefix)) {
				throw new ArchiveException("EPATH_TRAVERSAL", "Canonical directory escapes destination: " + targetPath);
			}
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed to verify canonical extraction directory: " + targetPath, e);
		}
	}

	@NonNull
	static FileOutputStream openSafeExtractionOutputStream(
		@NonNull File resolvedFile,
		@NonNull File canonicalDestDir,
		boolean overwrite
	) throws ArchiveException {
		File parent = resolvedFile.getParentFile();
		if (parent != null) {
			ensureNoSymlinkEscapeInHierarchy(parent, canonicalDestDir);
		}
		if (isSymbolicLink(resolvedFile)) {
			throw new ArchiveException("EPATH_TRAVERSAL", "Refusing to write through symlink: " + resolvedFile.getAbsolutePath());
		}
		if (resolvedFile.exists()) {
			if (resolvedFile.isDirectory()) {
				throw new ArchiveException("EISDIR", "Cannot overwrite directory with file: " + resolvedFile.getAbsolutePath());
			}
			if (!overwrite) {
				throw new ArchiveException("EEXIST", "Destination file already exists: " + resolvedFile.getAbsolutePath());
			}
		}
		int flags = OsConstants.O_WRONLY
			| OsConstants.O_CREAT
			| OsConstants.O_NOFOLLOW
			| (overwrite ? OsConstants.O_TRUNC : OsConstants.O_EXCL);
		try {
			FileDescriptor fd = Os.open(resolvedFile.getAbsolutePath(), flags, 0644);
			return new OwnedFdOutputStream(fd);
		} catch (ErrnoException e) {
			String code = "EIO";
			if (e.errno == OsConstants.EEXIST) {
				code = "EEXIST";
			} else if (e.errno == OsConstants.ELOOP) {
				code = "EPATH_TRAVERSAL";
			} else if (e.errno == OsConstants.EISDIR) {
				code = "EISDIR";
			} else if (e.errno == OsConstants.ENOTDIR) {
				code = "ENOTDIR";
			}
			throw new ArchiveException(code, "Failed to open output file: " + resolvedFile.getAbsolutePath(), e);
		}
	}

	static void setFileMtimeQuietly(@NonNull File file, long mtimeMs) {
		if (mtimeMs > 0) {
			//noinspection ResultOfMethodCallIgnored
			file.setLastModified(mtimeMs);
		}
	}

	@NonNull
	static CollectedSources collectSources(
		@Nullable ReadableArray rawSources,
		boolean includeRootDir,
		@Nullable File destinationFile,
		@Nullable ArchiveTaskContext ctx
	) throws ArchiveException {
		if (rawSources == null || rawSources.size() == 0) {
			throw new ArchiveException("EINVAL", "At least one source path is required");
		}

		String excludedCanonical = destinationFile != null ? canonicalPathForComparison(destinationFile) : null;

		boolean multiSource = rawSources.size() > 1;
		List<SourceItem> items = new ArrayList<>();
		Set<String> seenPaths = new HashSet<>();
		long[] totalBytes = new long[]{0L};

		for (int i = 0; i < rawSources.size(); i++) {
			if (ctx != null) {
				ctx.checkCancelled();
			}
			if (rawSources.getType(i) != ReadableType.String) {
				throw new ArchiveException("EINVAL", "All source paths must be strings");
			}
			String normalized = normalizeFilePath(rawSources.getString(i));
			File src = new File(normalized);
			if (!src.exists()) {
				throw new ArchiveException("ENOENT", "Source path does not exist: " + src.getAbsolutePath());
			}

			String baseName = src.getName();
			if (src.isDirectory()) {
				boolean wrapWithDir = multiSource || includeRootDir;
				if (wrapWithDir && (baseName.isEmpty() || "/".equals(baseName))) {
					throw new ArchiveException("EINVAL", "Invalid root directory source: " + src.getAbsolutePath());
				}
				String prefix = wrapWithDir ? baseName : "";
				if (wrapWithDir) {
					if (!seenPaths.add(prefix)) {
						throw new ArchiveException("EINVAL", "Duplicate archive entry path: " + prefix);
					}
					items.add(new SourceItem(src, prefix, true, 0L, src.lastModified()));
				}
				walkDirectory(src, prefix, excludedCanonical, ctx, items, seenPaths, totalBytes);
			} else if (src.isFile()) {
				if (destinationFile != null && pathsReferToSameFile(src, destinationFile)) {
					throw new ArchiveException("EINVAL", "Source and destination cannot be the same file: " + src.getAbsolutePath());
				}
				if (baseName.isEmpty() || "/".equals(baseName)) {
					throw new ArchiveException("EINVAL", "Invalid source filename: " + src.getAbsolutePath());
				}
				if (!seenPaths.add(baseName)) {
					throw new ArchiveException("EINVAL", "Duplicate archive entry path: " + baseName);
				}
				long size = src.length();
				items.add(new SourceItem(src, baseName, false, size, src.lastModified()));
				totalBytes[0] += size;
			} else {
				throw new ArchiveException("EINVAL", "Unsupported source file type: " + src.getAbsolutePath());
			}
		}

		return new CollectedSources(items, totalBytes[0]);
	}

	private static void walkDirectory(
		@NonNull File dir,
		@NonNull String archivePrefix,
		@Nullable String excludedCanonical,
		@Nullable ArchiveTaskContext ctx,
		@NonNull List<SourceItem> items,
		@NonNull Set<String> seenPaths,
		@NonNull long[] totalBytes
	) throws ArchiveException {
		if (ctx != null) {
			ctx.checkCancelled();
		}
		File[] children = dir.listFiles();
		if (children == null) {
			throw new ArchiveException("EIO", "Failed to list directory: " + dir.getAbsolutePath());
		}
		Arrays.sort(children, (a, b) -> a.getName().compareTo(b.getName()));

		for (File child : children) {
			if (ctx != null) {
				ctx.checkCancelled();
			}
			if (isSymbolicLink(child)) {
				continue;
			}
			String name = child.getName();
			if (name.startsWith(".") && name.contains(".sdcx-tmp-")) {
				continue;
			}
			if (excludedCanonical != null && excludedCanonical.equals(canonicalPathForComparison(child))) {
				continue;
			}

			String archivePath = archivePrefix.isEmpty() ? name : (archivePrefix + "/" + name);
			if (child.isDirectory()) {
				if (!seenPaths.add(archivePath)) {
					throw new ArchiveException("EINVAL", "Duplicate archive entry path: " + archivePath);
				}
				items.add(new SourceItem(child, archivePath, true, 0L, child.lastModified()));
				walkDirectory(child, archivePath, excludedCanonical, ctx, items, seenPaths, totalBytes);
			} else if (child.isFile()) {
				if (!seenPaths.add(archivePath)) {
					throw new ArchiveException("EINVAL", "Duplicate archive entry path: " + archivePath);
				}
				long size = child.length();
				items.add(new SourceItem(child, archivePath, false, size, child.lastModified()));
				totalBytes[0] += size;
			}
		}
	}

	static boolean looksLikeTarHeader(@NonNull byte[] block, int length) {
		if (length < 512) {
			return false;
		}
		boolean allZero = true;
		for (int i = 0; i < 512; i++) {
			if (block[i] != 0) {
				allZero = false;
				break;
			}
		}
		if (allZero || block[0] == 0) {
			return false;
		}

		Long storedChecksum = parseOctalStrict(block, 148, 8);
		if (storedChecksum == null) {
			return false;
		}

		long unsignedSum = 0;
		long signedSum = 0;
		for (int i = 0; i < 512; i++) {
			if (i >= 148 && i < 156) {
				unsignedSum += ' ';
				signedSum += ' ';
			} else {
				unsignedSum += (block[i] & 0xFF);
				signedSum += block[i];
			}
		}

		if (storedChecksum != unsignedSum && storedChecksum != signedSum) {
			return false;
		}

		// POSIX ustar / GNU tar magic at offset 257.
		if (block[257] == 'u' && block[258] == 's' && block[259] == 't' && block[260] == 'a' && block[261] == 'r') {
			return true;
		}

		// Legacy v7 tar check: size field must be valid octal or GNU base-256.
		return (block[124] & 0x80) != 0 || parseOctalStrict(block, 124, 12) != null;
	}

	@Nullable
	private static Long parseOctalStrict(@NonNull byte[] buf, int offset, int len) {
		int i = offset;
		int end = offset + len;
		while (i < end && (buf[i] == ' ' || buf[i] == 0)) {
			i++;
		}
		if (i == end) {
			return null;
		}
		long val = 0;
		boolean hasDigit = false;
		while (i < end && buf[i] != 0 && buf[i] != ' ') {
			if (buf[i] < '0' || buf[i] > '7') {
				return null;
			}
			hasDigit = true;
			val = (val << 3) | (buf[i] - '0');
			i++;
		}
		return hasDigit ? val : null;
	}

	@NonNull
	static String detectFormat(@NonNull Context context, @Nullable String rawPath) throws ArchiveException {
		byte[] probe = new byte[4096];
		int bytesRead = 0;
		try (InputStream in = openReadableStream(context, rawPath)) {
			while (bytesRead < probe.length) {
				int n = in.read(probe, bytesRead, probe.length - bytesRead);
				if (n <= 0) {
					break;
				}
				bytesRead += n;
			}
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed reading file header: " + e.getMessage(), e);
		}

		if (bytesRead >= 4 && probe[0] == 0x50 && probe[1] == 0x4B) {
			if ((probe[2] == 0x03 && probe[3] == 0x04) ||
				(probe[2] == 0x05 && probe[3] == 0x06) ||
				(probe[2] == 0x07 && probe[3] == 0x08)) {
				return "zip";
			}
		}

		if (bytesRead >= 2 && (probe[0] & 0xFF) == 0x1F && (probe[1] & 0xFF) == 0x8B) {
			try (InputStream rawIn = openReadableStream(context, rawPath);
				 GZIPInputStream gz = new GZIPInputStream(rawIn)) {
				byte[] inner = new byte[512];
				int total = 0;
				while (total < inner.length) {
					int n = gz.read(inner, total, inner.length - total);
					if (n <= 0) {
						break;
					}
					total += n;
				}
				if (total >= 512 && looksLikeTarHeader(inner, total)) {
					return "tar.gz";
				}
			} catch (IOException ignored) {
				// Not a complete tar header or plain gzip; treat as gzip.
			}
			return "gzip";
		}

		if (bytesRead >= 512 && looksLikeTarHeader(probe, bytesRead)) {
			return "tar";
		}

		return "unknown";
	}

	@NonNull
	static String decodeUtf8OrLatin1(@NonNull byte[] bytes, int offset, int length) {
		if (length <= 0) {
			return "";
		}
		try {
			return StandardCharsets.UTF_8.newDecoder()
				.onMalformedInput(CodingErrorAction.REPORT)
				.onUnmappableCharacter(CodingErrorAction.REPORT)
				.decode(ByteBuffer.wrap(bytes, offset, length))
				.toString();
		} catch (CharacterCodingException e) {
			return new String(bytes, offset, length, StandardCharsets.ISO_8859_1);
		}
	}

	@NonNull
	static byte[] truncateUtf8Safe(@NonNull byte[] utf8, int maxBytes) {
		if (utf8.length <= maxBytes) {
			return utf8;
		}
		int cut = maxBytes;
		while (cut > 0 && (utf8[cut] & 0xC0) == 0x80) {
			cut--;
		}
		return Arrays.copyOf(utf8, cut);
	}

	@NonNull
	static String normalizeEntryPathForList(@NonNull String raw) {
		String p = raw.replace('\\', '/');
		while (p.startsWith("./")) {
			p = p.substring(2);
		}
		while (p.length() > 1 && p.endsWith("/")) {
			p = p.substring(0, p.length() - 1);
		}
		if (".".equals(p)) {
			return "";
		}
		return p;
	}

	static boolean optBool(@Nullable ReadableMap map, @NonNull String key, boolean fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		return map.getBoolean(key);
	}

	static int optInt(@Nullable ReadableMap map, @NonNull String key, int fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		return (int) Math.round(map.getDouble(key));
	}

	static long optLong(@Nullable ReadableMap map, @NonNull String key, long fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		return (long) map.getDouble(key);
	}

	@NonNull
	static String optString(@Nullable ReadableMap map, @NonNull String key, @NonNull String fallback) {
		if (map == null || !map.hasKey(key) || map.isNull(key)) {
			return fallback;
		}
		String v = map.getString(key);
		return (v != null && !v.isEmpty()) ? v : fallback;
	}
}
