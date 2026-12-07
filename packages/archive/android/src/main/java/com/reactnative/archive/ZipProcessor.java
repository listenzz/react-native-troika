package com.reactnative.archive;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.BufferedOutputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

final class ZipProcessor {

	private static final int ZIP_LOCAL_HEADER_SIG = 0x04034B50;
	private static final int ZIP_CENTRAL_HEADER_SIG = 0x02014B50;
	private static final int ZIP_EOCD_SIG = 0x06054B50;
	private static final int ZIP64_EOCD_SIG = 0x06064B50;
	private static final int ZIP64_LOCATOR_SIG = 0x07064B50;

	private static final int METHOD_STORE = 0;
	private static final int METHOD_DEFLATE = 8;
	private static final int FLAG_ENCRYPTED = 0x0001;

	private static final int EXTRA_ZIP64 = 0x0001;
	private static final int EXTRA_EXT_TIMESTAMP = 0x5455;
	private static final int EXTRA_UNICODE_PATH = 0x7075;

	private static final long ZIP32_MAX = 0xFFFFFFFFL;
	private static final int ZIP16_MAX = 0xFFFF;
	private static final byte[] INFLATER_DUMMY_BYTE = new byte[]{0};

	private ZipProcessor() {
	}

	private static final class ZipCDEntry {
		String name;
		int method;
		long crc32;
		long compressedSize;
		long uncompressedSize;
		long localHeaderOffset;
		long mtimeMs;
		boolean isDirectory;
		boolean isSymlink;
		boolean isEncrypted;
	}

	/**
	 * Unified seekable ZIP source backed by FileChannel for both regular files and Android
	 * content:// URIs (directly via ParcelFileDescriptor when seekable, or staged to a
	 * temporary file in cacheDir when backed by a non-seekable pipe).
	 */
	private static final class ZipSeekableSource implements Closeable {
		private final FileChannel channel;
		private final long size;
		@Nullable
		private final Closeable owner;
		@Nullable
		private final Closeable secondaryOwner;
		@Nullable
		private final File tempFile;

		private ZipSeekableSource(
			@NonNull FileChannel channel,
			long size,
			@Nullable Closeable owner,
			@Nullable Closeable secondaryOwner,
			@Nullable File tempFile
		) {
			this.channel = channel;
			this.size = size;
			this.owner = owner;
			this.secondaryOwner = secondaryOwner;
			this.tempFile = tempFile;
		}

		@NonNull
		static ZipSeekableSource open(
			@NonNull Context context,
			@Nullable String rawSource,
			@NonNull ArchiveTaskContext ctx
		) throws ArchiveException {
			if (rawSource == null || rawSource.trim().isEmpty()) {
				throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
			}
			String trimmed = rawSource.trim();
			if (ArchiveUtils.isContentUri(trimmed)) {
				return openContentUri(context, trimmed, ctx);
			}

			File file = new File(ArchiveUtils.normalizeFilePath(rawSource));
			if (!file.exists()) {
				throw new ArchiveException("ENOENT", "ZIP archive not found: " + file.getAbsolutePath());
			}
			if (file.isDirectory()) {
				throw new ArchiveException("EISDIR", "Source path is a directory: " + file.getAbsolutePath());
			}
			try {
				RandomAccessFile raf = new RandomAccessFile(file, "r");
				return new ZipSeekableSource(raf.getChannel(), raf.length(), raf, null, null);
			} catch (FileNotFoundException e) {
				throw new ArchiveException("ENOENT", "ZIP archive not found: " + file.getAbsolutePath(), e);
			} catch (IOException e) {
				throw new ArchiveException("EIO", "Failed opening ZIP archive: " + e.getMessage(), e);
			}
		}

		@NonNull
		private static ZipSeekableSource openContentUri(
			@NonNull Context context,
			@NonNull String uriStr,
			@NonNull ArchiveTaskContext ctx
		) throws ArchiveException {
			Uri uri = Uri.parse(uriStr);
			ParcelFileDescriptor pfd = null;
			try {
				pfd = context.getContentResolver().openFileDescriptor(uri, "r");
			} catch (FileNotFoundException e) {
				throw new ArchiveException("ENOENT", "Content URI not found: " + uriStr, e);
			} catch (SecurityException e) {
				throw new ArchiveException("EIO", "Permission denied for content URI: " + uriStr, e);
			}

			if (pfd != null) {
				FileInputStream fis = new FileInputStream(pfd.getFileDescriptor());
				FileChannel ch = fis.getChannel();
				try {
					long sz = ch.size();
					ch.position(0L);
					if (sz >= 0) {
						return new ZipSeekableSource(ch, sz, fis, pfd, null);
					}
				} catch (IOException ignored) {
					// Non-seekable pipe; fall back to staging into cacheDir.
				}
				closeQuietly(fis);
				closeQuietly(pfd);
			}

			// Fallback for non-seekable content:// streams (e.g. virtual documents / pipes).
			File cacheDir = context.getCacheDir();
			File staged = new File(cacheDir, ".sdcx-tmp-zip-" + UUID.randomUUID().toString());
			boolean stagedOk = false;
			try (InputStream in = ArchiveUtils.openReadableStream(context, uriStr);
				 FileOutputStream fos = new FileOutputStream(staged, false)) {
				byte[] buf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
				int n;
				while ((n = in.read(buf)) != -1) {
					ctx.checkCancelled();
					if (n > 0) {
						fos.write(buf, 0, n);
					}
				}
				fos.flush();
				stagedOk = true;
			} catch (ArchiveException e) {
				throw e;
			} catch (IOException e) {
				throw new ArchiveException("EIO", "Failed staging ZIP content URI: " + e.getMessage(), e);
			} finally {
				if (!stagedOk) {
					ArchiveUtils.deleteQuietly(staged);
				}
			}

			try {
				RandomAccessFile raf = new RandomAccessFile(staged, "r");
				return new ZipSeekableSource(raf.getChannel(), raf.length(), raf, null, staged);
			} catch (IOException e) {
				ArchiveUtils.deleteQuietly(staged);
				throw new ArchiveException("EIO", "Failed opening staged ZIP archive: " + e.getMessage(), e);
			}
		}

		long length() {
			return size;
		}

		void seek(long pos) throws IOException {
			channel.position(pos);
		}

		void skipBytes(long count) throws IOException {
			channel.position(channel.position() + count);
		}

		void readFully(@NonNull byte[] dst) throws IOException {
			readFully(dst, 0, dst.length);
		}

		void readFully(@NonNull byte[] dst, int off, int len) throws IOException {
			ByteBuffer buf = ByteBuffer.wrap(dst, off, len);
			while (buf.hasRemaining()) {
				int n = channel.read(buf);
				if (n < 0) {
					throw new EOFException("Unexpected end of ZIP archive");
				}
			}
		}

		private static void closeQuietly(@Nullable Closeable c) {
			if (c != null) {
				try {
					c.close();
				} catch (IOException ignored) {
					// Ignore.
				}
			}
		}

		@Override
		public void close() {
			closeQuietly(owner);
			closeQuietly(secondaryOwner);
			if (tempFile != null) {
				ArchiveUtils.deleteQuietly(tempFile);
			}
		}
	}

	@NonNull
	static WritableArray listEntries(
		@NonNull Context context,
		@Nullable String rawSource,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		long maxEntries = ArchiveUtils.optLong(options, "maxEntries", ArchiveUtils.DEFAULT_MAX_ENTRIES);
		if (maxEntries < 0) {
			throw new ArchiveException("EINVAL", "maxEntries must be non-negative");
		}

		List<ZipCDEntry> entries;
		try (ZipSeekableSource src = ZipSeekableSource.open(context, rawSource, ctx)) {
			entries = parseCentralDirectory(src, maxEntries, ctx);
		} catch (ArchiveException e) {
			throw e;
		} catch (EOFException e) {
			throw new ArchiveException("ECORRUPT", "Unexpected end of ZIP archive", e);
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed reading ZIP archive: " + e.getMessage(), e);
		}

		WritableArray result = Arguments.createArray();
		for (ZipCDEntry entry : entries) {
			String cleanName = ArchiveUtils.normalizeEntryPathForList(entry.name);
			if (cleanName.isEmpty() && entry.isDirectory) {
				continue;
			}
			boolean isFile = !entry.isDirectory && !entry.isSymlink;
			WritableMap map = Arguments.createMap();
			map.putString("path", cleanName);
			map.putString("type", entry.isDirectory ? "directory" : (entry.isSymlink ? "symlink" : "file"));
			map.putDouble("size", (double) (entry.isDirectory ? 0L : entry.uncompressedSize));
			map.putDouble("compressedSize", (double) (entry.isDirectory ? 0L : entry.compressedSize));
			map.putDouble("mtime", (double) Math.max(0L, entry.mtimeMs));
			map.putBoolean("isFile", isFile);
			map.putBoolean("isDirectory", entry.isDirectory);
			result.pushMap(map);
		}
		return result;
	}

	@NonNull
	static WritableMap createZip(
		@Nullable ReadableArray rawSources,
		@Nullable String rawDestination,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		int level = ArchiveUtils.optInt(options, "level", 6);
		if (level < 0 || level > 9) {
			throw new ArchiveException("EINVAL", "ZIP compression level must be between 0 and 9");
		}
		boolean includeRootDir = ArchiveUtils.optBool(options, "includeRootDir", false);
		boolean overwrite = ArchiveUtils.optBool(options, "overwrite", true);
		boolean createParents = ArchiveUtils.optBool(options, "createParentDirectories", true);
		boolean atomic = ArchiveUtils.optBool(options, "atomic", true);

		String destinationPath = ArchiveUtils.normalizeFilePath(rawDestination);
		File destination = new File(destinationPath);

		ArchiveUtils.CollectedSources collected = ArchiveUtils.collectSources(rawSources, includeRootDir, destination, ctx);
		ArchiveUtils.validateDestinationForWrite(destination, overwrite, createParents);
		File writeFile = atomic ? ArchiveUtils.siblingTempFile(destination) : destination;

		long totalEntries = collected.items.size();
		long processedEntries = 0L;
		long uncompressedBytes = 0L;
		boolean openedWriteFile = false;
		boolean ok = false;

		try (FileOutputStream fos = ArchiveUtils.openOutputFileForWrite(writeFile, atomic ? false : overwrite);
			 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE);
			 ZipOutputStream zos = new ZipOutputStream(bos, StandardCharsets.UTF_8)) {
			openedWriteFile = true;
			if (level > 0) {
				zos.setLevel(level);
			}
			byte[] buffer = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];

			for (ArchiveUtils.SourceItem item : collected.items) {
				ctx.checkCancelled();
				String entryName = item.archivePath;
				if (item.isDirectory && !entryName.endsWith("/")) {
					entryName = entryName + "/";
				}
				if (entryName.getBytes(StandardCharsets.UTF_8).length > 65535) {
					throw new ArchiveException("EINVAL", "ZIP entry path exceeds 65535 bytes");
				}

				ZipEntry entry = new ZipEntry(entryName);
				if (item.mtimeMs > 0) {
					entry.setTime(item.mtimeMs);
				}

				if (item.isDirectory) {
					entry.setMethod(ZipEntry.STORED);
					entry.setSize(0L);
					entry.setCompressedSize(0L);
					entry.setCrc(0L);
					zos.putNextEntry(entry);
					zos.closeEntry();
					processedEntries += 1L;
					ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
					continue;
				}

				if (level == 0) {
					long[] sizeAndCrc = computeSizeAndCrc(item.file, ctx);
					entry.setMethod(ZipEntry.STORED);
					entry.setSize(sizeAndCrc[0]);
					entry.setCompressedSize(sizeAndCrc[0]);
					entry.setCrc(sizeAndCrc[1]);
				} else {
					entry.setMethod(ZipEntry.DEFLATED);
				}

				zos.putNextEntry(entry);
				try (InputStream in = new FileInputStream(item.file)) {
					int n;
					while ((n = in.read(buffer)) != -1) {
						ctx.checkCancelled();
						if (n > 0) {
							zos.write(buffer, 0, n);
							uncompressedBytes += n;
							ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
						}
					}
				}
				zos.closeEntry();
				processedEntries += 1L;
				ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
			}

			zos.finish();
			bos.flush();
			fos.getFD().sync();
			ok = true;
		} catch (ArchiveException e) {
			throw e;
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed creating ZIP archive: " + e.getMessage(), e);
		} finally {
			if (!ok && openedWriteFile) {
				ArchiveUtils.deleteQuietly(writeFile);
			}
		}

		long compressedBytes = writeFile.length();
		if (atomic) {
			try {
				ArchiveUtils.atomicReplace(writeFile, destination, overwrite);
			} catch (ArchiveException e) {
				ArchiveUtils.deleteQuietly(writeFile);
				throw e;
			}
		}

		ctx.reportProgress("", processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, true);

		WritableMap result = Arguments.createMap();
		result.putString("path", destinationPath);
		result.putString("format", "zip");
		result.putDouble("entryCount", (double) processedEntries);
		result.putDouble("uncompressedBytes", (double) uncompressedBytes);
		result.putDouble("compressedBytes", (double) compressedBytes);
		return result;
	}

	private static long[] computeSizeAndCrc(@NonNull File file, @NonNull ArchiveTaskContext ctx)
		throws IOException, ArchiveException {
		CRC32 crc = new CRC32();
		long size = 0L;
		byte[] buf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
		try (InputStream in = new FileInputStream(file)) {
			int n;
			while ((n = in.read(buf)) != -1) {
				ctx.checkCancelled();
				if (n > 0) {
					crc.update(buf, 0, n);
					size += n;
				}
			}
		}
		return new long[]{size, crc.getValue()};
	}

	@NonNull
	static WritableMap unzip(
		@NonNull Context context,
		@Nullable String rawSource,
		@Nullable String rawDestination,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		boolean overwrite = ArchiveUtils.optBool(options, "overwrite", true);
		String symlinkPolicy = ArchiveUtils.optString(options, "symlinkPolicy", "skip");
		if (!"skip".equals(symlinkPolicy) && !"reject".equals(symlinkPolicy)) {
			throw new ArchiveException("EINVAL", "symlinkPolicy must be \"skip\" or \"reject\"");
		}
		boolean rejectSymlinks = "reject".equals(symlinkPolicy);
		long maxEntries = ArchiveUtils.optLong(options, "maxEntries", ArchiveUtils.DEFAULT_MAX_ENTRIES);
		long maxTotalBytes = ArchiveUtils.optLong(options, "maxTotalBytes", ArchiveUtils.DEFAULT_MAX_TOTAL_BYTES);
		if (maxEntries < 0 || maxTotalBytes < 0) {
			throw new ArchiveException("EINVAL", "maxEntries and maxTotalBytes must be non-negative");
		}

		String destinationPath = ArchiveUtils.normalizeFilePath(rawDestination);
		File destDir = new File(destinationPath);

		long extractedEntries = 0L;
		long totalBytesWritten = 0L;
		long totalEntries;
		long totalExpectedBytes = 0L;

		try (ZipSeekableSource src = ZipSeekableSource.open(context, rawSource, ctx)) {
			long fileSize = src.length();
			List<ZipCDEntry> cdEntries = parseCentralDirectory(src, maxEntries, ctx);
			File canonicalDest = ArchiveUtils.ensureDestinationDirectory(destDir);
			totalEntries = cdEntries.size();

			for (ZipCDEntry entry : cdEntries) {
				if (!entry.isDirectory && !entry.isSymlink && entry.uncompressedSize > 0) {
					if (entry.uncompressedSize <= Long.MAX_VALUE - totalExpectedBytes) {
						totalExpectedBytes += entry.uncompressedSize;
					}
				}
			}

			byte[] inBuf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
			byte[] outBuf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
			byte[] lfh = new byte[30];

			for (ZipCDEntry entry : cdEntries) {
				ctx.checkCancelled();

				if (entry.isEncrypted) {
					throw new ArchiveException("EENCRYPTED", "Encrypted ZIP entry is not supported: " + entry.name);
				}
				if (entry.isSymlink) {
					if (rejectSymlinks) {
						throw new ArchiveException("EUNSUPPORTED", "Symlink entry rejected by policy: " + entry.name);
					}
					continue;
				}
				if (entry.method != METHOD_STORE && entry.method != METHOD_DEFLATE) {
					throw new ArchiveException(
						"EUNSUPPORTED",
						"Unsupported ZIP compression method (" + entry.method + ") for entry: " + entry.name
					);
				}

				ArchiveUtils.ResolvedExtractionTarget target = ArchiveUtils.validateAndResolveExtractionPath(
					entry.name,
					canonicalDest,
					entry.isDirectory
				);
				if (target.skipEmptyRoot) {
					continue;
				}

				if (entry.isDirectory) {
					ArchiveUtils.createExtractionDirectory(target.file, canonicalDest);
					ArchiveUtils.setFileMtimeQuietly(target.file, entry.mtimeMs);
					extractedEntries += 1L;
					ctx.reportProgress(target.normalizedEntryPath, extractedEntries, totalEntries, totalBytesWritten, totalExpectedBytes, false);
					continue;
				}

				if (fileSize < 30L || entry.localHeaderOffset < 0 || entry.localHeaderOffset > fileSize - 30L) {
					throw new ArchiveException("ECORRUPT", "ZIP local header offset out of bounds: " + target.normalizedEntryPath);
				}
				src.seek(entry.localHeaderOffset);
				src.readFully(lfh);
				if (readLE32(lfh, 0) != ZIP_LOCAL_HEADER_SIG) {
					throw new ArchiveException("ECORRUPT", "Invalid ZIP local file header signature: " + target.normalizedEntryPath);
				}
				int lfhFlags = readLE16(lfh, 6);
				if ((lfhFlags & FLAG_ENCRYPTED) != 0) {
					throw new ArchiveException("EENCRYPTED", "Encrypted ZIP entry is not supported: " + target.normalizedEntryPath);
				}

				long lfhNameLen = readLE16(lfh, 26);
				long lfhExtraLen = readLE16(lfh, 28);
				long dataOffset = entry.localHeaderOffset + 30L + lfhNameLen + lfhExtraLen;
				if (dataOffset > fileSize || entry.compressedSize < 0 || entry.compressedSize > fileSize - dataOffset) {
					throw new ArchiveException("ECORRUPT", "ZIP entry payload exceeds file bounds: " + target.normalizedEntryPath);
				}
				src.seek(dataOffset);

				CRC32 crc = new CRC32();
				long entryWritten = 0L;
				boolean openedFile = false;
				boolean entryOk = false;

				try (FileOutputStream fos = ArchiveUtils.openSafeExtractionOutputStream(target.file, canonicalDest, overwrite);
					 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE)) {
					openedFile = true;

					long remainingComp = entry.compressedSize;

					if (entry.method == METHOD_STORE) {
						while (remainingComp > 0) {
							ctx.checkCancelled();
							int chunk = (int) Math.min(inBuf.length, remainingComp);
							src.readFully(inBuf, 0, chunk);
							if (maxTotalBytes > 0 && chunk > (maxTotalBytes - totalBytesWritten)) {
								throw new ArchiveException("ELIMIT_EXCEEDED", "Extracted size exceeds maxTotalBytes (" + maxTotalBytes + ")");
							}
							crc.update(inBuf, 0, chunk);
							bos.write(inBuf, 0, chunk);
							remainingComp -= chunk;
							entryWritten += chunk;
							totalBytesWritten += chunk;
							ctx.reportProgress(target.normalizedEntryPath, extractedEntries, totalEntries, totalBytesWritten, totalExpectedBytes, false);
						}
					} else {
						Inflater inflater = new Inflater(true);
						boolean dummyFed = false;
						try {
							while (!inflater.finished()) {
								ctx.checkCancelled();
								if (inflater.needsInput()) {
									if (remainingComp > 0) {
										int chunk = (int) Math.min(inBuf.length, remainingComp);
										src.readFully(inBuf, 0, chunk);
										remainingComp -= chunk;
										inflater.setInput(inBuf, 0, chunk);
									} else if (!dummyFed) {
										dummyFed = true;
										inflater.setInput(INFLATER_DUMMY_BYTE, 0, 1);
									} else {
										throw new ArchiveException("ECORRUPT", "Truncated DEFLATE stream in ZIP entry: " + target.normalizedEntryPath);
									}
								}

								int produced;
								try {
									produced = inflater.inflate(outBuf);
								} catch (DataFormatException e) {
									throw new ArchiveException("ECORRUPT", "Corrupt DEFLATE data in ZIP entry: " + target.normalizedEntryPath, e);
								}

								if (produced > 0) {
									if (maxTotalBytes > 0 && produced > (maxTotalBytes - totalBytesWritten)) {
										throw new ArchiveException("ELIMIT_EXCEEDED", "Extracted size exceeds maxTotalBytes (" + maxTotalBytes + ")");
									}
									crc.update(outBuf, 0, produced);
									bos.write(outBuf, 0, produced);
									entryWritten += produced;
									totalBytesWritten += produced;
									ctx.reportProgress(target.normalizedEntryPath, extractedEntries, totalEntries, totalBytesWritten, totalExpectedBytes, false);
								} else if (inflater.needsDictionary()) {
									throw new ArchiveException("ECORRUPT", "Unexpected preset dictionary in ZIP entry: " + target.normalizedEntryPath);
								} else if (!inflater.finished() && !inflater.needsInput()) {
									throw new ArchiveException("ECORRUPT", "Stalled DEFLATE stream in ZIP entry: " + target.normalizedEntryPath);
								}
							}
						} finally {
							inflater.end();
						}
					}

					if (crc.getValue() != entry.crc32 || entryWritten != entry.uncompressedSize) {
						throw new ArchiveException("ECORRUPT", "CRC-32 or size mismatch for ZIP entry: " + target.normalizedEntryPath);
					}

					bos.flush();
					entryOk = true;
				} finally {
					if (!entryOk && openedFile) {
						ArchiveUtils.deleteQuietly(target.file);
					}
				}

				ArchiveUtils.setFileMtimeQuietly(target.file, entry.mtimeMs);
				extractedEntries += 1L;
				ctx.reportProgress(target.normalizedEntryPath, extractedEntries, totalEntries, totalBytesWritten, totalExpectedBytes, false);
			}
		} catch (ArchiveException e) {
			throw e;
		} catch (EOFException e) {
			throw new ArchiveException("ECORRUPT", "Unexpected end of ZIP archive", e);
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed extracting ZIP archive: " + e.getMessage(), e);
		}

		ctx.reportProgress("", extractedEntries, extractedEntries, totalBytesWritten, totalExpectedBytes, true);

		WritableMap result = Arguments.createMap();
		result.putString("path", destinationPath);
		result.putString("format", "zip");
		result.putDouble("entryCount", (double) extractedEntries);
		result.putDouble("bytesWritten", (double) totalBytesWritten);
		return result;
	}

	@NonNull
	private static List<ZipCDEntry> parseCentralDirectory(
		@NonNull ZipSeekableSource src,
		long maxEntries,
		@NonNull ArchiveTaskContext ctx
	) throws IOException, ArchiveException {
		long fileSize = src.length();
		if (fileSize < 22) {
			throw new ArchiveException("ECORRUPT", "File is too small to be a valid ZIP archive");
		}

		int searchLen = (int) Math.min(fileSize, 65535L + 22L);
		long searchStart = fileSize - searchLen;
		byte[] tail = new byte[searchLen];
		src.seek(searchStart);
		src.readFully(tail);

		int eocdRelPos = -1;
		for (int pos = searchLen - 22; pos >= 0; pos--) {
			if (readLE32(tail, pos) == ZIP_EOCD_SIG) {
				int commentLen = readLE16(tail, pos + 20);
				if (pos + 22 + commentLen == searchLen) {
					eocdRelPos = pos;
					break;
				}
			}
		}

		if (eocdRelPos < 0) {
			throw new ArchiveException("ECORRUPT", "ZIP End-of-Central-Directory record not found");
		}

		long eocdOffset = searchStart + eocdRelPos;
		long diskNumber = readLE16(tail, eocdRelPos + 4);
		long cdStartDisk = readLE16(tail, eocdRelPos + 6);
		long diskEntries = readLE16(tail, eocdRelPos + 8);
		long totalEntries = readLE16(tail, eocdRelPos + 10);
		long cdSize = readLE32Unsigned(tail, eocdRelPos + 12);
		long cdOffset = readLE32Unsigned(tail, eocdRelPos + 16);

		if (eocdOffset >= 20
			&& (diskNumber == ZIP16_MAX || cdStartDisk == ZIP16_MAX || diskEntries == ZIP16_MAX
				|| totalEntries == ZIP16_MAX || cdSize == ZIP32_MAX || cdOffset == ZIP32_MAX)) {
			byte[] locator = new byte[20];
			src.seek(eocdOffset - 20);
			src.readFully(locator);
			if (readLE32(locator, 0) == ZIP64_LOCATOR_SIG) {
				long z64Offset = readLE64(locator, 8);
				if (fileSize < 56L || z64Offset < 0 || z64Offset > fileSize - 56L) {
					throw new ArchiveException("ECORRUPT", "Invalid ZIP64 EOCD offset");
				}
				byte[] z64 = new byte[56];
				src.seek(z64Offset);
				src.readFully(z64);
				if (readLE32(z64, 0) != ZIP64_EOCD_SIG) {
					throw new ArchiveException("ECORRUPT", "Invalid ZIP64 EOCD signature");
				}
				diskNumber = readLE32Unsigned(z64, 16);
				cdStartDisk = readLE32Unsigned(z64, 20);
				diskEntries = readLE64(z64, 24);
				totalEntries = readLE64(z64, 32);
				cdSize = readLE64(z64, 40);
				cdOffset = readLE64(z64, 48);
			}
		}

		if (totalEntries < 0 || diskEntries < 0) {
			throw new ArchiveException("ECORRUPT", "Invalid negative ZIP64 entry count");
		}
		if (diskNumber != 0 || cdStartDisk != 0 || diskEntries != totalEntries) {
			throw new ArchiveException("EUNSUPPORTED", "Multi-disk ZIP archives are not supported");
		}
		if (maxEntries > 0 && totalEntries > maxEntries) {
			throw new ArchiveException(
				"ELIMIT_EXCEEDED",
				"ZIP entry count (" + totalEntries + ") exceeds maxEntries (" + maxEntries + ")"
			);
		}
		if (cdOffset < 0 || cdSize < 0 || cdOffset > fileSize || cdSize > fileSize - cdOffset) {
			throw new ArchiveException("ECORRUPT", "ZIP Central Directory bounds exceed file size");
		}

		src.seek(cdOffset);
		List<ZipCDEntry> entries = new ArrayList<>((int) Math.min(totalEntries, 65536L));
		long bytesRemaining = cdSize;
		byte[] hdr = new byte[46];

		for (long i = 0; i < totalEntries; i++) {
			ctx.checkCancelled();
			if (bytesRemaining < 46) {
				throw new ArchiveException("ECORRUPT", "Truncated ZIP Central Directory entry");
			}
			src.readFully(hdr);
			if (readLE32(hdr, 0) != ZIP_CENTRAL_HEADER_SIG) {
				throw new ArchiveException("ECORRUPT", "Invalid ZIP Central Directory signature");
			}

			int versionMadeBy = readLE16(hdr, 4);
			int flags = readLE16(hdr, 8);
			int method = readLE16(hdr, 10);
			int dosTime = readLE16(hdr, 12);
			int dosDate = readLE16(hdr, 14);
			long crc = readLE32Unsigned(hdr, 16);
			long compSize = readLE32Unsigned(hdr, 20);
			long uncompSize = readLE32Unsigned(hdr, 24);
			int nameLen = readLE16(hdr, 28);
			int extraLen = readLE16(hdr, 30);
			int commentLen = readLE16(hdr, 32);
			long externalAttr = readLE32Unsigned(hdr, 38);
			long localOffset = readLE32Unsigned(hdr, 42);

			long varTotal = (long) nameLen + extraLen + commentLen;
			if (bytesRemaining < 46 + varTotal) {
				throw new ArchiveException("ECORRUPT", "ZIP Central Directory entry extends past directory end");
			}
			bytesRemaining -= (46 + varTotal);

			byte[] nameBytes = new byte[nameLen];
			if (nameLen > 0) {
				src.readFully(nameBytes);
			}
			byte[] extra = new byte[extraLen];
			if (extraLen > 0) {
				src.readFully(extra);
			}
			if (commentLen > 0) {
				src.skipBytes(commentLen);
			}

			String name = ArchiveUtils.decodeUtf8OrLatin1(nameBytes, 0, nameBytes.length);
			long mtimeMs = dosToUnixTimeMs(dosTime, dosDate);

			// Parse extra fields (ZIP64, Extended Timestamp, Info-ZIP Unicode Path).
			int epos = 0;
			while (epos + 4 <= extra.length) {
				int headerId = readLE16(extra, epos);
				int dataSize = readLE16(extra, epos + 2);
				epos += 4;
				if (epos + dataSize > extra.length) {
					break;
				}
				if (headerId == EXTRA_ZIP64) {
					int zpos = 0;
					if (uncompSize == ZIP32_MAX && zpos + 8 <= dataSize) {
						uncompSize = readLE64(extra, epos + zpos);
						zpos += 8;
					}
					if (compSize == ZIP32_MAX && zpos + 8 <= dataSize) {
						compSize = readLE64(extra, epos + zpos);
						zpos += 8;
					}
					if (localOffset == ZIP32_MAX && zpos + 8 <= dataSize) {
						localOffset = readLE64(extra, epos + zpos);
					}
					if (uncompSize < 0 || compSize < 0 || localOffset < 0) {
						throw new ArchiveException("ECORRUPT", "Invalid negative ZIP64 entry field");
					}
				} else if (headerId == EXTRA_EXT_TIMESTAMP) {
					if (dataSize >= 5 && (extra[epos] & 0x01) != 0) {
						int utcSec = readLE32(extra, epos + 1);
						if (utcSec > 0) {
							mtimeMs = utcSec * 1000L;
						}
					}
				} else if (headerId == EXTRA_UNICODE_PATH) {
					if (dataSize >= 5 && extra[epos] == 1) {
						long expectedCrc = readLE32Unsigned(extra, epos + 1);
						CRC32 nameCrc = new CRC32();
						nameCrc.update(nameBytes);
						if (nameCrc.getValue() == expectedCrc) {
							name = ArchiveUtils.decodeUtf8OrLatin1(extra, epos + 5, dataSize - 5);
						}
					}
				}
				epos += dataSize;
			}

			boolean isSymlink = false;
			boolean isDir = name.endsWith("/") || name.endsWith("\\");
			int hostOs = (versionMadeBy >> 8);
			if (hostOs == 3 || hostOs == 19) {
				int unixMode = (int) ((externalAttr >> 16) & 0xFFFFL);
				int fileType = unixMode & 0xF000;
				if (fileType == 0xA000) {
					isSymlink = true;
					isDir = false;
				} else if (fileType == 0x4000) {
					isDir = true;
				}
			} else if ((externalAttr & 0x10L) != 0 && uncompSize == 0L) {
				isDir = true;
			}

			ZipCDEntry entry = new ZipCDEntry();
			entry.name = name;
			entry.method = method;
			entry.crc32 = crc;
			entry.compressedSize = compSize;
			entry.uncompressedSize = uncompSize;
			entry.localHeaderOffset = localOffset;
			entry.mtimeMs = mtimeMs;
			entry.isDirectory = isDir;
			entry.isSymlink = isSymlink;
			entry.isEncrypted = (flags & FLAG_ENCRYPTED) != 0;
			entries.add(entry);
		}

		return entries;
	}

	private static long dosToUnixTimeMs(int dosTime, int dosDate) {
		if (dosDate == 0 && dosTime == 0) {
			return 0L;
		}
		Calendar cal = Calendar.getInstance();
		cal.clear();
		cal.set(
			((dosDate >> 9) & 0x7F) + 1980,
			((dosDate >> 5) & 0x0F) - 1,
			dosDate & 0x1F,
			(dosTime >> 11) & 0x1F,
			(dosTime >> 5) & 0x3F,
			(dosTime & 0x1F) * 2
		);
		return Math.max(0L, cal.getTimeInMillis());
	}

	private static int readLE16(@NonNull byte[] b, int off) {
		return (b[off] & 0xFF) | ((b[off + 1] & 0xFF) << 8);
	}

	private static int readLE32(@NonNull byte[] b, int off) {
		return (b[off] & 0xFF)
			| ((b[off + 1] & 0xFF) << 8)
			| ((b[off + 2] & 0xFF) << 16)
			| ((b[off + 3] & 0xFF) << 24);
	}

	private static long readLE32Unsigned(@NonNull byte[] b, int off) {
		return readLE32(b, off) & 0xFFFFFFFFL;
	}

	private static long readLE64(@NonNull byte[] b, int off) {
		return readLE32Unsigned(b, off) | (readLE32Unsigned(b, off + 4) << 32);
	}
}
