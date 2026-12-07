package com.reactnative.archive;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.ZipException;

final class TarProcessor {

	private static final int TAR_BLOCK_SIZE = 512;
	private static final long MAX_OCTAL_SIZE = 077777777777L; // 8 GiB - 1
	private static final int MAX_PAX_KEYS = 4096;
	private static final int MAX_CONSECUTIVE_META_HEADERS = 64;

	private TarProcessor() {
	}

	@NonNull
	static WritableArray listEntries(
		@NonNull Context context,
		@Nullable String rawSource,
		boolean gzipCompressed,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		long maxEntries = ArchiveUtils.optLong(options, "maxEntries", ArchiveUtils.DEFAULT_MAX_ENTRIES);
		if (maxEntries < 0) {
			throw new ArchiveException("EINVAL", "maxEntries must be non-negative");
		}
		WritableArray outEntries = Arguments.createArray();
		processTarStream(
			context,
			rawSource,
			gzipCompressed,
			false,
			null,
			true,
			false,
			maxEntries,
			0L,
			ctx,
			outEntries,
			null
		);
		return outEntries;
	}

	@NonNull
	static WritableMap createTar(
		@Nullable ReadableArray rawSources,
		@Nullable String rawDestination,
		boolean gzipCompressed,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		int level = ArchiveUtils.optInt(options, "level", 6);
		if (gzipCompressed && (level < 1 || level > 9)) {
			throw new ArchiveException("EINVAL", "GZIP compression level must be between 1 and 9");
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
			 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE)) {
			openedWriteFile = true;
			OutputStream tarOut = gzipCompressed
				? new GzipProcessor.ConfigurableGZIPOutputStream(bos, ArchiveUtils.STREAM_BUFFER_SIZE, level)
				: bos;
			try {
				byte[] readBuf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
				byte[] zeroPad = new byte[TAR_BLOCK_SIZE];

				for (ArchiveUtils.SourceItem item : collected.items) {
					ctx.checkCancelled();

					String archivePath = item.archivePath;
					if (item.isDirectory && !archivePath.endsWith("/")) {
						archivePath = archivePath + "/";
					}
					byte[] pathUtf8 = archivePath.getBytes(StandardCharsets.UTF_8);
					long mtimeSec = item.mtimeMs > 0 ? item.mtimeMs / 1000L : 0L;

					if (item.isDirectory) {
						if (needsPaxHeader(archivePath, pathUtf8, 0L, mtimeSec)) {
							writePaxEntry(tarOut, archivePath, pathUtf8, 0L, mtimeSec, zeroPad);
						}
						writeTarHeader(tarOut, archivePath, (byte) '5', 0L, mtimeSec, 0755);
						processedEntries += 1L;
						ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
						continue;
					}

					try (FileInputStream in = new FileInputStream(item.file)) {
						long fileSize = in.getChannel().size();
						if (needsPaxHeader(archivePath, pathUtf8, fileSize, mtimeSec)) {
							writePaxEntry(tarOut, archivePath, pathUtf8, fileSize, mtimeSec, zeroPad);
						}
						writeTarHeader(tarOut, archivePath, (byte) '0', fileSize, mtimeSec, 0644);
						long remaining = fileSize;
						while (remaining > 0) {
							ctx.checkCancelled();
							int toRead = (int) Math.min(readBuf.length, remaining);
							int n = in.read(readBuf, 0, toRead);
							if (n <= 0) {
								throw new ArchiveException("EIO", "Source file changed or truncated while archiving: " + item.file.getAbsolutePath());
							}
							tarOut.write(readBuf, 0, n);
							remaining -= n;
							uncompressedBytes += n;
							ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
						}
						writePadding(tarOut, fileSize, zeroPad);
					}
					processedEntries += 1L;
					ctx.reportProgress(item.archivePath, processedEntries, totalEntries, uncompressedBytes, collected.totalBytes, false);
				}

				// End-of-archive marker: two 512-byte zero blocks.
				tarOut.write(zeroPad);
				tarOut.write(zeroPad);

				if (tarOut instanceof GzipProcessor.ConfigurableGZIPOutputStream) {
					((GzipProcessor.ConfigurableGZIPOutputStream) tarOut).finish();
				}
				bos.flush();
				fos.getFD().sync();
				ok = true;
			} finally {
				if (tarOut != bos) {
					try {
						tarOut.close();
					} catch (IOException ignored) {
						// Ignore secondary close error.
					}
				}
			}
		} catch (ArchiveException e) {
			throw e;
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed creating TAR archive: " + e.getMessage(), e);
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
		result.putString("format", gzipCompressed ? "tar.gz" : "tar");
		result.putDouble("entryCount", (double) processedEntries);
		result.putDouble("uncompressedBytes", (double) uncompressedBytes);
		result.putDouble("compressedBytes", (double) compressedBytes);
		return result;
	}

	@NonNull
	static WritableMap extractTar(
		@NonNull Context context,
		@Nullable String rawSource,
		@Nullable String rawDestination,
		boolean gzipCompressed,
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

		long[] stats = new long[3]; // [0]=entryCount, [1]=bytesWritten, [2]=totalSourceBytes
		processTarStream(
			context,
			rawSource,
			gzipCompressed,
			true,
			destDir,
			overwrite,
			rejectSymlinks,
			maxEntries,
			maxTotalBytes,
			ctx,
			null,
			stats
		);

		long finalSourceBytes = stats[2] >= 0 ? stats[2] : stats[1];
		ctx.reportProgress("", stats[0], stats[0], finalSourceBytes, finalSourceBytes, true);

		WritableMap result = Arguments.createMap();
		result.putString("path", destinationPath);
		result.putString("format", gzipCompressed ? "tar.gz" : "tar");
		result.putDouble("entryCount", (double) stats[0]);
		result.putDouble("bytesWritten", (double) stats[1]);
		return result;
	}

	private static void processTarStream(
		@NonNull Context context,
		@Nullable String rawSource,
		boolean gzipCompressed,
		boolean extractMode,
		@Nullable File canonicalDestDir,
		boolean overwrite,
		boolean rejectSymlinks,
		long maxEntries,
		long maxTotalBytes,
		@NonNull ArchiveTaskContext ctx,
		@Nullable WritableArray outEntries,
		@Nullable long[] outStats
	) throws ArchiveException {
		if (rawSource == null || rawSource.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
		}
		long totalSourceBytes = ArchiveUtils.querySourceSize(context, rawSource);
		if (totalSourceBytes == 0L) {
			throw new ArchiveException("ECORRUPT", "Archive file is empty");
		}

		Map<String, String> globalPax = new HashMap<>();
		Map<String, String> nextPax = new HashMap<>();
		String gnuLongName = null;

		long inspectedEntries = 0L;
		long entryCount = 0L;
		int consecutiveMetaHeaders = 0;
		long totalBytesWritten = 0L;
		byte[] header = new byte[TAR_BLOCK_SIZE];
		byte[] copyBuf = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];

		try (InputStream rawIn = ArchiveUtils.openReadableStream(context, rawSource);
			 ArchiveUtils.CountingInputStream countingIn = gzipCompressed ? null : new ArchiveUtils.CountingInputStream(rawIn);
			 GzipProcessor.StrictGzipInputStream gzIn = gzipCompressed ? new GzipProcessor.StrictGzipInputStream(rawIn, ArchiveUtils.STREAM_BUFFER_SIZE) : null;
			 InputStream tarIn = gzipCompressed
				 ? gzIn
				 : new BufferedInputStream(countingIn, ArchiveUtils.STREAM_BUFFER_SIZE)) {

			File canonicalDest = extractMode ? ArchiveUtils.ensureDestinationDirectory(canonicalDestDir) : null;

			while (true) {
				ctx.checkCancelled();

				int status = readExactOrEofAtStart(tarIn, header, TAR_BLOCK_SIZE);
				if (status == 0) {
					break;
				}
				if (status < 0) {
					throw new ArchiveException("ECORRUPT", "Unexpected end of TAR header");
				}

				if (isAllZeroBlock(header)) {
					// Read optional second zero block; tolerate EOF immediately after first zero block.
					byte[] second = new byte[TAR_BLOCK_SIZE];
					int secondStatus = readExactOrEofAtStart(tarIn, second, TAR_BLOCK_SIZE);
					if (secondStatus < 0) {
						throw new ArchiveException("ECORRUPT", "Unexpected end of TAR trailer");
					}
					break;
				}

				if (!verifyChecksum(header)) {
					throw new ArchiveException("ECORRUPT", "Invalid TAR header checksum");
				}

				long entrySize = parseTarNumber(header, 124, 12);
				if (entrySize < 0) {
					throw new ArchiveException("ECORRUPT", "Invalid negative TAR entry size");
				}
				long mtimeSec = parseTarNumberLenient(header, 136, 12);
				double mtimeDouble = (double) mtimeSec;
				byte typeFlag = header[156];
				long padding = (entrySize % TAR_BLOCK_SIZE == 0) ? 0 : (TAR_BLOCK_SIZE - (entrySize % TAR_BLOCK_SIZE));

				if (typeFlag == 'x' || typeFlag == 'g' || typeFlag == 'L' || typeFlag == 'K') {
					consecutiveMetaHeaders += 1;
					if (consecutiveMetaHeaders > MAX_CONSECUTIVE_META_HEADERS) {
						throw new ArchiveException("ECORRUPT", "Too many consecutive TAR metadata headers");
					}
					if (entrySize > 4L * 1024L * 1024L) {
						throw new ArchiveException("ECORRUPT", "TAR metadata header exceeds safety limit");
					}
					byte[] meta = new byte[(int) entrySize];
					if (entrySize > 0) {
						readExact(tarIn, meta, meta.length);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					if (typeFlag == 'g') {
						parsePaxRecords(meta, globalPax);
					} else if (typeFlag == 'x') {
						parsePaxRecords(meta, nextPax);
					} else if (typeFlag == 'L') {
						int len = meta.length;
						while (len > 0 && meta[len - 1] == 0) {
							len--;
						}
						gnuLongName = ArchiveUtils.decodeUtf8OrLatin1(meta, 0, len);
					}
					continue;
				}
				consecutiveMetaHeaders = 0;

				String nameField = extractNullTerminatedString(header, 0, 100);
				String fullName = nameField;
				if (header[257] == 'u' && header[258] == 's' && header[259] == 't' && header[260] == 'a' && header[261] == 'r') {
					String prefixField = extractNullTerminatedString(header, 345, 155);
					if (!prefixField.isEmpty()) {
						fullName = prefixField + "/" + nameField;
					}
				}
				if (gnuLongName != null) {
					fullName = gnuLongName;
				}

				// Apply global PAX then per-entry PAX overrides.
				for (Map<String, String> pax : new Map[]{globalPax, nextPax}) {
					if (pax.containsKey("path")) {
						fullName = pax.get("path");
					}
					if (pax.containsKey("size")) {
						try {
							long parsed = Long.parseLong(pax.get("size"));
							if (parsed < 0) {
								throw new ArchiveException("ECORRUPT", "Negative PAX size attribute");
							}
							entrySize = parsed;
							padding = (entrySize % TAR_BLOCK_SIZE == 0) ? 0 : (TAR_BLOCK_SIZE - (entrySize % TAR_BLOCK_SIZE));
						} catch (NumberFormatException e) {
							throw new ArchiveException("ECORRUPT", "Invalid PAX size attribute", e);
						}
					}
					if (pax.containsKey("mtime")) {
						try {
							double parsedMtime = Double.parseDouble(pax.get("mtime"));
							if (Double.isFinite(parsedMtime)) {
								mtimeDouble = parsedMtime;
							}
						} catch (NumberFormatException ignored) {
							// Keep header mtime.
						}
					}
				}
				nextPax.clear();
				gnuLongName = null;

				inspectedEntries += 1L;
				if (maxEntries > 0 && inspectedEntries > maxEntries) {
					throw new ArchiveException("ELIMIT_EXCEEDED", "Archive entry count exceeds maxEntries (" + maxEntries + ")");
				}

				boolean isDir = (typeFlag == '5') || ((typeFlag == '0' || typeFlag == 0) && fullName.endsWith("/"));
				boolean isRegular = !isDir && (typeFlag == '0' || typeFlag == 0);
				boolean isSymlink = (typeFlag == '1' || typeFlag == '2');

				if (!extractMode) {
					if (entrySize > 0) {
						skipExact(tarIn, entrySize, ctx);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					String cleanName = ArchiveUtils.normalizeEntryPathForList(fullName);
					if (cleanName.isEmpty() && isDir) {
						continue;
					}
					if (outEntries != null) {
						WritableMap entryMap = Arguments.createMap();
						entryMap.putString("path", cleanName);
						entryMap.putString("type", isDir ? "directory" : (isRegular ? "file" : (isSymlink ? "symlink" : "other")));
						entryMap.putDouble("size", (double) (isDir ? 0L : entrySize));
						entryMap.putDouble("compressedSize", -1.0);
						entryMap.putDouble("mtime", (Double.isFinite(mtimeDouble) && mtimeDouble > 0) ? mtimeDouble * 1000.0 : 0.0);
						entryMap.putBoolean("isFile", isRegular);
						entryMap.putBoolean("isDirectory", isDir);
						outEntries.pushMap(entryMap);
					}
					entryCount += 1L;
					continue;
				}

				// Extract mode.
				if (isSymlink) {
					if (rejectSymlinks) {
						throw new ArchiveException("EUNSUPPORTED", "Symlink/hardlink entry rejected by policy: " + fullName);
					}
					if (entrySize > 0) {
						skipExact(tarIn, entrySize, ctx);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					continue;
				}

				if (!isDir && !isRegular) {
					if (entrySize > 0) {
						skipExact(tarIn, entrySize, ctx);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					continue;
				}

				ArchiveUtils.ResolvedExtractionTarget target = ArchiveUtils.validateAndResolveExtractionPath(
					fullName,
					canonicalDest,
					isDir
				);
				if (target.skipEmptyRoot) {
					if (entrySize > 0) {
						skipExact(tarIn, entrySize, ctx);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					continue;
				}

				long mtimeMs = (Double.isFinite(mtimeDouble) && mtimeDouble > 0 && mtimeDouble < 253402300800.0)
					? (long) (mtimeDouble * 1000.0)
					: 0L;

				long sourceBytesRead = gzipCompressed ? gzIn.getCompressedBytesConsumed() : countingIn.getBytesRead();
				if (isDir) {
					ArchiveUtils.createExtractionDirectory(target.file, canonicalDest);
					if (entrySize > 0) {
						skipExact(tarIn, entrySize, ctx);
					}
					if (padding > 0) {
						skipExact(tarIn, padding, ctx);
					}
					ArchiveUtils.setFileMtimeQuietly(target.file, mtimeMs);
					entryCount += 1L;
					ctx.reportProgress(target.normalizedEntryPath, entryCount, -1, sourceBytesRead, totalSourceBytes, false);
					continue;
				}

				boolean openedFile = false;
				boolean fileOk = false;
				try (FileOutputStream fos = ArchiveUtils.openSafeExtractionOutputStream(target.file, canonicalDest, overwrite);
					 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE)) {
					openedFile = true;
					long remaining = entrySize;
					while (remaining > 0) {
						ctx.checkCancelled();
						int chunk = (int) Math.min(copyBuf.length, remaining);
						readExact(tarIn, copyBuf, chunk);
						if (maxTotalBytes > 0 && chunk > (maxTotalBytes - totalBytesWritten)) {
							throw new ArchiveException("ELIMIT_EXCEEDED", "Extracted size exceeds maxTotalBytes (" + maxTotalBytes + ")");
						}
						bos.write(copyBuf, 0, chunk);
						remaining -= chunk;
						totalBytesWritten += chunk;
						long progressRead = gzipCompressed ? gzIn.getCompressedBytesConsumed() : countingIn.getBytesRead();
						ctx.reportProgress(target.normalizedEntryPath, entryCount, -1, progressRead, totalSourceBytes, false);
					}
					bos.flush();
					fileOk = true;
				} finally {
					if (!fileOk && openedFile) {
						ArchiveUtils.deleteQuietly(target.file);
					}
				}

				if (padding > 0) {
					skipExact(tarIn, padding, ctx);
				}

				ArchiveUtils.setFileMtimeQuietly(target.file, mtimeMs);
				entryCount += 1L;
				long progressRead = gzipCompressed ? gzIn.getCompressedBytesConsumed() : countingIn.getBytesRead();
				ctx.reportProgress(target.normalizedEntryPath, entryCount, -1, progressRead, totalSourceBytes, false);
			}

			if (gzipCompressed) {
				// Drain remaining gzip bytes so StrictGzipInputStream validates CRC-32, ISIZE, and trailing bytes.
				byte[] drain = new byte[4096];
				while (tarIn.read(drain) != -1) {
					ctx.checkCancelled();
				}
			}
		} catch (ArchiveException e) {
			throw e;
		} catch (ZipException | EOFException e) {
			throw new ArchiveException("ECORRUPT", "Corrupt or truncated TAR/GZIP stream: " + e.getMessage(), e);
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed reading TAR archive: " + e.getMessage(), e);
		}

		if (outStats != null) {
			outStats[0] = entryCount;
			outStats[1] = totalBytesWritten;
			outStats[2] = totalSourceBytes;
		}
	}

	private static int readExactOrEofAtStart(@NonNull InputStream in, @NonNull byte[] dst, int len) throws IOException {
		int total = 0;
		while (total < len) {
			int n = in.read(dst, total, len - total);
			if (n < 0) {
				return total == 0 ? 0 : -1;
			}
			total += n;
		}
		return 1;
	}

	private static void readExact(@NonNull InputStream in, @NonNull byte[] dst, int len) throws IOException, ArchiveException {
		int total = 0;
		while (total < len) {
			int n = in.read(dst, total, len - total);
			if (n < 0) {
				throw new ArchiveException("ECORRUPT", "Unexpected end of TAR stream");
			}
			total += n;
		}
	}

	private static void skipExact(@NonNull InputStream in, long count, @NonNull ArchiveTaskContext ctx)
		throws IOException, ArchiveException {
		byte[] scratch = new byte[16 * 1024];
		long remaining = count;
		while (remaining > 0) {
			ctx.checkCancelled();
			int toRead = (int) Math.min(scratch.length, remaining);
			int n = in.read(scratch, 0, toRead);
			if (n < 0) {
				throw new ArchiveException("ECORRUPT", "Unexpected end of TAR stream while skipping");
			}
			remaining -= n;
		}
	}

	private static boolean isAllZeroBlock(@NonNull byte[] block) {
		for (int i = 0; i < TAR_BLOCK_SIZE; i++) {
			if (block[i] != 0) {
				return false;
			}
		}
		return true;
	}

	private static boolean verifyChecksum(@NonNull byte[] block) {
		long stored;
		try {
			stored = parseTarNumber(block, 148, 8);
		} catch (ArchiveException e) {
			return false;
		}
		long unsignedSum = 0;
		long signedSum = 0;
		for (int i = 0; i < TAR_BLOCK_SIZE; i++) {
			if (i >= 148 && i < 156) {
				unsignedSum += ' ';
				signedSum += ' ';
			} else {
				unsignedSum += (block[i] & 0xFF);
				signedSum += block[i];
			}
		}
		return stored == unsignedSum || stored == signedSum;
	}

	private static long parseTarNumber(@NonNull byte[] buf, int offset, int len) throws ArchiveException {
		if ((buf[offset] & 0x80) != 0) {
			boolean negative = (buf[offset] & 0x40) != 0;
			long acc = negative ? -1L : 0L;
			acc = (acc << 7) | (buf[offset] & 0x7F);
			for (int i = 1; i < len; i++) {
				long topByte = acc >>> 56;
				if (negative ? (topByte != 0xFFL) : (topByte != 0L)) {
					throw new ArchiveException("ECORRUPT", "TAR base-256 field overflow");
				}
				acc = (acc << 8) | (buf[offset + i] & 0xFFL);
			}
			if ((negative && acc >= 0) || (!negative && acc < 0)) {
				throw new ArchiveException("ECORRUPT", "TAR base-256 field overflow");
			}
			return acc;
		}

		int i = offset;
		int end = offset + len;
		while (i < end && (buf[i] == ' ' || buf[i] == 0)) {
			i++;
		}
		if (i == end) {
			return 0L;
		}
		long val = 0L;
		while (i < end && buf[i] != 0 && buf[i] != ' ') {
			if (buf[i] < '0' || buf[i] > '7') {
				throw new ArchiveException("ECORRUPT", "Malformed TAR octal field");
			}
			if (val > (Long.MAX_VALUE >>> 3)) {
				throw new ArchiveException("ECORRUPT", "TAR octal field overflow");
			}
			val = (val << 3) | (buf[i] - '0');
			i++;
		}
		return val;
	}

	private static long parseTarNumberLenient(@NonNull byte[] buf, int offset, int len) {
		try {
			return parseTarNumber(buf, offset, len);
		} catch (ArchiveException e) {
			return 0L;
		}
	}

	@NonNull
	private static String extractNullTerminatedString(@NonNull byte[] buf, int offset, int maxLen) {
		int n = 0;
		while (n < maxLen && buf[offset + n] != 0) {
			n++;
		}
		return ArchiveUtils.decodeUtf8OrLatin1(buf, offset, n);
	}

	private static void parsePaxRecords(@NonNull byte[] data, @NonNull Map<String, String> outMap) {
		int pos = 0;
		int len = data.length;
		while (pos < len) {
			int spacePos = pos;
			while (spacePos < len && data[spacePos] != ' ') {
				if (data[spacePos] < '0' || data[spacePos] > '9') {
					return;
				}
				spacePos++;
			}
			if (spacePos == pos || spacePos >= len) {
				return;
			}
			int recLen;
			try {
				recLen = Integer.parseInt(new String(data, pos, spacePos - pos, StandardCharsets.US_ASCII));
			} catch (NumberFormatException e) {
				return;
			}
			int headerLen = (spacePos - pos) + 1;
			if (recLen <= headerLen || recLen > len - pos) {
				return;
			}
			int bodyStart = spacePos + 1;
			int bodyEnd = pos + recLen;
			if (bodyEnd > bodyStart && data[bodyEnd - 1] == '\n') {
				bodyEnd--;
			}
			int eqPos = -1;
			for (int i = bodyStart; i < bodyEnd; i++) {
				if (data[i] == '=') {
					eqPos = i;
					break;
				}
			}
			if (eqPos > bodyStart) {
				String key = new String(data, bodyStart, eqPos - bodyStart, StandardCharsets.UTF_8);
				String val = new String(data, eqPos + 1, bodyEnd - (eqPos + 1), StandardCharsets.UTF_8);
				if (outMap.size() < MAX_PAX_KEYS || outMap.containsKey(key)) {
					outMap.put(key, val);
				}
			}
			pos += recLen;
		}
	}

	private static void writePaxEntry(
		@NonNull OutputStream tarOut,
		@NonNull String archivePath,
		@NonNull byte[] pathUtf8,
		long fileSize,
		long mtimeSec,
		@NonNull byte[] zeroPad
	) throws IOException {
		StringBuilder pax = new StringBuilder();
		pax.append(formatPaxRecord("path", archivePath));
		if (fileSize > MAX_OCTAL_SIZE) {
			pax.append(formatPaxRecord("size", Long.toString(fileSize)));
		}
		if (mtimeSec < 0 || mtimeSec > MAX_OCTAL_SIZE) {
			pax.append(formatPaxRecord("mtime", Long.toString(mtimeSec)));
		}
		byte[] paxBytes = pax.toString().getBytes(StandardCharsets.UTF_8);
		String safePrefix = new String(ArchiveUtils.truncateUtf8Safe(pathUtf8, 80), StandardCharsets.UTF_8);
		String paxName = "PaxHeader/" + safePrefix;
		writeTarHeader(tarOut, paxName, (byte) 'x', paxBytes.length, mtimeSec, 0644);
		tarOut.write(paxBytes);
		writePadding(tarOut, paxBytes.length, zeroPad);
	}

	private static boolean needsPaxHeader(@NonNull String path, @NonNull byte[] pathUtf8, long fileSize, long mtimeSec) {
		if (pathUtf8.length > 100 || fileSize > MAX_OCTAL_SIZE || mtimeSec < 0 || mtimeSec > MAX_OCTAL_SIZE) {
			return true;
		}
		for (int i = 0; i < path.length(); i++) {
			if (path.charAt(i) >= 0x80) {
				return true;
			}
		}
		return false;
	}

	@NonNull
	private static String formatPaxRecord(@NonNull String key, @NonNull String value) {
		String suffix = " " + key + "=" + value + "\n";
		int suffixBytes = suffix.getBytes(StandardCharsets.UTF_8).length;
		int totalLen = suffixBytes + 1;
		while (true) {
			String lenStr = Integer.toString(totalLen);
			int candidate = lenStr.length() + suffixBytes;
			if (candidate == totalLen) {
				return lenStr + suffix;
			}
			totalLen = candidate;
		}
	}

	private static void writeOctal(@NonNull byte[] dst, int offset, int width, long value) {
		Arrays.fill(dst, offset, offset + width - 1, (byte) '0');
		dst[offset + width - 1] = 0;
		long v = value;
		for (int i = width - 2; i >= 0; i--) {
			dst[offset + i] = (byte) ('0' + (v & 7L));
			v >>>= 3;
		}
	}

	private static void writeTarHeader(
		@NonNull OutputStream out,
		@NonNull String name,
		byte typeFlag,
		long size,
		long mtimeSec,
		int mode
	) throws IOException {
		byte[] header = new byte[TAR_BLOCK_SIZE];
		byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
		byte[] baseBytes = nameBytes;
		byte[] prefixBytes = null;

		if (nameBytes.length > 100) {
			int split = name.lastIndexOf('/', 155);
			if (split > 0) {
				byte[] p = name.substring(0, split).getBytes(StandardCharsets.UTF_8);
				byte[] b = name.substring(split + 1).getBytes(StandardCharsets.UTF_8);
				if (p.length <= 155 && b.length <= 100) {
					prefixBytes = p;
					baseBytes = b;
				} else {
					baseBytes = ArchiveUtils.truncateUtf8Safe(nameBytes, 100);
				}
			} else {
				baseBytes = ArchiveUtils.truncateUtf8Safe(nameBytes, 100);
			}
		}

		System.arraycopy(baseBytes, 0, header, 0, Math.min(baseBytes.length, 100));
		writeOctal(header, 100, 8, mode);
		writeOctal(header, 108, 8, 0);
		writeOctal(header, 116, 8, 0);
		writeOctal(header, 124, 12, size <= MAX_OCTAL_SIZE ? size : 0L);
		long clampedMtime = (mtimeSec > 0 && mtimeSec <= MAX_OCTAL_SIZE) ? mtimeSec : 0L;
		writeOctal(header, 136, 12, clampedMtime);

		Arrays.fill(header, 148, 156, (byte) ' ');
		header[156] = typeFlag;

		header[257] = 'u';
		header[258] = 's';
		header[259] = 't';
		header[260] = 'a';
		header[261] = 'r';
		header[262] = 0;
		header[263] = '0';
		header[264] = '0';

		if (prefixBytes != null) {
			System.arraycopy(prefixBytes, 0, header, 345, Math.min(prefixBytes.length, 155));
		}

		long checksum = 0;
		for (int i = 0; i < TAR_BLOCK_SIZE; i++) {
			checksum += (header[i] & 0xFF);
		}
		writeOctal(header, 148, 7, checksum);
		header[155] = ' ';

		out.write(header);
	}

	private static void writePadding(@NonNull OutputStream out, long payloadSize, @NonNull byte[] zeroPad)
		throws IOException {
		int rem = (int) (payloadSize % TAR_BLOCK_SIZE);
		if (rem != 0) {
			out.write(zeroPad, 0, TAR_BLOCK_SIZE - rem);
		}
	}
}
