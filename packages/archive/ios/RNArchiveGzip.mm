#import "RNArchiveGzip.h"

#import <errno.h>
#import <stdio.h>
#import <string.h>
#import <sys/stat.h>
#import <unistd.h>
#import <vector>
#import <zlib.h>

NSDictionary<NSString *, id> * _Nullable RNArchiveGzipFile(
	NSString *rawSource,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *source = RNArchiveNormalizePath(rawSource, error);
	if (source == nil) {
		return nil;
	}
	NSString *destination = RNArchiveNormalizePath(rawDestination, error);
	if (destination == nil) {
		return nil;
	}

	int64_t level = RNArchiveOptionInt64(options, @"level", 6);
	if (level < 1 || level > 9) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"GZIP compression level must be between 1 and 9");
		}
		return nil;
	}

	BOOL overwrite = RNArchiveOptionBool(options, @"overwrite", YES);
	BOOL createParents = RNArchiveOptionBool(options, @"createParentDirectories", YES);
	BOOL atomic = RNArchiveOptionBool(options, @"atomic", YES);

	struct stat st;
	if (stat(source.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(errNo == ENOENT ? @"ENOENT" : @"EIO", [NSString stringWithFormat:@"Source file not found: %@", source]);
		}
		return nil;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Source path is a directory (use tarGz for directories): %@", source]);
		}
		return nil;
	}
	int64_t totalBytes = (int64_t)st.st_size;

	if (RNArchivePathsReferToSameFile(source, destination)) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Source and destination cannot be the same file: %@", source]);
		}
		return nil;
	}

	if (!RNArchiveValidateDestinationForWrite(destination, overwrite, createParents, error)) {
		return nil;
	}

	NSString *writePath = atomic ? RNArchiveSiblingTempPath(destination) : destination;
	FILE *inFile = fopen(source.fileSystemRepresentation, "rb");
	if (inFile == NULL) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open source file (%s): %@", strerror(errNo), source]);
		}
		return nil;
	}

	FILE *outFile = RNArchiveOpenOutputFileForWrite(writePath, atomic ? NO : overwrite, error);
	if (outFile == NULL) {
		fclose(inFile);
		return nil;
	}

	z_stream zs;
	memset(&zs, 0, sizeof(zs));
	int zRet = deflateInit2(&zs, (int)level, Z_DEFLATED, MAX_WBITS + 16, 8, Z_DEFAULT_STRATEGY);
	if (zRet != Z_OK) {
		fclose(inFile);
		fclose(outFile);
		RNArchiveRemoveFileQuietly(writePath);
		if (error) {
			*error = RNArchiveMakeError(@"EIO", @"Failed to initialize GZIP compressor");
		}
		return nil;
	}

	std::vector<uint8_t> inBuf(RNArchiveStreamBufferSize);
	std::vector<uint8_t> outBuf(RNArchiveStreamBufferSize);
	int64_t bytesRead = 0;
	int64_t bytesWritten = 0;
	BOOL ok = YES;

	while (ok) {
		if (![ctx checkCancelled:error]) {
			ok = NO;
			break;
		}

		size_t nRead = fread(inBuf.data(), 1, inBuf.size(), inFile);
		if (ferror(inFile)) {
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Error reading source file during gzip");
			}
			ok = NO;
			break;
		}

		bytesRead += (int64_t)nRead;
		BOOL isEOF = feof(inFile) != 0;
		int flush = isEOF ? Z_FINISH : Z_NO_FLUSH;

		zs.next_in = inBuf.data();
		zs.avail_in = (uInt)nRead;

		do {
			zs.next_out = outBuf.data();
			zs.avail_out = (uInt)outBuf.size();
			zRet = deflate(&zs, flush);
			if (zRet == Z_STREAM_ERROR) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"GZIP deflate stream error");
				}
				ok = NO;
				break;
			}
			size_t produced = outBuf.size() - zs.avail_out;
			if (produced > 0) {
				if (fwrite(outBuf.data(), 1, produced, outFile) != produced) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error writing output file during gzip");
					}
					ok = NO;
					break;
				}
				bytesWritten += (int64_t)produced;
			}
		} while ((zs.avail_out == 0 || (flush == Z_FINISH && zRet == Z_OK)) && ok);

		if (!ok) {
			break;
		}

		[ctx reportProgressForEntry:@""
				   processedEntries:isEOF ? 1 : 0
					   totalEntries:1
					 processedBytes:bytesRead
						 totalBytes:totalBytes
							  force:NO];

		if (isEOF) {
			if (zRet != Z_STREAM_END) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed to finalize GZIP stream");
				}
				ok = NO;
			}
			break;
		}
	}

	deflateEnd(&zs);
	fclose(inFile);

	if (ok) {
		if (fflush(outFile) != 0 || fsync(fileno(outFile)) != 0) {
			ok = NO;
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to flush GZIP output file");
			}
		}
	}
	fclose(outFile);

	if (!ok) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	if (atomic && !RNArchiveAtomicReplace(writePath, destination, overwrite, error)) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	[ctx reportProgressForEntry:@""
			   processedEntries:1
				   totalEntries:1
				 processedBytes:bytesRead
					 totalBytes:totalBytes
						  force:YES];

	return @{
		@"path": destination,
		@"bytesRead": @((double)bytesRead),
		@"bytesWritten": @((double)bytesWritten),
	};
}

NSDictionary<NSString *, id> * _Nullable RNArchiveGunzipFile(
	NSString *rawSource,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
) {
	NSString *source = RNArchiveNormalizePath(rawSource, error);
	if (source == nil) {
		return nil;
	}
	NSString *destination = RNArchiveNormalizePath(rawDestination, error);
	if (destination == nil) {
		return nil;
	}

	BOOL overwrite = RNArchiveOptionBool(options, @"overwrite", YES);
	BOOL createParents = RNArchiveOptionBool(options, @"createParentDirectories", YES);
	BOOL atomic = RNArchiveOptionBool(options, @"atomic", YES);
	int64_t maxTotalBytes = RNArchiveOptionInt64(options, @"maxTotalBytes", 1024LL * 1024LL * 1024LL);
	if (maxTotalBytes < 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"maxTotalBytes must be non-negative");
		}
		return nil;
	}

	struct stat st;
	if (stat(source.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(errNo == ENOENT ? @"ENOENT" : @"EIO", [NSString stringWithFormat:@"Source file not found: %@", source]);
		}
		return nil;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Source path is a directory: %@", source]);
		}
		return nil;
	}
	int64_t totalCompressedBytes = (int64_t)st.st_size;
	if (totalCompressedBytes == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"ECORRUPT", @"GZIP source file is empty");
		}
		return nil;
	}

	if (RNArchivePathsReferToSameFile(source, destination)) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Source and destination cannot be the same file: %@", source]);
		}
		return nil;
	}

	if (!RNArchiveValidateDestinationForWrite(destination, overwrite, createParents, error)) {
		return nil;
	}

	NSString *writePath = atomic ? RNArchiveSiblingTempPath(destination) : destination;
	FILE *inFile = fopen(source.fileSystemRepresentation, "rb");
	if (inFile == NULL) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open source file (%s): %@", strerror(errNo), source]);
		}
		return nil;
	}

	FILE *outFile = RNArchiveOpenOutputFileForWrite(writePath, atomic ? NO : overwrite, error);
	if (outFile == NULL) {
		fclose(inFile);
		return nil;
	}

	z_stream zs;
	memset(&zs, 0, sizeof(zs));
	int zRet = inflateInit2(&zs, MAX_WBITS + 16);
	if (zRet != Z_OK) {
		fclose(inFile);
		fclose(outFile);
		RNArchiveRemoveFileQuietly(writePath);
		if (error) {
			*error = RNArchiveMakeError(@"EIO", @"Failed to initialize GZIP decompressor");
		}
		return nil;
	}

	std::vector<uint8_t> inBuf(RNArchiveStreamBufferSize);
	std::vector<uint8_t> outBuf(RNArchiveStreamBufferSize);
	int64_t bytesRead = 0;
	int64_t bytesWritten = 0;
	BOOL ok = YES;
	BOOL sawStreamEnd = NO;

	while (ok) {
		if (![ctx checkCancelled:error]) {
			ok = NO;
			break;
		}

		if (zs.avail_in == 0) {
			size_t nRead = fread(inBuf.data(), 1, inBuf.size(), inFile);
			if (ferror(inFile)) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Error reading GZIP source file");
				}
				ok = NO;
				break;
			}
			if (nRead == 0) {
				if (!sawStreamEnd) {
					if (error) {
						*error = RNArchiveMakeError(@"ECORRUPT", @"Unexpected end of GZIP stream");
					}
					ok = NO;
				}
				break;
			}
			bytesRead += (int64_t)nRead;
			zs.next_in = inBuf.data();
			zs.avail_in = (uInt)nRead;
		}

		// If previous member ended, verify concatenated member starts cleanly and reset inflate.
		if (sawStreamEnd) {
			if (zs.avail_in == 1) {
				uint8_t firstByte = zs.next_in[0];
				inBuf[0] = firstByte;
				size_t extra = fread(inBuf.data() + 1, 1, inBuf.size() - 1, inFile);
				if (ferror(inFile)) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error reading GZIP source file");
					}
					ok = NO;
					break;
				}
				bytesRead += (int64_t)extra;
				zs.next_in = inBuf.data();
				zs.avail_in = (uInt)(1 + extra);
			}
			if (zs.avail_in < 2 || zs.next_in[0] != 0x1F || zs.next_in[1] != 0x8B) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", @"Invalid trailing bytes after GZIP stream");
				}
				ok = NO;
				break;
			}
			if (inflateReset(&zs) != Z_OK) {
				if (error) {
					*error = RNArchiveMakeError(@"EIO", @"Failed to reset GZIP decompressor for concatenated member");
				}
				ok = NO;
				break;
			}
			sawStreamEnd = NO;
		}

		do {
			if (![ctx checkCancelled:error]) {
				ok = NO;
				break;
			}

			zs.next_out = outBuf.data();
			zs.avail_out = (uInt)outBuf.size();
			zRet = inflate(&zs, Z_NO_FLUSH);

			if (zRet != Z_OK && zRet != Z_STREAM_END && zRet != Z_BUF_ERROR) {
				if (error) {
					*error = RNArchiveMakeError(@"ECORRUPT", [NSString stringWithFormat:@"Corrupt GZIP stream (zlib error %d)", zRet]);
				}
				ok = NO;
				break;
			}

			size_t produced = outBuf.size() - zs.avail_out;
			if (produced > 0) {
				if (maxTotalBytes > 0 && (int64_t)produced > (maxTotalBytes - bytesWritten)) {
					if (error) {
						*error = RNArchiveMakeError(@"ELIMIT_EXCEEDED", [NSString stringWithFormat:@"Decompressed output exceeds maxTotalBytes (%lld)", maxTotalBytes]);
					}
					ok = NO;
					break;
				}
				if (fwrite(outBuf.data(), 1, produced, outFile) != produced) {
					if (error) {
						*error = RNArchiveMakeError(@"EIO", @"Error writing decompressed GZIP output");
					}
					ok = NO;
					break;
				}
				bytesWritten += (int64_t)produced;
			}

			if (zRet == Z_STREAM_END) {
				sawStreamEnd = YES;
				break;
			}
		} while (zs.avail_out == 0 && ok);

		if (!ok) {
			break;
		}

		[ctx reportProgressForEntry:@""
				   processedEntries:0
					   totalEntries:1
					 processedBytes:bytesRead - (int64_t)zs.avail_in
						 totalBytes:totalCompressedBytes
							  force:NO];
	}

	inflateEnd(&zs);
	fclose(inFile);

	if (ok) {
		if (fflush(outFile) != 0 || fsync(fileno(outFile)) != 0) {
			ok = NO;
			if (error) {
				*error = RNArchiveMakeError(@"EIO", @"Failed to flush gunzip output file");
			}
		}
	}
	fclose(outFile);

	if (!ok) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	if (atomic && !RNArchiveAtomicReplace(writePath, destination, overwrite, error)) {
		RNArchiveRemoveFileQuietly(writePath);
		return nil;
	}

	[ctx reportProgressForEntry:@""
			   processedEntries:1
				   totalEntries:1
				 processedBytes:totalCompressedBytes
					 totalBytes:totalCompressedBytes
						  force:YES];

	return @{
		@"path": destination,
		@"bytesRead": @((double)bytesRead),
		@"bytesWritten": @((double)bytesWritten),
	};
}
