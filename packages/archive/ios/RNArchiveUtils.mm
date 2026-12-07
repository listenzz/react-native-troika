#import "RNArchiveUtils.h"

#import <QuartzCore/QuartzCore.h>
#import <atomic>
#import <errno.h>
#import <fcntl.h>
#import <limits.h>
#import <math.h>
#import <os/lock.h>
#import <stdio.h>
#import <stdlib.h>
#import <string.h>
#import <sys/stat.h>
#import <sys/time.h>
#import <unistd.h>
#import <zlib.h>

NSString * const RNArchiveErrorDomain = @"com.sdcx.archive";
const NSUInteger RNArchiveStreamBufferSize = 64 * 1024;

static NSString * const kRNArchiveErrorCodeKey = @"RNArchiveErrorCode";

@implementation RNArchiveTaskContext {
	std::atomic<bool> _cancelled;
	os_unfair_lock _progressLock;
	CFTimeInterval _lastEmitTime;
	NSString *_operation;
	RNArchiveProgressCallback _onProgress;
}

- (instancetype)initWithTaskId:(NSString *)taskId
					 operation:(NSString *)operation
				  emitProgress:(BOOL)emitProgress
			progressIntervalMs:(int64_t)progressIntervalMs
					onProgress:(nullable RNArchiveProgressCallback)onProgress {
	if (self = [super init]) {
		_taskId = [taskId copy];
		_operation = [operation copy];
		_emitProgress = emitProgress;
		_progressIntervalMs = progressIntervalMs > 0 ? progressIntervalMs : 100;
		_onProgress = [onProgress copy];
		_cancelled.store(false);
		_progressLock = OS_UNFAIR_LOCK_INIT;
		_lastEmitTime = 0;
	}
	return self;
}

- (NSString *)operation {
	os_unfair_lock_lock(&_progressLock);
	NSString *op = _operation;
	os_unfair_lock_unlock(&_progressLock);
	return op;
}

- (void)updateOperation:(NSString *)operation {
	os_unfair_lock_lock(&_progressLock);
	_operation = [operation copy];
	os_unfair_lock_unlock(&_progressLock);
}

- (void)cancel {
	_cancelled.store(true);
}

- (BOOL)isCancelled {
	return _cancelled.load() ? YES : NO;
}

- (BOOL)checkCancelled:(NSError * _Nullable * _Nullable)error {
	if (_cancelled.load()) {
		if (error) {
			*error = RNArchiveMakeError(@"ECANCELLED", @"Archive task cancelled");
		}
		return NO;
	}
	return YES;
}

- (void)reportProgressForEntry:(NSString *)currentEntry
			  processedEntries:(int64_t)processedEntries
				  totalEntries:(int64_t)totalEntries
				processedBytes:(int64_t)processedBytes
					totalBytes:(int64_t)totalBytes
						 force:(BOOL)force {
	if (!_emitProgress || _onProgress == nil || _cancelled.load()) {
		return;
	}

	CFTimeInterval now = CACurrentMediaTime();
	double intervalSec = (double)_progressIntervalMs / 1000.0;
	BOOL shouldEmit = NO;

	os_unfair_lock_lock(&_progressLock);
	NSString *currentOp = _operation;
	if (force || _lastEmitTime == 0 || (now - _lastEmitTime) >= intervalSec) {
		_lastEmitTime = now;
		shouldEmit = YES;
	}
	os_unfair_lock_unlock(&_progressLock);

	if (!shouldEmit) {
		return;
	}

	double progress = -1.0;
	if (totalBytes > 0) {
		progress = (double)processedBytes / (double)totalBytes;
		if (progress < 0.0) {
			progress = 0.0;
		} else if (progress > 1.0) {
			progress = 1.0;
		}
	} else if (totalEntries > 0) {
		progress = (double)processedEntries / (double)totalEntries;
		if (progress < 0.0) {
			progress = 0.0;
		} else if (progress > 1.0) {
			progress = 1.0;
		}
	} else if (totalBytes == 0) {
		progress = force ? 1.0 : 0.0;
	} else if (force) {
		progress = 1.0;
	}

	_onProgress(
		_taskId,
		currentOp,
		currentEntry ?: @"",
		processedEntries,
		totalEntries,
		processedBytes,
		totalBytes,
		progress
	);
}

@end

@implementation RNArchiveSourceItem
@end

NSError *RNArchiveMakeError(NSString *code, NSString *message) {
	return [NSError errorWithDomain:RNArchiveErrorDomain
							   code:1
						   userInfo:@{
							   NSLocalizedDescriptionKey: message ?: code,
							   kRNArchiveErrorCodeKey: code,
						   }];
}

NSString *RNArchiveErrorCodeFromNSError(NSError * _Nullable error) {
	if (error == nil) {
		return @"EIO";
	}
	NSString *explicitCode = error.userInfo[kRNArchiveErrorCodeKey];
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
	NSError *underlying = error.userInfo[NSUnderlyingErrorKey];
	if ([underlying isKindOfClass:[NSError class]] && underlying != error) {
		return RNArchiveErrorCodeFromNSError(underlying);
	}
	return @"EIO";
}

NSString *RNArchiveTrimTrailingSlash(NSString *path) {
	if (path.length <= 1) {
		return path ?: @"";
	}
	NSString *result = path;
	while (result.length > 1 && [result hasSuffix:@"/"]) {
		result = [result substringToIndex:result.length - 1];
	}
	return result;
}

static NSString * _Nullable RNArchiveExtractUriScheme(NSString *path) {
	NSUInteger len = path.length;
	if (len < 2) {
		return nil;
	}
	unichar first = [path characterAtIndex:0];
	BOOL firstIsAlpha = (first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z');
	if (!firstIsAlpha) {
		return nil;
	}
	for (NSUInteger i = 1; i < len; i++) {
		unichar ch = [path characterAtIndex:i];
		if (ch == ':') {
			return [[path substringToIndex:i] lowercaseString];
		}
		BOOL valid = (ch >= 'A' && ch <= 'Z') ||
			(ch >= 'a' && ch <= 'z') ||
			(ch >= '0' && ch <= '9') ||
			ch == '+' || ch == '.' || ch == '-';
		if (!valid) {
			return nil;
		}
	}
	return nil;
}

NSString * _Nullable RNArchiveNormalizePath(NSString *rawPath, NSError * _Nullable * _Nullable error) {
	if (![rawPath isKindOfClass:[NSString class]]) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"Path must be a non-empty string");
		}
		return nil;
	}
	NSString *trimmed = [rawPath stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
	if (trimmed.length == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"Path must be a non-empty string");
		}
		return nil;
	}

	NSString *resolved = rawPath;
	NSString *scheme = RNArchiveExtractUriScheme(trimmed);
	if (scheme != nil) {
		if (![scheme isEqualToString:@"file"]) {
			if (error) {
				*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported URI scheme \"%@:\": %@", scheme, trimmed]);
			}
			return nil;
		}
		NSURL *url = [NSURL URLWithString:trimmed];
		if (url != nil && url.isFileURL && url.path.length > 0) {
			resolved = url.path;
		} else if (trimmed.length > 7 && [[trimmed substringToIndex:7].lowercaseString isEqualToString:@"file://"]) {
			NSString *stripped = [trimmed substringFromIndex:7];
			NSString *decoded = [stripped stringByRemovingPercentEncoding];
			resolved = decoded ?: stripped;
		} else {
			if (error) {
				*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid file URI: %@", trimmed]);
			}
			return nil;
		}
	}

	if (resolved.length == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"Resolved path is empty");
		}
		return nil;
	}

	return RNArchiveTrimTrailingSlash(resolved);
}

static NSString * _Nullable RNArchiveRealPath(NSString *path) {
	char buf[PATH_MAX];
	if (realpath(path.fileSystemRepresentation, buf) == NULL) {
		return nil;
	}
	return RNArchiveTrimTrailingSlash([[NSFileManager defaultManager] stringWithFileSystemRepresentation:buf length:strlen(buf)]);
}

BOOL RNArchiveEnsureParentDirectory(NSString *filePath, BOOL createParents, NSError * _Nullable * _Nullable error) {
	NSString *parentDir = [filePath stringByDeletingLastPathComponent];
	if (parentDir.length == 0 || [parentDir isEqualToString:@"/"]) {
		return YES;
	}
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if ([fm fileExistsAtPath:parentDir isDirectory:&isDir]) {
		if (!isDir) {
			if (error) {
				*error = RNArchiveMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Parent path is not a directory: %@", parentDir]);
			}
			return NO;
		}
		return YES;
	}
	if (!createParents) {
		if (error) {
			*error = RNArchiveMakeError(@"ENOENT", [NSString stringWithFormat:@"Parent directory does not exist: %@", parentDir]);
		}
		return NO;
	}
	NSError *mkdirErr = nil;
	if (![fm createDirectoryAtPath:parentDir withIntermediateDirectories:YES attributes:nil error:&mkdirErr]) {
		if (error) {
			*error = mkdirErr ?: RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to create parent directory: %@", parentDir]);
		}
		return NO;
	}
	return YES;
}

NSString * _Nullable RNArchiveEnsureDestinationDirectory(NSString *dirPath, NSError * _Nullable * _Nullable error) {
	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if ([fm fileExistsAtPath:dirPath isDirectory:&isDir]) {
		if (!isDir) {
			if (error) {
				*error = RNArchiveMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Destination path is not a directory: %@", dirPath]);
			}
			return nil;
		}
	} else {
		NSError *mkdirErr = nil;
		if (![fm createDirectoryAtPath:dirPath withIntermediateDirectories:YES attributes:nil error:&mkdirErr]) {
			if (error) {
				*error = mkdirErr ?: RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to create destination directory: %@", dirPath]);
			}
			return nil;
		}
	}

	NSString *canonical = RNArchiveRealPath(dirPath);
	if (canonical == nil) {
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to canonicalize destination directory: %@", dirPath]);
		}
		return nil;
	}
	return canonical;
}

NSString *RNArchiveSiblingTempPath(NSString *destination) {
	NSString *parent = [destination stringByDeletingLastPathComponent];
	NSString *name = [destination lastPathComponent];
	NSString *tempName = [NSString stringWithFormat:@".%@.sdcx-tmp-%@", name, [NSUUID UUID].UUIDString];
	if (parent.length == 0) {
		return tempName;
	}
	return [parent stringByAppendingPathComponent:tempName];
}

void RNArchiveRemoveFileQuietly(NSString * _Nullable path) {
	if (path.length == 0) {
		return;
	}
	[[NSFileManager defaultManager] removeItemAtPath:path error:nil];
}

static NSString * _Nullable RNArchiveCanonicalPathForComparison(NSString *path) {
	if (path.length == 0) {
		return nil;
	}
	NSString *real = RNArchiveRealPath(path);
	if (real != nil) {
		return real;
	}
	NSString *parent = [path stringByDeletingLastPathComponent];
	NSString *name = [path lastPathComponent];
	if (parent.length > 0 && name.length > 0) {
		NSString *parentReal = RNArchiveRealPath(parent);
		if (parentReal != nil) {
			return RNArchiveTrimTrailingSlash([parentReal stringByAppendingPathComponent:name]);
		}
	}
	return RNArchiveTrimTrailingSlash(path);
}

BOOL RNArchivePathsReferToSameFile(NSString *pathA, NSString *pathB) {
	if (pathA.length == 0 || pathB.length == 0) {
		return NO;
	}
	struct stat stA, stB;
	if (stat(pathA.fileSystemRepresentation, &stA) == 0 &&
		stat(pathB.fileSystemRepresentation, &stB) == 0) {
		if (stA.st_dev == stB.st_dev && stA.st_ino == stB.st_ino) {
			return YES;
		}
	}
	NSString *canonA = RNArchiveCanonicalPathForComparison(pathA);
	NSString *canonB = RNArchiveCanonicalPathForComparison(pathB);
	return canonA != nil && canonB != nil && [canonA isEqualToString:canonB];
}

FILE * _Nullable RNArchiveOpenOutputFileForWrite(NSString *writePath, BOOL overwrite, NSError * _Nullable * _Nullable error) {
	int flags = O_WRONLY | O_CREAT | (overwrite ? O_TRUNC : O_EXCL);
	int fd = open(writePath.fileSystemRepresentation, flags, 0644);
	if (fd < 0) {
		int errNo = errno;
		NSString *code = @"EIO";
		if (errNo == EEXIST) {
			code = @"EEXIST";
		} else if (errNo == EISDIR) {
			code = @"EISDIR";
		} else if (errNo == ENOTDIR) {
			code = @"ENOTDIR";
		} else if (errNo == ENOENT) {
			code = @"ENOENT";
		}
		if (error) {
			*error = RNArchiveMakeError(code, [NSString stringWithFormat:@"Failed to open output file (%s): %@", strerror(errNo), writePath]);
		}
		return NULL;
	}
	FILE *fp = fdopen(fd, "wb");
	if (fp == NULL) {
		int errNo = errno;
		close(fd);
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to wrap output file descriptor (%s): %@", strerror(errNo), writePath]);
		}
		return NULL;
	}
	return fp;
}

BOOL RNArchiveValidateDestinationForWrite(NSString *destination, BOOL overwrite, BOOL createParents, NSError * _Nullable * _Nullable error) {
	if (!RNArchiveEnsureParentDirectory(destination, createParents, error)) {
		return NO;
	}
	struct stat st;
	if (lstat(destination.fileSystemRepresentation, &st) == 0) {
		if (S_ISDIR(st.st_mode)) {
			if (error) {
				*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destination]);
			}
			return NO;
		}
		if (!overwrite) {
			if (error) {
				*error = RNArchiveMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination already exists: %@", destination]);
			}
			return NO;
		}
	}
	return YES;
}

BOOL RNArchiveAtomicReplace(NSString *tempPath, NSString *destination, BOOL overwrite, NSError * _Nullable * _Nullable error) {
	struct stat st;
	if (lstat(destination.fileSystemRepresentation, &st) == 0) {
		if (S_ISDIR(st.st_mode)) {
			if (error) {
				*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destination]);
			}
			return NO;
		}
		if (!overwrite) {
			if (error) {
				*error = RNArchiveMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination already exists: %@", destination]);
			}
			return NO;
		}
	}

	int rc;
	if (!overwrite) {
		rc = renamex_np(tempPath.fileSystemRepresentation, destination.fileSystemRepresentation, RENAME_EXCL);
		if (rc != 0 && errno == ENOTSUP) {
			if (lstat(destination.fileSystemRepresentation, &st) == 0) {
				errno = EEXIST;
			} else {
				rc = rename(tempPath.fileSystemRepresentation, destination.fileSystemRepresentation);
			}
		}
	} else {
		rc = rename(tempPath.fileSystemRepresentation, destination.fileSystemRepresentation);
	}

	if (rc == 0) {
		return YES;
	}

	int errNo = errno;
	if (error) {
		*error = RNArchiveMakeError(
			errNo == EEXIST ? @"EEXIST" : (errNo == EISDIR ? @"EISDIR" : @"EIO"),
			[NSString stringWithFormat:@"Failed to move temporary file to destination (%s): %@", strerror(errNo), destination]
		);
	}
	return NO;
}

static BOOL RNArchiveHasWindowsDrivePrefix(NSString *path) {
	if (path.length < 2) {
		return NO;
	}
	unichar first = [path characterAtIndex:0];
	unichar second = [path characterAtIndex:1];
	BOOL isAsciiLetter = (first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z');
	return isAsciiLetter && second == ':';
}

NSString * _Nullable RNArchiveValidateAndResolveExtractionPath(
	NSString *rawEntryPath,
	NSString *canonicalDestDir,
	BOOL isDirectory,
	NSString * _Nullable * _Nullable outNormalizedEntryPath,
	BOOL * _Nullable outSkipEmptyRoot,
	NSError * _Nullable * _Nullable error
) {
	if (outSkipEmptyRoot) {
		*outSkipEmptyRoot = NO;
	}
	if (![rawEntryPath isKindOfClass:[NSString class]] || rawEntryPath.length == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", @"Archive entry path is empty");
		}
		return nil;
	}

	// Reject embedded NUL bytes (note: literal @"\0" is an empty NSString in Objective-C).
	static NSString *nulString = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		unichar nulChar = 0;
		nulString = [NSString stringWithCharacters:&nulChar length:1];
	});
	if ([rawEntryPath rangeOfString:nulString options:NSLiteralSearch].location != NSNotFound) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", @"Archive entry path contains NUL byte");
		}
		return nil;
	}

	NSString *posixPath = [rawEntryPath stringByReplacingOccurrencesOfString:@"\\" withString:@"/"];

	if ([posixPath hasPrefix:@"/"] || RNArchiveHasWindowsDrivePrefix(posixPath)) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Absolute archive entry path is forbidden: %@", rawEntryPath]);
		}
		return nil;
	}

	NSArray<NSString *> *parts = [posixPath componentsSeparatedByString:@"/"];
	NSMutableArray<NSString *> *cleanParts = [NSMutableArray arrayWithCapacity:parts.count];
	for (NSString *part in parts) {
		if (part.length == 0 || [part isEqualToString:@"."]) {
			continue;
		}
		if ([part isEqualToString:@".."] || RNArchiveHasWindowsDrivePrefix(part)) {
			if (error) {
				*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Path traversal detected in archive entry: %@", rawEntryPath]);
			}
			return nil;
		}
		[cleanParts addObject:part];
	}

	if (cleanParts.count == 0) {
		if (isDirectory) {
			if (outSkipEmptyRoot) {
				*outSkipEmptyRoot = YES;
			}
			if (outNormalizedEntryPath) {
				*outNormalizedEntryPath = @"";
			}
			return canonicalDestDir;
		}
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Invalid file archive entry path: %@", rawEntryPath]);
		}
		return nil;
	}

	NSString *normalizedRelative = [cleanParts componentsJoinedByString:@"/"];
	NSString *resolved = [canonicalDestDir stringByAppendingPathComponent:normalizedRelative];
	NSString *prefix = [canonicalDestDir isEqualToString:@"/"] ? @"/" : [canonicalDestDir stringByAppendingString:@"/"];

	if (![resolved hasPrefix:prefix]) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Resolved path escapes destination directory: %@", rawEntryPath]);
		}
		return nil;
	}

	if (outNormalizedEntryPath) {
		*outNormalizedEntryPath = normalizedRelative;
	}
	return resolved;
}

static BOOL RNArchiveEnsureNoSymlinkEscapeInHierarchy(
	NSString *targetDirPath,
	NSString *canonicalDestDir,
	BOOL createMissing,
	NSError * _Nullable * _Nullable error
) {
	NSString *prefix = [canonicalDestDir isEqualToString:@"/"] ? @"/" : [canonicalDestDir stringByAppendingString:@"/"];
	if ([targetDirPath isEqualToString:canonicalDestDir]) {
		return YES;
	}
	if (![targetDirPath hasPrefix:prefix]) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Directory escapes destination: %@", targetDirPath]);
		}
		return NO;
	}

	NSString *relative = [targetDirPath substringFromIndex:prefix.length];
	NSArray<NSString *> *components = [relative componentsSeparatedByString:@"/"];
	NSString *current = canonicalDestDir;

	for (NSString *comp in components) {
		if (comp.length == 0) {
			continue;
		}
		current = [current stringByAppendingPathComponent:comp];
		struct stat st;
		if (lstat(current.fileSystemRepresentation, &st) == 0) {
			if (S_ISLNK(st.st_mode)) {
				if (error) {
					*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Symlink component blocked during extraction: %@", current]);
				}
				return NO;
			}
			if (!S_ISDIR(st.st_mode)) {
				if (error) {
					*error = RNArchiveMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Expected directory component but found file: %@", current]);
				}
				return NO;
			}
		} else if (errno == ENOENT) {
			if (!createMissing) {
				if (error) {
					*error = RNArchiveMakeError(@"ENOENT", [NSString stringWithFormat:@"Directory does not exist: %@", current]);
				}
				return NO;
			}
			if (mkdir(current.fileSystemRepresentation, 0755) != 0 && errno != EEXIST) {
				int errNo = errno;
				if (error) {
					*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to create directory (%s): %@", strerror(errNo), current]);
				}
				return NO;
			}
		} else {
			int errNo = errno;
			if (error) {
				*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to stat directory component (%s): %@", strerror(errNo), current]);
			}
			return NO;
		}
	}

	NSString *realTarget = RNArchiveRealPath(targetDirPath);
	if (realTarget == nil || (![realTarget isEqualToString:canonicalDestDir] && ![realTarget hasPrefix:prefix])) {
		if (error) {
			*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Canonical directory escapes destination: %@", targetDirPath]);
		}
		return NO;
	}

	return YES;
}

BOOL RNArchiveCreateExtractionDirectory(
	NSString *resolvedDirPath,
	NSString *canonicalDestDir,
	NSError * _Nullable * _Nullable error
) {
	return RNArchiveEnsureNoSymlinkEscapeInHierarchy(resolvedDirPath, canonicalDestDir, YES, error);
}

int RNArchiveOpenSafeExtractionFile(
	NSString *resolvedFilePath,
	NSString *canonicalDestDir,
	BOOL overwrite,
	NSError * _Nullable * _Nullable error
) {
	NSString *parentDir = [resolvedFilePath stringByDeletingLastPathComponent];
	if (!RNArchiveEnsureNoSymlinkEscapeInHierarchy(parentDir, canonicalDestDir, YES, error)) {
		return -1;
	}

	struct stat st;
	if (lstat(resolvedFilePath.fileSystemRepresentation, &st) == 0) {
		if (S_ISLNK(st.st_mode)) {
			if (error) {
				*error = RNArchiveMakeError(@"EPATH_TRAVERSAL", [NSString stringWithFormat:@"Refusing to write through symlink: %@", resolvedFilePath]);
			}
			return -1;
		}
		if (S_ISDIR(st.st_mode)) {
			if (error) {
				*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Cannot overwrite directory with file: %@", resolvedFilePath]);
			}
			return -1;
		}
		if (!overwrite) {
			if (error) {
				*error = RNArchiveMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination file already exists: %@", resolvedFilePath]);
			}
			return -1;
		}
	}

	int flags = O_WRONLY | O_CREAT | O_NOFOLLOW | (overwrite ? O_TRUNC : O_EXCL);
	int fd = open(resolvedFilePath.fileSystemRepresentation, flags, 0644);
	if (fd < 0) {
		int errNo = errno;
		NSString *code = @"EIO";
		if (errNo == EEXIST) {
			code = @"EEXIST";
		} else if (errNo == ELOOP) {
			code = @"EPATH_TRAVERSAL";
		} else if (errNo == EISDIR) {
			code = @"EISDIR";
		} else if (errNo == ENOTDIR) {
			code = @"ENOTDIR";
		}
		if (error) {
			*error = RNArchiveMakeError(code, [NSString stringWithFormat:@"Failed to open output file (%s): %@", strerror(errNo), resolvedFilePath]);
		}
		return -1;
	}
	return fd;
}

void RNArchiveSetFileMtime(NSString *path, double mtimeSeconds) {
	if (path.length == 0 || !isfinite(mtimeSeconds) || mtimeSeconds <= 0 || mtimeSeconds >= 253402300800.0) {
		return;
	}
	time_t sec = (time_t)mtimeSeconds;
	long nsec = (long)((mtimeSeconds - (double)sec) * 1e9);
	if (nsec < 0 || nsec >= 1000000000L) {
		nsec = 0;
	}
	struct timespec times[2];
	times[0].tv_sec = sec;
	times[0].tv_nsec = nsec;
	times[1].tv_sec = sec;
	times[1].tv_nsec = nsec;
	utimensat(AT_FDCWD, path.fileSystemRepresentation, times, AT_SYMLINK_NOFOLLOW);
}

static BOOL RNArchiveWalkDirectory(
	NSString *dirDiskPath,
	NSString *archivePrefix,
	NSString * _Nullable excludedRealPath,
	RNArchiveTaskContext * _Nullable ctx,
	NSMutableArray<RNArchiveSourceItem *> *items,
	NSMutableSet<NSString *> *seenPaths,
	int64_t *totalBytes,
	NSError * _Nullable * _Nullable error
) {
	if (ctx != nil && ![ctx checkCancelled:error]) {
		return NO;
	}
	NSFileManager *fm = [NSFileManager defaultManager];
	NSError *listErr = nil;
	NSArray<NSString *> *children = [fm contentsOfDirectoryAtPath:dirDiskPath error:&listErr];
	if (children == nil) {
		if (error) {
			*error = listErr ?: RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to read directory: %@", dirDiskPath]);
		}
		return NO;
	}

	NSArray<NSString *> *sortedChildren = [children sortedArrayUsingSelector:@selector(compare:)];

	for (NSString *childName in sortedChildren) {
		if (ctx != nil && ![ctx checkCancelled:error]) {
			return NO;
		}
		NSString *childDiskPath = [dirDiskPath stringByAppendingPathComponent:childName];
		struct stat st;
		if (lstat(childDiskPath.fileSystemRepresentation, &st) != 0) {
			continue;
		}
		// Never follow symlinks when archiving to prevent cycles or sandbox escapes.
		if (S_ISLNK(st.st_mode)) {
			continue;
		}

		if (excludedRealPath.length > 0) {
			NSString *childReal = RNArchiveRealPath(childDiskPath);
			if (childReal != nil && [childReal isEqualToString:excludedRealPath]) {
				continue;
			}
		}

		// Skip our own sibling temporary files if archiving a directory containing destination.
		if ([childName hasPrefix:@"."] && [childName containsString:@".sdcx-tmp-"]) {
			continue;
		}

		NSString *childArchivePath = archivePrefix.length > 0
			? [archivePrefix stringByAppendingPathComponent:childName]
			: childName;

		if (S_ISDIR(st.st_mode)) {
			if ([seenPaths containsObject:childArchivePath]) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Duplicate archive entry path: %@", childArchivePath]);
				}
				return NO;
			}
			[seenPaths addObject:childArchivePath];

			RNArchiveSourceItem *dirItem = [[RNArchiveSourceItem alloc] init];
			dirItem.diskPath = childDiskPath;
			dirItem.archivePath = childArchivePath;
			dirItem.isDirectory = YES;
			dirItem.fileSize = 0;
			dirItem.mtimeSeconds = (double)st.st_mtimespec.tv_sec + (double)st.st_mtimespec.tv_nsec / 1e9;
			[items addObject:dirItem];

			if (!RNArchiveWalkDirectory(childDiskPath, childArchivePath, excludedRealPath, ctx, items, seenPaths, totalBytes, error)) {
				return NO;
			}
		} else if (S_ISREG(st.st_mode)) {
			if ([seenPaths containsObject:childArchivePath]) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Duplicate archive entry path: %@", childArchivePath]);
				}
				return NO;
			}
			[seenPaths addObject:childArchivePath];

			RNArchiveSourceItem *fileItem = [[RNArchiveSourceItem alloc] init];
			fileItem.diskPath = childDiskPath;
			fileItem.archivePath = childArchivePath;
			fileItem.isDirectory = NO;
			fileItem.fileSize = (int64_t)st.st_size;
			fileItem.mtimeSeconds = (double)st.st_mtimespec.tv_sec + (double)st.st_mtimespec.tv_nsec / 1e9;
			[items addObject:fileItem];
			*totalBytes += fileItem.fileSize;
		}
	}
	return YES;
}

NSArray<RNArchiveSourceItem *> * _Nullable RNArchiveCollectSources(
	NSArray<NSString *> *rawSources,
	BOOL includeRootDir,
	NSString * _Nullable destinationPath,
	RNArchiveTaskContext * _Nullable ctx,
	int64_t * _Nullable outTotalBytes,
	NSError * _Nullable * _Nullable error
) {
	if (![rawSources isKindOfClass:[NSArray class]] || rawSources.count == 0) {
		if (error) {
			*error = RNArchiveMakeError(@"EINVAL", @"At least one source path is required");
		}
		return nil;
	}

	NSString *excludedReal = RNArchiveCanonicalPathForComparison(destinationPath ?: @"");

	BOOL multiSource = rawSources.count > 1;
	NSMutableArray<RNArchiveSourceItem *> *items = [NSMutableArray array];
	NSMutableSet<NSString *> *seenPaths = [NSMutableSet set];
	int64_t totalBytes = 0;

	for (id raw in rawSources) {
		if (ctx != nil && ![ctx checkCancelled:error]) {
			return nil;
		}
		if (![raw isKindOfClass:[NSString class]]) {
			if (error) {
				*error = RNArchiveMakeError(@"EINVAL", @"All source paths must be strings");
			}
			return nil;
		}
		NSString *normalized = RNArchiveNormalizePath((NSString *)raw, error);
		if (normalized == nil) {
			return nil;
		}

		struct stat st;
		if (stat(normalized.fileSystemRepresentation, &st) != 0) {
			int errNo = errno;
			if (error) {
				*error = RNArchiveMakeError(
					errNo == ENOENT ? @"ENOENT" : @"EIO",
					[NSString stringWithFormat:@"Source path does not exist: %@", normalized]
				);
			}
			return nil;
		}

		NSString *baseName = [normalized lastPathComponent];
		if (S_ISDIR(st.st_mode)) {
			BOOL wrapWithDir = multiSource || includeRootDir;
			if (wrapWithDir && (baseName.length == 0 || [baseName isEqualToString:@"/"])) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid root directory source: %@", normalized]);
				}
				return nil;
			}
			NSString *prefix = wrapWithDir ? baseName : @"";
			if (wrapWithDir) {
				if ([seenPaths containsObject:prefix]) {
					if (error) {
						*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Duplicate archive entry path: %@", prefix]);
					}
					return nil;
				}
				[seenPaths addObject:prefix];
				RNArchiveSourceItem *rootItem = [[RNArchiveSourceItem alloc] init];
				rootItem.diskPath = normalized;
				rootItem.archivePath = prefix;
				rootItem.isDirectory = YES;
				rootItem.fileSize = 0;
				rootItem.mtimeSeconds = (double)st.st_mtimespec.tv_sec + (double)st.st_mtimespec.tv_nsec / 1e9;
				[items addObject:rootItem];
			}
			if (!RNArchiveWalkDirectory(normalized, prefix, excludedReal, ctx, items, seenPaths, &totalBytes, error)) {
				return nil;
			}
		} else if (S_ISREG(st.st_mode)) {
			if (destinationPath.length > 0 && RNArchivePathsReferToSameFile(normalized, destinationPath)) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Source and destination cannot be the same file: %@", normalized]);
				}
				return nil;
			}
			if (baseName.length == 0 || [baseName isEqualToString:@"/"]) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Invalid source filename: %@", normalized]);
				}
				return nil;
			}
			if ([seenPaths containsObject:baseName]) {
				if (error) {
					*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Duplicate archive entry path: %@", baseName]);
				}
				return nil;
			}
			[seenPaths addObject:baseName];
			RNArchiveSourceItem *fileItem = [[RNArchiveSourceItem alloc] init];
			fileItem.diskPath = normalized;
			fileItem.archivePath = baseName;
			fileItem.isDirectory = NO;
			fileItem.fileSize = (int64_t)st.st_size;
			fileItem.mtimeSeconds = (double)st.st_mtimespec.tv_sec + (double)st.st_mtimespec.tv_nsec / 1e9;
			[items addObject:fileItem];
			totalBytes += fileItem.fileSize;
		} else {
			if (error) {
				*error = RNArchiveMakeError(@"EINVAL", [NSString stringWithFormat:@"Unsupported source file type: %@", normalized]);
			}
			return nil;
		}
	}

	if (outTotalBytes) {
		*outTotalBytes = totalBytes;
	}
	return items;
}

static BOOL RNArchiveParseTarOctalField(const uint8_t *buf, size_t len, int64_t *outValue) {
	size_t i = 0;
	while (i < len && (buf[i] == ' ' || buf[i] == '\0')) {
		i++;
	}
	if (i == len) {
		return NO;
	}
	int64_t val = 0;
	BOOL hasDigit = NO;
	while (i < len && buf[i] != '\0' && buf[i] != ' ') {
		if (buf[i] < '0' || buf[i] > '7') {
			return NO;
		}
		hasDigit = YES;
		val = (val << 3) | (buf[i] - '0');
		i++;
	}
	if (!hasDigit) {
		return NO;
	}
	*outValue = val;
	return YES;
}

BOOL RNArchiveLooksLikeTarHeader(const uint8_t *block, size_t length) {
	if (block == NULL || length < 512) {
		return NO;
	}

	BOOL allZero = YES;
	for (size_t i = 0; i < 512; i++) {
		if (block[i] != 0) {
			allZero = NO;
			break;
		}
	}
	if (allZero || block[0] == 0) {
		return NO;
	}

	int64_t storedChecksum = 0;
	if (!RNArchiveParseTarOctalField(block + 148, 8, &storedChecksum)) {
		return NO;
	}

	int64_t unsignedSum = 0;
	int64_t signedSum = 0;
	for (size_t i = 0; i < 512; i++) {
		if (i >= 148 && i < 156) {
			unsignedSum += ' ';
			signedSum += ' ';
		} else {
			unsignedSum += block[i];
			signedSum += (int8_t)block[i];
		}
	}

	if (storedChecksum != unsignedSum && storedChecksum != signedSum) {
		return NO;
	}

	// Strong match: POSIX ustar / GNU tar magic.
	if (memcmp(block + 257, "ustar", 5) == 0) {
		return YES;
	}

	// Legacy v7 tar check: size field must be valid octal or GNU base-256.
	int64_t sizeVal = 0;
	if ((block[124] & 0x80) != 0 || RNArchiveParseTarOctalField(block + 124, 12, &sizeVal)) {
		return YES;
	}
	return NO;
}

NSString * _Nullable RNArchiveDetectFormat(NSString *rawPath, NSError * _Nullable * _Nullable error) {
	NSString *normalized = RNArchiveNormalizePath(rawPath, error);
	if (normalized == nil) {
		return nil;
	}

	struct stat st;
	if (stat(normalized.fileSystemRepresentation, &st) != 0) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(
				errNo == ENOENT ? @"ENOENT" : @"EIO",
				[NSString stringWithFormat:@"File does not exist: %@", normalized]
			);
		}
		return nil;
	}
	if (S_ISDIR(st.st_mode)) {
		if (error) {
			*error = RNArchiveMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", normalized]);
		}
		return nil;
	}

	FILE *fp = fopen(normalized.fileSystemRepresentation, "rb");
	if (fp == NULL) {
		int errNo = errno;
		if (error) {
			*error = RNArchiveMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open file (%s): %@", strerror(errNo), normalized]);
		}
		return nil;
	}

	uint8_t header[512];
	size_t bytesRead = fread(header, 1, sizeof(header), fp);

	if (bytesRead >= 4 && header[0] == 0x50 && header[1] == 0x4B) {
		if ((header[2] == 0x03 && header[3] == 0x04) ||
			(header[2] == 0x05 && header[3] == 0x06) ||
			(header[2] == 0x07 && header[3] == 0x08)) {
			fclose(fp);
			return @"zip";
		}
	}

	if (bytesRead >= 2 && header[0] == 0x1F && header[1] == 0x8B) {
		// Peek up to 512 decompressed bytes in memory to distinguish tar.gz from plain gzip.
		uint8_t inBuf[4096];
		uint8_t outBuf[512];
		memcpy(inBuf, header, bytesRead);

		z_stream zs;
		memset(&zs, 0, sizeof(zs));
		if (inflateInit2(&zs, MAX_WBITS + 16) == Z_OK) {
			size_t produced = 0;
			size_t totalFed = bytesRead;
			size_t availInChunk = bytesRead;
			BOOL keepReading = YES;
			int ret = Z_OK;

			while (produced < sizeof(outBuf) && keepReading) {
				zs.next_in = inBuf;
				zs.avail_in = (uInt)availInChunk;
				while (zs.avail_in > 0 && produced < sizeof(outBuf)) {
					zs.next_out = outBuf + produced;
					zs.avail_out = (uInt)(sizeof(outBuf) - produced);
					ret = inflate(&zs, Z_SYNC_FLUSH);
					produced = sizeof(outBuf) - zs.avail_out;
					if (ret != Z_OK && ret != Z_BUF_ERROR) {
						keepReading = NO;
						break;
					}
				}
				if (!keepReading || produced >= sizeof(outBuf) || totalFed >= 64 * 1024) {
					break;
				}
				availInChunk = fread(inBuf, 1, sizeof(inBuf), fp);
				if (availInChunk == 0) {
					break;
				}
				totalFed += availInChunk;
			}
			inflateEnd(&zs);
			fclose(fp);

			if ((ret == Z_OK || ret == Z_STREAM_END || ret == Z_BUF_ERROR) &&
				produced >= 512 &&
				RNArchiveLooksLikeTarHeader(outBuf, produced)) {
				return @"tar.gz";
			}
			return @"gzip";
		}
		fclose(fp);
		return @"gzip";
	}

	fclose(fp);

	if (bytesRead >= 512 && RNArchiveLooksLikeTarHeader(header, bytesRead)) {
		return @"tar";
	}

	return @"unknown";
}

BOOL RNArchiveOptionBool(NSDictionary * _Nullable options, NSString *key, BOOL defaultValue) {
	id val = options[key];
	if ([val isKindOfClass:[NSNumber class]]) {
		return [val boolValue];
	}
	return defaultValue;
}

int64_t RNArchiveOptionInt64(NSDictionary * _Nullable options, NSString *key, int64_t defaultValue) {
	id val = options[key];
	if ([val isKindOfClass:[NSNumber class]]) {
		return [val longLongValue];
	}
	return defaultValue;
}

NSString *RNArchiveOptionString(NSDictionary * _Nullable options, NSString *key, NSString *defaultValue) {
	id val = options[key];
	if ([val isKindOfClass:[NSString class]] && [(NSString *)val length] > 0) {
		return (NSString *)val;
	}
	return defaultValue;
}
