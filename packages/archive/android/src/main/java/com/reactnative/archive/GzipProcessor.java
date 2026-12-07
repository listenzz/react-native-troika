package com.reactnative.archive;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;

import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.CRC32;
import java.util.zip.DataFormatException;
import java.util.zip.GZIPOutputStream;
import java.util.zip.Inflater;
import java.util.zip.ZipException;

final class GzipProcessor {

	private GzipProcessor() {
	}

	static final class ConfigurableGZIPOutputStream extends GZIPOutputStream {
		ConfigurableGZIPOutputStream(@NonNull OutputStream out, int bufferSize, int level) throws IOException {
			super(out, bufferSize);
			this.def.setLevel(level);
		}
	}

	/**
	 * Strict RFC 1952 GZIP reader supporting single-member and concatenated multi-member streams.
	 * Unlike java.util.zip.GZIPInputStream, rejects trailing non-GZIP garbage and corrupt
	 * concatenated member headers with ZipException instead of silently truncating at EOF.
	 */
	static final class StrictGzipInputStream extends InputStream {
		private static final int FHCRC = 0x02;
		private static final int FEXTRA = 0x04;
		private static final int FNAME = 0x08;
		private static final int FCOMMENT = 0x10;
		private static final int FRESERVED = 0xE0;

		private final InputStream in;
		private final byte[] inBuf;
		private final byte[] singleByte = new byte[1];
		private final byte[] trailerBuf = new byte[8];
		private final Inflater inflater = new Inflater(true);
		private final CRC32 crc = new CRC32();

		private int inPos = 0;
		private int inLen = 0;
		private long totalReadFromStream = 0L;
		private long memberOutBytes = 0L;
		private boolean sawAnyMember = false;
		private boolean memberStarted = false;
		private boolean eof = false;
		private boolean closed = false;

		StrictGzipInputStream(@NonNull InputStream in, int bufferSize) {
			this.in = in;
			this.inBuf = new byte[Math.max(1024, bufferSize)];
		}

		long getCompressedBytesConsumed() {
			int remainingInInflater = memberStarted ? inflater.getRemaining() : 0;
			return Math.max(0L, totalReadFromStream - (inLen - inPos) - remainingInInflater);
		}

		private int readByteOrEof() throws IOException {
			if (inPos >= inLen) {
				int n = in.read(inBuf, 0, inBuf.length);
				if (n <= 0) {
					return -1;
				}
				inPos = 0;
				inLen = n;
				totalReadFromStream += n;
			}
			return inBuf[inPos++] & 0xFF;
		}

		private int readByteStrict() throws IOException {
			int b = readByteOrEof();
			if (b < 0) {
				throw new EOFException("Unexpected end of GZIP stream");
			}
			return b;
		}

		private void readExact(@NonNull byte[] dst, int off, int len) throws IOException {
			int done = 0;
			while (done < len) {
				if (inPos >= inLen) {
					int n = in.read(inBuf, 0, inBuf.length);
					if (n <= 0) {
						throw new EOFException("Unexpected end of GZIP stream");
					}
					inPos = 0;
					inLen = n;
					totalReadFromStream += n;
				}
				int copy = Math.min(len - done, inLen - inPos);
				System.arraycopy(inBuf, inPos, dst, off + done, copy);
				inPos += copy;
				done += copy;
			}
		}

		private boolean readMemberHeader(boolean firstMember) throws IOException {
			int id1 = readByteOrEof();
			if (id1 < 0) {
				if (firstMember) {
					throw new EOFException("GZIP stream is empty");
				}
				eof = true;
				return false;
			}
			int id2 = readByteOrEof();
			if (id1 != 0x1F || id2 != 0x8B) {
				throw new ZipException(
					firstMember ? "Not in GZIP format" : "Invalid trailing bytes after GZIP stream"
				);
			}

			int cm = readByteStrict();
			if (cm != 8) {
				throw new ZipException("Unsupported GZIP compression method: " + cm);
			}
			int flg = readByteStrict();
			if ((flg & FRESERVED) != 0) {
				throw new ZipException("Unsupported GZIP reserved flags");
			}

			byte[] fixedRest = new byte[6];
			readExact(fixedRest, 0, 6);

			boolean checkHeaderCrc = (flg & FHCRC) != 0;
			CRC32 headerCrc = null;
			if (checkHeaderCrc) {
				headerCrc = new CRC32();
				headerCrc.update(id1);
				headerCrc.update(id2);
				headerCrc.update(cm);
				headerCrc.update(flg);
				headerCrc.update(fixedRest, 0, 6);
			}

			if ((flg & FEXTRA) != 0) {
				int xlenLo = readByteStrict();
				int xlenHi = readByteStrict();
				int xlen = xlenLo | (xlenHi << 8);
				if (headerCrc != null) {
					headerCrc.update(xlenLo);
					headerCrc.update(xlenHi);
				}
				for (int i = 0; i < xlen; i++) {
					int b = readByteStrict();
					if (headerCrc != null) {
						headerCrc.update(b);
					}
				}
			}

			if ((flg & FNAME) != 0) {
				while (true) {
					int b = readByteStrict();
					if (headerCrc != null) {
						headerCrc.update(b);
					}
					if (b == 0) {
						break;
					}
				}
			}

			if ((flg & FCOMMENT) != 0) {
				while (true) {
					int b = readByteStrict();
					if (headerCrc != null) {
						headerCrc.update(b);
					}
					if (b == 0) {
						break;
					}
				}
			}

			if (checkHeaderCrc) {
				int crcLo = readByteStrict();
				int crcHi = readByteStrict();
				int expectedCrc16 = crcLo | (crcHi << 8);
				if ((headerCrc.getValue() & 0xFFFFL) != expectedCrc16) {
					throw new ZipException("Corrupt GZIP header CRC");
				}
			}

			inflater.reset();
			crc.reset();
			memberOutBytes = 0L;
			memberStarted = true;
			sawAnyMember = true;
			return true;
		}

		private void verifyMemberTrailer() throws IOException {
			readExact(trailerBuf, 0, 8);
			long expectedCrc = (trailerBuf[0] & 0xFFL)
				| ((trailerBuf[1] & 0xFFL) << 8)
				| ((trailerBuf[2] & 0xFFL) << 16)
				| ((trailerBuf[3] & 0xFFL) << 24);
			long expectedIsize = (trailerBuf[4] & 0xFFL)
				| ((trailerBuf[5] & 0xFFL) << 8)
				| ((trailerBuf[6] & 0xFFL) << 16)
				| ((trailerBuf[7] & 0xFFL) << 24);

			if (crc.getValue() != expectedCrc || (memberOutBytes & 0xFFFFFFFFL) != expectedIsize) {
				throw new ZipException("Corrupt GZIP trailer (CRC-32 or ISIZE mismatch)");
			}
		}

		@Override
		public int read() throws IOException {
			int n = read(singleByte, 0, 1);
			return n == -1 ? -1 : (singleByte[0] & 0xFF);
		}

		@Override
		public int read(byte[] b, int off, int len) throws IOException {
			if (closed) {
				throw new IOException("Stream closed");
			}
			if (len == 0) {
				return 0;
			}
			if (eof) {
				return -1;
			}

			while (true) {
				if (!memberStarted) {
					if (!readMemberHeader(!sawAnyMember)) {
						return -1;
					}
				}

				if (inflater.needsInput()) {
					if (inPos >= inLen) {
						int n = in.read(inBuf, 0, inBuf.length);
						if (n <= 0) {
							throw new EOFException("Unexpected end of GZIP stream");
						}
						inPos = 0;
						inLen = n;
						totalReadFromStream += n;
					}
					inflater.setInput(inBuf, inPos, inLen - inPos);
					inPos = inLen;
				}

				int produced;
				try {
					produced = inflater.inflate(b, off, len);
				} catch (DataFormatException e) {
					throw new ZipException("Corrupt GZIP deflate stream: " + e.getMessage());
				}

				if (produced > 0) {
					crc.update(b, off, produced);
					memberOutBytes += produced;
					return produced;
				}

				if (inflater.finished()) {
					inPos -= inflater.getRemaining();
					memberStarted = false;
					verifyMemberTrailer();
					continue;
				}

				if (inflater.needsDictionary()) {
					throw new ZipException("Unexpected preset dictionary in GZIP stream");
				}
			}
		}

		@Override
		public void close() throws IOException {
			if (closed) {
				return;
			}
			closed = true;
			try {
				inflater.end();
			} finally {
				in.close();
			}
		}
	}

	@NonNull
	static WritableMap gzip(
		@NonNull Context context,
		@Nullable String rawSource,
		@Nullable String rawDestination,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		ctx.checkCancelled();
		int level = ArchiveUtils.optInt(options, "level", 6);
		if (level < 1 || level > 9) {
			throw new ArchiveException("EINVAL", "GZIP compression level must be between 1 and 9");
		}
		boolean overwrite = ArchiveUtils.optBool(options, "overwrite", true);
		boolean createParents = ArchiveUtils.optBool(options, "createParentDirectories", true);
		boolean atomic = ArchiveUtils.optBool(options, "atomic", true);

		if (rawSource == null || rawSource.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
		}
		String destinationPath = ArchiveUtils.normalizeFilePath(rawDestination);
		File destination = new File(destinationPath);

		if (!ArchiveUtils.isContentUri(rawSource)) {
			File sourceFile = new File(ArchiveUtils.normalizeFilePath(rawSource));
			if (ArchiveUtils.pathsReferToSameFile(sourceFile, destination)) {
				throw new ArchiveException("EINVAL", "Source and destination cannot be the same file: " + sourceFile.getAbsolutePath());
			}
		}

		long totalBytes = ArchiveUtils.querySourceSize(context, rawSource);
		ArchiveUtils.validateDestinationForWrite(destination, overwrite, createParents);

		File writeFile = atomic ? ArchiveUtils.siblingTempFile(destination) : destination;
		long bytesRead = 0L;
		boolean openedWriteFile = false;
		boolean ok = false;

		try (InputStream in = ArchiveUtils.openReadableStream(context, rawSource)) {
			try (FileOutputStream fos = ArchiveUtils.openOutputFileForWrite(writeFile, atomic ? false : overwrite);
				 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE);
				 ConfigurableGZIPOutputStream gzOut = new ConfigurableGZIPOutputStream(bos, ArchiveUtils.STREAM_BUFFER_SIZE, level)) {
				openedWriteFile = true;

				byte[] buffer = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
				int n;
				while ((n = in.read(buffer)) != -1) {
					ctx.checkCancelled();
					if (n > 0) {
						gzOut.write(buffer, 0, n);
						bytesRead += n;
						ctx.reportProgress("", 0, 1, bytesRead, totalBytes, false);
					}
				}
				gzOut.finish();
				bos.flush();
				fos.getFD().sync();
				ok = true;
			}
		} catch (ArchiveException e) {
			throw e;
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed during gzip compression: " + e.getMessage(), e);
		} finally {
			if (!ok && openedWriteFile) {
				ArchiveUtils.deleteQuietly(writeFile);
			}
		}

		long bytesWritten = writeFile.length();
		if (atomic) {
			try {
				ArchiveUtils.atomicReplace(writeFile, destination, overwrite);
			} catch (ArchiveException e) {
				ArchiveUtils.deleteQuietly(writeFile);
				throw e;
			}
		}

		ctx.reportProgress("", 1, 1, bytesRead, totalBytes >= 0 ? totalBytes : bytesRead, true);

		WritableMap result = Arguments.createMap();
		result.putString("path", destinationPath);
		result.putDouble("bytesRead", (double) bytesRead);
		result.putDouble("bytesWritten", (double) bytesWritten);
		return result;
	}

	@NonNull
	static WritableMap gunzip(
		@NonNull Context context,
		@Nullable String rawSource,
		@Nullable String rawDestination,
		@Nullable ReadableMap options,
		@NonNull ArchiveTaskContext ctx
	) throws ArchiveException {
		ctx.checkCancelled();
		boolean overwrite = ArchiveUtils.optBool(options, "overwrite", true);
		boolean createParents = ArchiveUtils.optBool(options, "createParentDirectories", true);
		boolean atomic = ArchiveUtils.optBool(options, "atomic", true);
		long maxTotalBytes = ArchiveUtils.optLong(options, "maxTotalBytes", ArchiveUtils.DEFAULT_MAX_TOTAL_BYTES);
		if (maxTotalBytes < 0) {
			throw new ArchiveException("EINVAL", "maxTotalBytes must be non-negative");
		}

		if (rawSource == null || rawSource.trim().isEmpty()) {
			throw new ArchiveException("EINVAL", "Source path must be a non-empty string");
		}
		String destinationPath = ArchiveUtils.normalizeFilePath(rawDestination);
		File destination = new File(destinationPath);

		if (!ArchiveUtils.isContentUri(rawSource)) {
			File sourceFile = new File(ArchiveUtils.normalizeFilePath(rawSource));
			if (ArchiveUtils.pathsReferToSameFile(sourceFile, destination)) {
				throw new ArchiveException("EINVAL", "Source and destination cannot be the same file: " + sourceFile.getAbsolutePath());
			}
		}

		long totalCompressedBytes = ArchiveUtils.querySourceSize(context, rawSource);
		if (totalCompressedBytes == 0L) {
			throw new ArchiveException("ECORRUPT", "GZIP source file is empty");
		}
		ArchiveUtils.validateDestinationForWrite(destination, overwrite, createParents);

		File writeFile = atomic ? ArchiveUtils.siblingTempFile(destination) : destination;
		long bytesRead = 0L;
		long bytesWritten = 0L;
		boolean openedWriteFile = false;
		boolean ok = false;

		try (InputStream rawIn = ArchiveUtils.openReadableStream(context, rawSource);
			 StrictGzipInputStream gzIn = new StrictGzipInputStream(rawIn, ArchiveUtils.STREAM_BUFFER_SIZE)) {
			try (FileOutputStream fos = ArchiveUtils.openOutputFileForWrite(writeFile, atomic ? false : overwrite);
				 BufferedOutputStream bos = new BufferedOutputStream(fos, ArchiveUtils.STREAM_BUFFER_SIZE)) {
				openedWriteFile = true;

				byte[] buffer = new byte[ArchiveUtils.STREAM_BUFFER_SIZE];
				int n;
				while ((n = gzIn.read(buffer)) != -1) {
					ctx.checkCancelled();
					if (n > 0) {
						if (maxTotalBytes > 0 && n > (maxTotalBytes - bytesWritten)) {
							throw new ArchiveException(
								"ELIMIT_EXCEEDED",
								"Decompressed output exceeds maxTotalBytes (" + maxTotalBytes + ")"
							);
						}
						bos.write(buffer, 0, n);
						bytesWritten += n;
						bytesRead = gzIn.getCompressedBytesConsumed();
						ctx.reportProgress("", 0, 1, bytesRead, totalCompressedBytes, false);
					}
				}
				bytesRead = gzIn.getCompressedBytesConsumed();
				bos.flush();
				fos.getFD().sync();
				ok = true;
			}
		} catch (ArchiveException e) {
			throw e;
		} catch (ZipException | EOFException e) {
			throw new ArchiveException("ECORRUPT", "Corrupt or truncated GZIP stream: " + e.getMessage(), e);
		} catch (IOException e) {
			throw new ArchiveException("EIO", "Failed during gunzip decompression: " + e.getMessage(), e);
		} finally {
			if (!ok && openedWriteFile) {
				ArchiveUtils.deleteQuietly(writeFile);
			}
		}

		if (atomic) {
			try {
				ArchiveUtils.atomicReplace(writeFile, destination, overwrite);
			} catch (ArchiveException e) {
				ArchiveUtils.deleteQuietly(writeFile);
				throw e;
			}
		}

		long finalProgressBytes = totalCompressedBytes >= 0 ? totalCompressedBytes : bytesRead;
		ctx.reportProgress("", 1, 1, finalProgressBytes, finalProgressBytes, true);

		WritableMap result = Arguments.createMap();
		result.putString("path", destinationPath);
		result.putDouble("bytesRead", (double) bytesRead);
		result.putDouble("bytesWritten", (double) bytesWritten);
		return result;
	}
}
