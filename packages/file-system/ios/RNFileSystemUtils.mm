#import "RNFileSystemUtils.h"

#import <CommonCrypto/CommonDigest.h>
#import <errno.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <time.h>
#import <unistd.h>

NSString * const RNFileSystemErrorDomain = @"com.sdcx.filesystem";

static NSString * const kRNFileSystemErrorCodeKey = @"RNFileSystemErrorCode";
static const NSUInteger kRNFileSystemStreamBufferSize = 64 * 1024;

NSError *RNFileSystemMakeError(NSString *code, NSString *message) {
	return [NSError errorWithDomain:RNFileSystemErrorDomain
							   code:1
						   userInfo:@{
							   NSLocalizedDescriptionKey: message ?: code,
							   kRNFileSystemErrorCodeKey: code,
						   }];
}

NSString *RNFileSystemErrorCodeFromNSError(NSError *error) {
	if (error == nil) {
		return @"EIO";
	}
	NSString *explicitCode = error.userInfo[kRNFileSystemErrorCodeKey];
	if ([explicitCode isKindOfClass:[NSString class]] && explicitCode.length > 0) {
		return explicitCode;
	}
	if ([error.domain isEqualToString:NSCocoaErrorDomain]) {
		switch (error.code) {
			case NSFileNoSuchFileError:
			case NSFileReadNoSuchFileError:
				return @"ENOENT";
			case NSFileWriteFileExistsError:
				return @"EEXIST";
			default:
				break;
		}
	}
	if ([error.domain isEqualToString:NSPOSIXErrorDomain]) {
		switch (error.code) {
			case ENOENT:
				return @"ENOENT";
			case EEXIST:
				return @"EEXIST";
			case EISDIR:
				return @"EISDIR";
			case ENOTDIR:
				return @"ENOTDIR";
			case EINVAL:
				return @"EINVAL";
			default:
				break;
		}
	}
	if ([error.domain isEqualToString:NSURLErrorDomain]) {
		if (error.code == NSURLErrorCancelled) {
			return @"ECANCELLED";
		}
		if (error.code == NSURLErrorTimedOut) {
			return @"ETIMEOUT";
		}
		return @"ENETWORK";
	}
	NSError *underlying = error.userInfo[NSUnderlyingErrorKey];
	if ([underlying isKindOfClass:[NSError class]] && underlying != error) {
		return RNFileSystemErrorCodeFromNSError(underlying);
	}
	return @"EIO";
}

uint64_t RNFileSystemMonotonicMs(void) {
	return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1000000ULL;
}

BOOL RNFileSystemOptionBool(NSDictionary *options, NSString *key, BOOL defaultValue) {
	id value = options[key];
	if ([value isKindOfClass:[NSNumber class]]) {
		return [value boolValue];
	}
	return defaultValue;
}

double RNFileSystemOptionDouble(NSDictionary *options, NSString *key, double defaultValue) {
	id value = options[key];
	if ([value isKindOfClass:[NSNumber class]]) {
		return [value doubleValue];
	}
	return defaultValue;
}

NSString *RNFileSystemOptionString(NSDictionary *options, NSString *key, NSString *defaultValue) {
	id value = options[key];
	if ([value isKindOfClass:[NSString class]]) {
		return (NSString *)value;
	}
	return defaultValue;
}

BOOL RNFileSystemValidateHttpURL(NSString *urlString, NSURL * _Nullable * _Nullable outURL, NSError **error) {
	if (![urlString isKindOfClass:[NSString class]] || urlString.length == 0) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", @"URL must be a non-empty http(s) URL");
		}
		return NO;
	}
	NSURL *url = [NSURL URLWithString:urlString];
	NSString *scheme = [url.scheme lowercaseString];
	if (url == nil || url.host.length == 0 || (![scheme isEqualToString:@"http"] && ![scheme isEqualToString:@"https"])) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid HTTP(S) URL: %@", urlString]);
		}
		return NO;
	}
	if (outURL != NULL) {
		*outURL = url;
	}
	return YES;
}

NSString *RNFileSystemTrimTrailingSlash(NSString *path) {
	if (path.length <= 1) {
		return path ?: @"";
	}
	NSString *result = path;
	while (result.length > 1 && [result hasSuffix:@"/"]) {
		result = [result substringToIndex:result.length - 1];
	}
	return result;
}

NSString * _Nullable RNFileSystemNormalizePath(NSString *rawPath, NSError **error) {
	if (![rawPath isKindOfClass:[NSString class]] || rawPath.length == 0) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", @"Path must be a non-empty string");
		}
		return nil;
	}

	NSString *resolved = rawPath;
	if ([rawPath hasPrefix:@"file://"]) {
		NSString *stripped = [rawPath substringFromIndex:7];
		if ([stripped hasPrefix:@"localhost/"]) {
			stripped = [stripped substringFromIndex:9];
		}
		NSString *decoded = [stripped stringByRemovingPercentEncoding];
		resolved = decoded ?: stripped;
	}

	if (resolved.length == 0) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", @"Resolved path is empty");
		}
		return nil;
	}

	return RNFileSystemTrimTrailingSlash(resolved);
}

BOOL RNFileSystemIsExistingDirectory(NSString *path) {
	if (path.length == 0) {
		return NO;
	}
	BOOL isDir = NO;
	return [[NSFileManager defaultManager] fileExistsAtPath:path isDirectory:&isDir] && isDir;
}

BOOL RNFileSystemPathIsInsideOrEqual(NSString *parentPath, NSString *candidatePath) {
	NSString *stdParent = RNFileSystemTrimTrailingSlash([parentPath stringByStandardizingPath]);
	NSString *stdCandidate = RNFileSystemTrimTrailingSlash([candidatePath stringByStandardizingPath]);
	if ([stdCandidate isEqualToString:stdParent]) {
		return YES;
	}
	if ([stdParent isEqualToString:@"/"]) {
		return [stdCandidate hasPrefix:@"/"];
	}
	return [stdCandidate hasPrefix:[stdParent stringByAppendingString:@"/"]];
}

int64_t RNFileSystemFileSize(NSString *path) {
	if (path.length == 0) {
		return 0;
	}
	struct stat st;
	if (stat(path.fileSystemRepresentation, &st) != 0) {
		return 0;
	}
	return st.st_size > 0 ? (int64_t)st.st_size : 0;
}

int64_t RNFileSystemParseContentRangeTotal(NSString * _Nullable contentRangeHeader) {
	if (![contentRangeHeader isKindOfClass:[NSString class]] || contentRangeHeader.length == 0) {
		return -1;
	}
	NSRange slash = [contentRangeHeader rangeOfString:@"/" options:NSBackwardsSearch];
	if (slash.location == NSNotFound || slash.location + 1 >= contentRangeHeader.length) {
		return -1;
	}
	NSString *totalStr = [[contentRangeHeader substringFromIndex:slash.location + 1]
		stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (totalStr.length == 0 || [totalStr isEqualToString:@"*"]) {
		return -1;
	}
	long long value = strtoll(totalStr.UTF8String, NULL, 10);
	return value > 0 ? (int64_t)value : -1;
}

BOOL RNFileSystemEnsureParentDirectory(NSString *filePath, NSError **error) {
	NSString *parentDir = [filePath stringByDeletingLastPathComponent];
	if (parentDir.length == 0 || [parentDir isEqualToString:@"/"]) {
		return YES;
	}
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if ([fm fileExistsAtPath:parentDir isDirectory:&isDir]) {
		if (!isDir) {
			if (error) {
				*error = RNFileSystemMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Parent path is not a directory: %@", parentDir]);
			}
			return NO;
		}
		return YES;
	}
	return [fm createDirectoryAtPath:parentDir
		 withIntermediateDirectories:YES
						  attributes:nil
							   error:error];
}

NSString *RNFileSystemSiblingTempPath(NSString *targetPath, NSString *suffix) {
	NSString *parentDir = [targetPath stringByDeletingLastPathComponent];
	NSString *baseName = [targetPath lastPathComponent];
	NSString *token = [[NSUUID UUID] UUIDString];
	NSString *tempName = [NSString stringWithFormat:@".%@.%@.%@", baseName, token, suffix ?: @"tmp"];
	return [parentDir stringByAppendingPathComponent:tempName];
}

BOOL RNFileSystemWriteDataWithSync(NSData *data, NSString *filePath, NSError **error) {
	const char *cPath = filePath.fileSystemRepresentation;
	int fd = open(cPath, O_WRONLY | O_CREAT | O_TRUNC, 0644);
	if (fd < 0) {
		int err = errno;
		if (error) {
			*error = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
				NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed to open file for writing (%s): %@", strerror(err), filePath],
			}];
		}
		return NO;
	}

	const uint8_t *bytes = (const uint8_t *)data.bytes;
	NSUInteger remaining = data.length;
	NSUInteger offset = 0;
	while (remaining > 0) {
		ssize_t written = write(fd, bytes + offset, remaining);
		if (written < 0) {
			if (errno == EINTR) {
				continue;
			}
			int err = errno;
			close(fd);
			if (error) {
				*error = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
					NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed writing file (%s): %@", strerror(err), filePath],
				}];
			}
			return NO;
		}
		offset += (NSUInteger)written;
		remaining -= (NSUInteger)written;
	}

	fsync(fd);
	if (close(fd) != 0) {
		int err = errno;
		if (error) {
			*error = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
				NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed closing file (%s): %@", strerror(err), filePath],
			}];
		}
		return NO;
	}
	return YES;
}

BOOL RNFileSystemAtomicReplace(NSString *tempPath, NSString *destinationPath, BOOL overwrite, NSError **error) {
	NSFileManager *fm = [NSFileManager defaultManager];
	NSDictionary<NSFileAttributeKey, id> *srcAttrs = [fm attributesOfItemAtPath:tempPath error:error];
	if (srcAttrs == nil) {
		return NO;
	}
	BOOL srcIsDir = [srcAttrs[NSFileType] isEqualToString:NSFileTypeDirectory];

	NSDictionary<NSFileAttributeKey, id> *destAttrs = [fm attributesOfItemAtPath:destinationPath error:nil];
	BOOL destExists = (destAttrs != nil);
	BOOL destIsDir = destExists && [destAttrs[NSFileType] isEqualToString:NSFileTypeDirectory];

	if (destExists && !overwrite) {
		if (error) {
			*error = RNFileSystemMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination already exists: %@", destinationPath]);
		}
		return NO;
	}
	if (!srcIsDir && destIsDir) {
		if (error) {
			*error = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destinationPath]);
		}
		return NO;
	}
	if (srcIsDir && destExists && !destIsDir) {
		if (error) {
			*error = RNFileSystemMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Destination is not a directory: %@", destinationPath]);
		}
		return NO;
	}
	if (srcIsDir && (RNFileSystemPathIsInsideOrEqual(tempPath, destinationPath)
					 || (destExists && RNFileSystemPathIsInsideOrEqual(destinationPath, tempPath)))) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Cannot replace overlapping directories: %@ -> %@", tempPath, destinationPath]);
		}
		return NO;
	}

	NSURL *tempURL = [NSURL fileURLWithPath:tempPath];
	NSURL *destURL = [NSURL fileURLWithPath:destinationPath];

	if (!destExists) {
		return [fm moveItemAtURL:tempURL toURL:destURL error:error];
	}

	if (!destIsDir) {
		NSError *replaceError = nil;
		NSURL *resultingURL = nil;
		BOOL replaced = [fm replaceItemAtURL:destURL
							   withItemAtURL:tempURL
							  backupItemName:nil
									 options:0
							resultingItemURL:&resultingURL
									   error:&replaceError];
		if (replaced) {
			return YES;
		}
		// Fallback when replaceItemAtURL fails across volumes or edge attributes.
		NSError *removeError = nil;
		if (![fm removeItemAtURL:destURL error:&removeError]) {
			if (error) {
				*error = replaceError ?: removeError;
			}
			return NO;
		}
		return [fm moveItemAtURL:tempURL toURL:destURL error:error];
	}

	NSError *removeError = nil;
	if (![fm removeItemAtURL:destURL error:&removeError]) {
		if (error) {
			*error = removeError;
		}
		return NO;
	}
	return [fm moveItemAtURL:tempURL toURL:destURL error:error];
}

static NSDictionary<NSString *, id> *RNFileSystemStatDictFromStruct(NSString *path, const struct stat *st) {
	BOOL isDirectory = S_ISDIR(st->st_mode);
	BOOL isFile = S_ISREG(st->st_mode);
	NSString *typeString = isDirectory ? @"directory" : (isFile ? @"file" : @"other");
	unsigned long long size = isDirectory ? 0ULL : (st->st_size > 0 ? (unsigned long long)st->st_size : 0ULL);
	double mtimeMs = (double)st->st_mtimespec.tv_sec * 1000.0 + floor((double)st->st_mtimespec.tv_nsec / 1000000.0);

	return @{
		@"name": [path lastPathComponent] ?: @"",
		@"path": path,
		@"size": @((double)size),
		@"mtime": @(mtimeMs),
		@"type": typeString,
		@"isFile": @(isFile),
		@"isDirectory": @(isDirectory),
	};
}

NSDictionary<NSString *, id> * _Nullable RNFileSystemBuildStatDictionary(NSString *path, NSError **error) {
	struct stat st;
	if (stat(path.fileSystemRepresentation, &st) != 0) {
		int err = errno;
		if (error) {
			*error = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
				NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed to stat path (%s): %@", strerror(err), path],
			}];
		}
		return nil;
	}
	return RNFileSystemStatDictFromStruct(path, &st);
}

NSDictionary<NSString *, id> * _Nullable RNFileSystemBuildDirEntryStatDictionary(NSString *path) {
	struct stat st;
	if (stat(path.fileSystemRepresentation, &st) == 0) {
		return RNFileSystemStatDictFromStruct(path, &st);
	}
	if (lstat(path.fileSystemRepresentation, &st) == 0) {
		// Broken symlink inside directory: report as 'other' with size 0 to match Android.
		double mtimeMs = (double)st.st_mtimespec.tv_sec * 1000.0 + floor((double)st.st_mtimespec.tv_nsec / 1000000.0);
		return @{
			@"name": [path lastPathComponent] ?: @"",
			@"path": path,
			@"size": @(0.0),
			@"mtime": @(mtimeMs),
			@"type": @"other",
			@"isFile": @NO,
			@"isDirectory": @NO,
		};
	}
	return nil;
}

static NSString *RNFileSystemHexStringFromBytes(const unsigned char *bytes, NSUInteger length) {
	NSMutableString *hex = [NSMutableString stringWithCapacity:length * 2];
	for (NSUInteger i = 0; i < length; i++) {
		[hex appendFormat:@"%02x", bytes[i]];
	}
	return [hex copy];
}

NSString * _Nullable RNFileSystemHashFile(NSString *path, NSString *algorithm, NSError **error) {
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if (![fm fileExistsAtPath:path isDirectory:&isDir]) {
		if (error) {
			*error = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"File does not exist: %@", path]);
		}
		return nil;
	}
	if (isDir) {
		if (error) {
			*error = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", path]);
		}
		return nil;
	}

	NSString *algo = [[algorithm lowercaseString] stringByReplacingOccurrencesOfString:@"-" withString:@""];
	enum { kHashMD5, kHashSHA1, kHashSHA256, kHashSHA512 } kind;
	if ([algo isEqualToString:@"md5"]) {
		kind = kHashMD5;
	} else if ([algo isEqualToString:@"sha1"]) {
		kind = kHashSHA1;
	} else if ([algo isEqualToString:@"sha256"]) {
		kind = kHashSHA256;
	} else if ([algo isEqualToString:@"sha512"]) {
		kind = kHashSHA512;
	} else {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported hash algorithm: %@", algorithm]);
		}
		return nil;
	}

	NSInputStream *stream = [NSInputStream inputStreamWithFileAtPath:path];
	if (stream == nil) {
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open stream for: %@", path]);
		}
		return nil;
	}

	[stream open];
	if (stream.streamStatus == NSStreamStatusError) {
		if (error) {
			*error = stream.streamError ?: RNFileSystemMakeError(@"EIO", @"Failed to open file stream");
		}
		[stream close];
		return nil;
	}

	uint8_t *buffer = (uint8_t *)malloc(kRNFileSystemStreamBufferSize);
	if (buffer == NULL) {
		[stream close];
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", @"Out of memory allocating hash buffer");
		}
		return nil;
	}

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	CC_MD5_CTX md5Ctx;
	CC_SHA1_CTX sha1Ctx;
	CC_SHA256_CTX sha256Ctx;
	CC_SHA512_CTX sha512Ctx;

	switch (kind) {
		case kHashMD5:
			CC_MD5_Init(&md5Ctx);
			break;
		case kHashSHA1:
			CC_SHA1_Init(&sha1Ctx);
			break;
		case kHashSHA256:
			CC_SHA256_Init(&sha256Ctx);
			break;
		case kHashSHA512:
			CC_SHA512_Init(&sha512Ctx);
			break;
	}

	BOOL failed = NO;
	while (YES) {
		NSInteger bytesRead = [stream read:buffer maxLength:kRNFileSystemStreamBufferSize];
		if (bytesRead < 0) {
			failed = YES;
			if (error) {
				*error = stream.streamError ?: RNFileSystemMakeError(@"EIO", @"Stream read failed while hashing");
			}
			break;
		}
		if (bytesRead == 0) {
			break;
		}
		switch (kind) {
			case kHashMD5:
				CC_MD5_Update(&md5Ctx, buffer, (CC_LONG)bytesRead);
				break;
			case kHashSHA1:
				CC_SHA1_Update(&sha1Ctx, buffer, (CC_LONG)bytesRead);
				break;
			case kHashSHA256:
				CC_SHA256_Update(&sha256Ctx, buffer, (CC_LONG)bytesRead);
				break;
			case kHashSHA512:
				CC_SHA512_Update(&sha512Ctx, buffer, (CC_LONG)bytesRead);
				break;
		}
	}

	free(buffer);
	[stream close];

	if (failed) {
		return nil;
	}

	switch (kind) {
		case kHashMD5: {
			unsigned char digest[CC_MD5_DIGEST_LENGTH];
			CC_MD5_Final(digest, &md5Ctx);
			return RNFileSystemHexStringFromBytes(digest, CC_MD5_DIGEST_LENGTH);
		}
		case kHashSHA1: {
			unsigned char digest[CC_SHA1_DIGEST_LENGTH];
			CC_SHA1_Final(digest, &sha1Ctx);
			return RNFileSystemHexStringFromBytes(digest, CC_SHA1_DIGEST_LENGTH);
		}
		case kHashSHA256: {
			unsigned char digest[CC_SHA256_DIGEST_LENGTH];
			CC_SHA256_Final(digest, &sha256Ctx);
			return RNFileSystemHexStringFromBytes(digest, CC_SHA256_DIGEST_LENGTH);
		}
		case kHashSHA512: {
			unsigned char digest[CC_SHA512_DIGEST_LENGTH];
			CC_SHA512_Final(digest, &sha512Ctx);
			return RNFileSystemHexStringFromBytes(digest, CC_SHA512_DIGEST_LENGTH);
		}
	}
#pragma clang diagnostic pop
}

NSNumber * _Nullable RNFileSystemConcatFiles(NSArray<NSString *> *sources,
											 NSString *destination,
											 NSString *separator,
											 BOOL overwrite,
											 BOOL createParentDirectories,
											 NSError **error) {
	NSString *destPath = RNFileSystemNormalizePath(destination, error);
	if (destPath == nil) {
		return nil;
	}

	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL destIsDir = NO;
	BOOL destExists = [fm fileExistsAtPath:destPath isDirectory:&destIsDir];
	if (destExists && destIsDir) {
		if (error) {
			*error = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destPath]);
		}
		return nil;
	}
	if (!overwrite && destExists) {
		if (error) {
			*error = RNFileSystemMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination already exists: %@", destPath]);
		}
		return nil;
	}

	NSMutableArray<NSString *> *normalizedSources = [NSMutableArray arrayWithCapacity:sources.count];
	for (NSString *rawSource in sources) {
		NSString *srcPath = RNFileSystemNormalizePath(rawSource, error);
		if (srcPath == nil) {
			return nil;
		}
		BOOL isDir = NO;
		if (![fm fileExistsAtPath:srcPath isDirectory:&isDir]) {
			if (error) {
				*error = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"Source file does not exist: %@", srcPath]);
			}
			return nil;
		}
		if (isDir) {
			if (error) {
				*error = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Source path is a directory: %@", srcPath]);
			}
			return nil;
		}
		[normalizedSources addObject:srcPath];
	}

	if (createParentDirectories && !RNFileSystemEnsureParentDirectory(destPath, error)) {
		return nil;
	}

	NSString *tempPath = RNFileSystemSiblingTempPath(destPath, @"concat");
	if (![fm createFileAtPath:tempPath contents:nil attributes:nil]) {
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", [NSString stringWithFormat:@"Failed to create temp file: %@", tempPath]);
		}
		return nil;
	}

	NSFileHandle *outHandle = [NSFileHandle fileHandleForWritingAtPath:tempPath];
	if (outHandle == nil) {
		[fm removeItemAtPath:tempPath error:nil];
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", @"Failed to open temp output file");
		}
		return nil;
	}

	NSData *sepData = separator.length > 0 ? [separator dataUsingEncoding:NSUTF8StringEncoding] : nil;
	uint8_t *buffer = (uint8_t *)malloc(kRNFileSystemStreamBufferSize);
	if (buffer == NULL) {
		[outHandle closeAndReturnError:nil];
		[fm removeItemAtPath:tempPath error:nil];
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", @"Out of memory allocating concat buffer");
		}
		return nil;
	}

	unsigned long long totalWritten = 0;
	BOOL ok = YES;
	NSError *ioError = nil;

	for (NSUInteger i = 0; i < normalizedSources.count && ok; i++) {
		if (i > 0 && sepData.length > 0) {
			if (![outHandle writeData:sepData error:&ioError]) {
				ok = NO;
				break;
			}
			totalWritten += sepData.length;
		}

		NSInputStream *inStream = [NSInputStream inputStreamWithFileAtPath:normalizedSources[i]];
		[inStream open];
		if (inStream.streamStatus == NSStreamStatusError) {
			ioError = inStream.streamError ?: RNFileSystemMakeError(@"EIO", @"Failed to open source stream");
			[inStream close];
			ok = NO;
			break;
		}

		while (ok) {
			NSInteger n = [inStream read:buffer maxLength:kRNFileSystemStreamBufferSize];
			if (n < 0) {
				ioError = inStream.streamError ?: RNFileSystemMakeError(@"EIO", @"Failed reading source file");
				ok = NO;
				break;
			}
			if (n == 0) {
				break;
			}
			NSData *chunk = [[NSData alloc] initWithBytesNoCopy:buffer length:(NSUInteger)n freeWhenDone:NO];
			if (![outHandle writeData:chunk error:&ioError]) {
				ok = NO;
				break;
			}
			totalWritten += (unsigned long long)n;
		}
		[inStream close];
	}

	free(buffer);
	if (ok) {
		[outHandle synchronizeAndReturnError:nil];
	}
	[outHandle closeAndReturnError:nil];

	if (!ok) {
		[fm removeItemAtPath:tempPath error:nil];
		if (error) {
			*error = ioError ?: RNFileSystemMakeError(@"EIO", @"Failed concatenating files");
		}
		return nil;
	}

	if (!RNFileSystemAtomicReplace(tempPath, destPath, overwrite, &ioError)) {
		[fm removeItemAtPath:tempPath error:nil];
		if (error) {
			*error = ioError;
		}
		return nil;
	}

	return @((double)totalWritten);
}

NSString * _Nullable RNFileSystemResolveAssetPath(NSString *assetPath, NSError **error) {
	if (![assetPath isKindOfClass:[NSString class]] || assetPath.length == 0) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", @"Asset path must be a non-empty string");
		}
		return nil;
	}

	NSString *cleaned = assetPath;
	while ([cleaned hasPrefix:@"/"]) {
		cleaned = [cleaned substringFromIndex:1];
	}

	NSBundle *bundle = [NSBundle mainBundle];
	NSString *bundleRoot = bundle.bundlePath;
	NSString *direct = [[bundleRoot stringByAppendingPathComponent:cleaned] stringByStandardizingPath];
	if (!RNFileSystemPathIsInsideOrEqual(bundleRoot, direct)) {
		if (error) {
			*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid asset path: %@", assetPath]);
		}
		return nil;
	}

	BOOL isDir = NO;
	if ([[NSFileManager defaultManager] fileExistsAtPath:direct isDirectory:&isDir] && !isDir) {
		return direct;
	}

	NSString *directory = [cleaned stringByDeletingLastPathComponent];
	NSString *fileName = [cleaned lastPathComponent];
	NSString *ext = [fileName pathExtension];
	NSString *name = [fileName stringByDeletingPathExtension];
	NSString *found = [bundle pathForResource:name
									   ofType:(ext.length > 0 ? ext : nil)
								  inDirectory:(directory.length > 0 ? directory : nil)];
	if (found != nil && RNFileSystemPathIsInsideOrEqual(bundleRoot, found)) {
		return found;
	}

	if (error) {
		*error = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"Bundle asset not found: %@", assetPath]);
	}
	return nil;
}

NSString * _Nullable RNFileSystemDecodeData(NSData *data, NSString *encoding, NSError **error) {
	NSString *enc = [encoding lowercaseString];
	if (enc.length == 0 || [enc isEqualToString:@"utf8"] || [enc isEqualToString:@"utf-8"]) {
		if (data.length == 0) {
			return @"";
		}
		NSString *decoded = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
		if (decoded == nil) {
			if (error) {
				*error = RNFileSystemMakeError(@"EENCODING", @"File contains invalid UTF-8 byte sequence");
			}
			return nil;
		}
		return decoded;
	}
	if ([enc isEqualToString:@"base64"]) {
		return [data base64EncodedStringWithOptions:0];
	}
	if (error) {
		*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported encoding: %@", encoding]);
	}
	return nil;
}

NSData * _Nullable RNFileSystemEncodeString(NSString *contents, NSString *encoding, NSError **error) {
	NSString *enc = [encoding lowercaseString];
	if (enc.length == 0 || [enc isEqualToString:@"utf8"] || [enc isEqualToString:@"utf-8"]) {
		NSData *data = [contents dataUsingEncoding:NSUTF8StringEncoding];
		if (data == nil) {
			if (error) {
				*error = RNFileSystemMakeError(@"EENCODING", @"Failed to encode string as UTF-8");
			}
			return nil;
		}
		return data;
	}
	if ([enc isEqualToString:@"base64"]) {
		if (contents.length == 0) {
			return [NSData data];
		}
		// Strip standard Base64 whitespace (spaces/tabs/newlines) then decode strictly so invalid characters fail with EENCODING (matching Android Base64.decode).
		NSCharacterSet *ws = [NSCharacterSet whitespaceAndNewlineCharacterSet];
		NSString *cleaned = ([contents rangeOfCharacterFromSet:ws].location == NSNotFound)
			? contents
			: [[contents componentsSeparatedByCharactersInSet:ws] componentsJoinedByString:@""];
		if (cleaned.length == 0) {
			return [NSData data];
		}
		NSUInteger mod = cleaned.length % 4;
		if (mod == 1) {
			if (error) {
				*error = RNFileSystemMakeError(@"EENCODING", @"Invalid Base64 content");
			}
			return nil;
		}
		NSString *padded = cleaned;
		if (mod == 2) {
			padded = [cleaned stringByAppendingString:@"=="];
		} else if (mod == 3) {
			padded = [cleaned stringByAppendingString:@"="];
		}
		NSData *data = [[NSData alloc] initWithBase64EncodedString:padded options:0];
		if (data == nil) {
			if (error) {
				*error = RNFileSystemMakeError(@"EENCODING", @"Invalid Base64 content");
			}
			return nil;
		}
		return data;
	}
	if (error) {
		*error = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported encoding: %@", encoding]);
	}
	return nil;
}

NSDictionary<NSString *, NSString *> *RNFileSystemLowercaseHeaders(NSDictionary * _Nullable headers) {
	NSMutableDictionary<NSString *, NSString *> *result = [NSMutableDictionary dictionary];
	if (![headers isKindOfClass:[NSDictionary class]]) {
		return result;
	}
	[headers enumerateKeysAndObjectsUsingBlock:^(id key, id obj, BOOL *stop) {
		NSString *k = [[NSString stringWithFormat:@"%@", key] lowercaseString];
		NSString *v = [NSString stringWithFormat:@"%@", obj];
		result[k] = v;
	}];
	return [result copy];
}

NSString *RNFileSystemLossyUTF8String(NSData *data) {
	if (data.length == 0) {
		return @"";
	}
	NSString *utf8 = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
	if (utf8 != nil) {
		return utf8;
	}
	// If the bounded error/response buffer cut through the middle of a trailing UTF-8 sequence, trim those incomplete bytes and retry UTF-8 decoding before falling back to Latin-1.
	const uint8_t *bytes = (const uint8_t *)data.bytes;
	NSUInteger len = data.length;
	for (NSUInteger trim = 1; trim <= 3 && trim < len; trim++) {
		NSData *sub = [NSData dataWithBytesNoCopy:(void *)bytes length:(len - trim) freeWhenDone:NO];
		NSString *trimmedUtf8 = [[NSString alloc] initWithData:sub encoding:NSUTF8StringEncoding];
		if (trimmedUtf8 != nil) {
			return trimmedUtf8;
		}
	}
	NSString *latin1 = [[NSString alloc] initWithData:data encoding:NSISOLatin1StringEncoding];
	return latin1 ?: @"";
}

NSString *RNFileSystemSHA256String(NSString *input) {
	NSData *data = [input dataUsingEncoding:NSUTF8StringEncoding] ?: [NSData data];
	unsigned char digest[CC_SHA256_DIGEST_LENGTH];
	CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
	return RNFileSystemHexStringFromBytes(digest, CC_SHA256_DIGEST_LENGTH);
}

static NSString *RNFileSystemEscapeMultipartValue(NSString *raw) {
	NSString *s = [raw stringByReplacingOccurrencesOfString:@"\r" withString:@" "];
	s = [s stringByReplacingOccurrencesOfString:@"\n" withString:@" "];
	s = [s stringByReplacingOccurrencesOfString:@"\"" withString:@"\\\""];
	return s;
}

static NSString *RNFileSystemSanitizeHeaderValue(NSString *raw) {
	NSString *s = [raw stringByReplacingOccurrencesOfString:@"\r" withString:@""];
	return [s stringByReplacingOccurrencesOfString:@"\n" withString:@""];
}

BOOL RNFileSystemWriteMultipartFile(NSString *sourcePath,
									NSString *outputPath,
									NSString *boundary,
									NSString *fieldName,
									NSString *fileName,
									NSString *mimeType,
									NSDictionary * _Nullable fields,
									NSError **error) {
	NSString *resolvedFileName = fileName.length > 0 ? fileName : [sourcePath lastPathComponent];
	NSString *resolvedField = fieldName.length > 0 ? fieldName : @"file";
	NSString *resolvedMime = RNFileSystemSanitizeHeaderValue(mimeType.length > 0 ? mimeType : @"application/octet-stream");
	if (resolvedMime.length == 0) {
		resolvedMime = @"application/octet-stream";
	}

	if (!RNFileSystemEnsureParentDirectory(outputPath, error)) {
		return NO;
	}

	NSFileManager *fm = [NSFileManager defaultManager];
	if (![fm createFileAtPath:outputPath contents:nil attributes:nil]) {
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", @"Failed to create temporary multipart file");
		}
		return NO;
	}

	NSFileHandle *outHandle = [NSFileHandle fileHandleForWritingAtPath:outputPath];
	if (outHandle == nil) {
		[fm removeItemAtPath:outputPath error:nil];
		if (error) {
			*error = RNFileSystemMakeError(@"EIO", @"Failed to open temporary multipart file");
		}
		return NO;
	}

	__block NSError *ioError = nil;
	BOOL ok = YES;

	BOOL (^writeString)(NSString *) = ^BOOL(NSString *str) {
		NSData *d = [str dataUsingEncoding:NSUTF8StringEncoding];
		NSError *localErr = nil;
		BOOL written = [outHandle writeData:d error:&localErr];
		if (!written) {
			ioError = localErr;
		}
		return written;
	};

	if ([fields isKindOfClass:[NSDictionary class]]) {
		for (id key in fields) {
			id val = fields[key];
			if (val == nil || val == [NSNull null]) {
				continue;
			}
			NSString *escapedKey = RNFileSystemEscapeMultipartValue([NSString stringWithFormat:@"%@", key]);
			NSString *part = [NSString stringWithFormat:
				@"--%@\r\nContent-Disposition: form-data; name=\"%@\"\r\n\r\n%@\r\n",
				boundary, escapedKey, val];
			if (!writeString(part)) {
				ok = NO;
				break;
			}
		}
	}

	if (ok) {
		NSString *escapedField = RNFileSystemEscapeMultipartValue(resolvedField);
		NSString *escapedFile = RNFileSystemEscapeMultipartValue(resolvedFileName);
		NSString *header = [NSString stringWithFormat:
			@"--%@\r\nContent-Disposition: form-data; name=\"%@\"; filename=\"%@\"\r\nContent-Type: %@\r\n\r\n",
			boundary, escapedField, escapedFile, resolvedMime];
		ok = writeString(header);
	}

	if (ok) {
		NSInputStream *inStream = [NSInputStream inputStreamWithFileAtPath:sourcePath];
		[inStream open];
		if (inStream.streamStatus == NSStreamStatusError) {
			ioError = inStream.streamError ?: RNFileSystemMakeError(@"EIO", @"Failed to read upload source");
			ok = NO;
		} else {
			uint8_t *buf = (uint8_t *)malloc(kRNFileSystemStreamBufferSize);
			if (buf == NULL) {
				ioError = RNFileSystemMakeError(@"EIO", @"Out of memory building multipart upload");
				ok = NO;
			} else {
				while (ok) {
					NSInteger n = [inStream read:buf maxLength:kRNFileSystemStreamBufferSize];
					if (n < 0) {
						ioError = inStream.streamError ?: RNFileSystemMakeError(@"EIO", @"Failed streaming upload source");
						ok = NO;
						break;
					}
					if (n == 0) {
						break;
					}
					NSData *chunk = [[NSData alloc] initWithBytesNoCopy:buf length:(NSUInteger)n freeWhenDone:NO];
					if (![outHandle writeData:chunk error:&ioError]) {
						ok = NO;
						break;
					}
				}
				free(buf);
			}
		}
		[inStream close];
	}

	if (ok) {
		ok = writeString([NSString stringWithFormat:@"\r\n--%@--\r\n", boundary]);
	}

	if (ok) {
		[outHandle synchronizeAndReturnError:nil];
	}
	[outHandle closeAndReturnError:nil];

	if (!ok) {
		[fm removeItemAtPath:outputPath error:nil];
		if (error) {
			*error = ioError ?: RNFileSystemMakeError(@"EIO", @"Failed preparing multipart upload");
		}
		return NO;
	}
	return YES;
}
