#import "RNFileSystemModule.h"
#import "RNFileSystemBackgroundTransfer.h"
#import "RNFileSystemTransfer.h"
#import "RNFileSystemUtils.h"

#import <errno.h>
#import <fcntl.h>
#import <os/lock.h>
#import <unistd.h>

@implementation RNFileSystemModule {
	dispatch_queue_t _ioQueue;
	os_unfair_lock _tasksLock;
	NSMutableDictionary<NSString *, id<RNFileSystemCancellableTask>> *_tasks;
	NSString *_bgListenerToken;
	BOOL _invalidated;
}

RCT_EXPORT_MODULE(RNFileSystem)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_ioQueue = dispatch_queue_create("com.sdcx.filesystem.io", DISPATCH_QUEUE_CONCURRENT);
		_tasksLock = OS_UNFAIR_LOCK_INIT;
		_tasks = [NSMutableDictionary dictionary];
		__weak RNFileSystemModule *weakSelf = self;
		_bgListenerToken = [[RNFileSystemBackgroundTransfer sharedManager]
			addEventListener:^(NSString *eventType, NSDictionary<NSString *, id> *taskSnapshot) {
				__strong RNFileSystemModule *strongSelf = weakSelf;
				if (strongSelf != nil) {
					[strongSelf _emitBackgroundEvent:eventType task:taskSnapshot];
				}
			}];
	}
	return self;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeFileSystemSpecJSI>(params);
}

- (facebook::react::ModuleConstants<JS::NativeFileSystem::Constants>)getConstants {
	NSString *docDir = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES).firstObject ?: @"";
	NSString *cacheDir = NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES).firstObject ?: @"";
	NSString *tempDir = RNFileSystemTrimTrailingSlash(NSTemporaryDirectory() ?: @"");
	NSString *libraryDir = NSSearchPathForDirectoriesInDomains(NSLibraryDirectory, NSUserDomainMask, YES).firstObject ?: @"";
	NSString *bundleDir = RNFileSystemTrimTrailingSlash([NSBundle mainBundle].bundlePath ?: @"");

	return facebook::react::typedConstants<JS::NativeFileSystem::Constants>({
		.documentDir = RNFileSystemTrimTrailingSlash(docDir),
		.cacheDir = RNFileSystemTrimTrailingSlash(cacheDir),
		.temporaryDir = tempDir,
		.libraryDir = RNFileSystemTrimTrailingSlash(libraryDir),
		.mainBundleDir = bundleDir,
		.externalDocumentDir = @"",
		.externalCacheDir = @"",
	});
}

- (facebook::react::ModuleConstants<JS::NativeFileSystem::Constants>)constantsToExport {
	return [self getConstants];
}

- (void)_emitProgress:(NSString *)taskId
			direction:(NSString *)direction
	 bytesTransferred:(int64_t)bytesTransferred
		   totalBytes:(int64_t)totalBytes
			 progress:(double)progress {
	os_unfair_lock_lock(&_tasksLock);
	BOOL active = !_invalidated;
	os_unfair_lock_unlock(&_tasksLock);

	if (active && self->_eventEmitterCallback) {
		[self emitOnTransferProgress:@{
			@"taskId": taskId,
			@"direction": direction,
			@"bytesTransferred": @((double)bytesTransferred),
			@"totalBytes": @((double)totalBytes),
			@"progress": @(progress),
		}];
	}
}

- (void)_emitBackgroundEvent:(NSString *)eventType
						task:(NSDictionary<NSString *, id> *)taskSnapshot {
	os_unfair_lock_lock(&_tasksLock);
	BOOL active = !_invalidated;
	os_unfair_lock_unlock(&_tasksLock);

	if (active && self->_eventEmitterCallback) {
		[self emitOnBackgroundTransferEvent:@{
			@"type": eventType,
			@"task": taskSnapshot,
		}];
	}
}

- (nullable NSString *)_currentOwnerToken {
	os_unfair_lock_lock(&_tasksLock);
	NSString *token = _invalidated ? nil : _bgListenerToken;
	os_unfair_lock_unlock(&_tasksLock);
	return token;
}

- (void)exists:(NSString *)path
	   resolve:(RCTPromiseResolveBlock)resolve
		reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			resolve(@NO);
			return;
		}
		BOOL exists = [[NSFileManager defaultManager] fileExistsAtPath:normalized];
		resolve(@(exists));
	});
}

- (void)stat:(NSString *)path
	 resolve:(RCTPromiseResolveBlock)resolve
	  reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSDictionary<NSString *, id> *statDict = RNFileSystemBuildStatDictionary(normalized, &error);
		if (statDict == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(statDict);
	});
}

- (void)readDir:(NSString *)path
		resolve:(RCTPromiseResolveBlock)resolve
		 reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSFileManager *fm = [NSFileManager defaultManager];
		BOOL isDir = NO;
		if (![fm fileExistsAtPath:normalized isDirectory:&isDir]) {
			NSError *err = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"Directory does not exist: %@", normalized]);
			reject(@"ENOENT", err.localizedDescription, err);
			return;
		}
		if (!isDir) {
			NSError *err = RNFileSystemMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Path is not a directory: %@", normalized]);
			reject(@"ENOTDIR", err.localizedDescription, err);
			return;
		}

		NSArray<NSString *> *names = [fm contentsOfDirectoryAtPath:normalized error:&error];
		if (names == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSMutableArray<NSDictionary<NSString *, id> *> *items = [NSMutableArray arrayWithCapacity:names.count];
		for (NSString *name in names) {
			NSString *childPath = [normalized stringByAppendingPathComponent:name];
			NSDictionary<NSString *, id> *entry = RNFileSystemBuildDirEntryStatDictionary(childPath);
			if (entry != nil) {
				[items addObject:entry];
			}
		}
		resolve(items);
	});
}

- (void)mkdir:(NSString *)path
	recursive:(BOOL)recursive
excludeFromBackup:(BOOL)excludeFromBackup
	  resolve:(RCTPromiseResolveBlock)resolve
	   reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSFileManager *fm = [NSFileManager defaultManager];
		BOOL isDir = NO;
		if ([fm fileExistsAtPath:normalized isDirectory:&isDir]) {
			if (!isDir) {
				NSError *err = RNFileSystemMakeError(@"EEXIST", [NSString stringWithFormat:@"File already exists at path: %@", normalized]);
				reject(@"EEXIST", err.localizedDescription, err);
				return;
			}
		} else {
			if (![fm createDirectoryAtPath:normalized
			   withIntermediateDirectories:recursive
								attributes:nil
									 error:&error]) {
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
		}

		if (excludeFromBackup) {
			NSURL *dirURL = [NSURL fileURLWithPath:normalized isDirectory:YES];
			[dirURL setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
		}
		resolve(nil);
	});
}

- (void)unlink:(NSString *)path
	 recursive:(BOOL)recursive
ignoreNotFound:(BOOL)ignoreNotFound
	   resolve:(RCTPromiseResolveBlock)resolve
		reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSFileManager *fm = [NSFileManager defaultManager];
		// Use lstat-based attributesOfItemAtPath so symlinks (including broken symlinks) are unlinked directly without traversing targets.
		NSDictionary<NSFileAttributeKey, id> *attrs = [fm attributesOfItemAtPath:normalized error:&error];
		if (attrs == nil) {
			if (ignoreNotFound && [RNFileSystemErrorCodeFromNSError(error) isEqualToString:@"ENOENT"]) {
				resolve(nil);
			} else {
				NSString *code = RNFileSystemErrorCodeFromNSError(error);
				reject(code, error.localizedDescription ?: code, error);
			}
			return;
		}
		BOOL isDir = [attrs[NSFileType] isEqualToString:NSFileTypeDirectory];
		if (isDir && !recursive) {
			NSError *listError = nil;
			NSArray<NSString *> *children = [fm contentsOfDirectoryAtPath:normalized error:&listError];
			if (children == nil) {
				reject(RNFileSystemErrorCodeFromNSError(listError), listError.localizedDescription, listError);
				return;
			}
			if (children.count > 0) {
				NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Directory is not empty: %@", normalized]);
				reject(@"EISDIR", err.localizedDescription, err);
				return;
			}
		}
		if (![fm removeItemAtPath:normalized error:&error]) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(nil);
	});
}

- (void)copyFile:(NSString *)source
	 destination:(NSString *)destination
	   overwrite:(BOOL)overwrite
createParentDirectories:(BOOL)createParentDirectories
		 resolve:(RCTPromiseResolveBlock)resolve
		  reject:(RCTPromiseRejectBlock)reject {
	NSString *rawSrc = [source copy];
	NSString *rawDst = [destination copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *srcPath = RNFileSystemNormalizePath(rawSrc, &error);
		if (srcPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSString *dstPath = RNFileSystemNormalizePath(rawDst, &error);
		if (dstPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSFileManager *fm = [NSFileManager defaultManager];
		NSDictionary<NSFileAttributeKey, id> *srcAttrs = [fm attributesOfItemAtPath:srcPath error:nil];
		if (srcAttrs == nil) {
			NSError *err = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"Source does not exist: %@", srcPath]);
			reject(@"ENOENT", err.localizedDescription, err);
			return;
		}
		if ([[srcPath stringByStandardizingPath] isEqualToString:[dstPath stringByStandardizingPath]]) {
			resolve(nil);
			return;
		}

		BOOL srcIsDir = [srcAttrs[NSFileType] isEqualToString:NSFileTypeDirectory];
		if (srcIsDir && RNFileSystemPathIsInsideOrEqual(srcPath, dstPath)) {
			NSError *err = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Cannot copy directory into itself: %@ -> %@", srcPath, dstPath]);
			reject(@"EINVAL", err.localizedDescription, err);
			return;
		}

		NSDictionary<NSFileAttributeKey, id> *dstAttrs = [fm attributesOfItemAtPath:dstPath error:nil];
		BOOL dstExists = (dstAttrs != nil);
		BOOL dstIsDir = dstExists && [dstAttrs[NSFileType] isEqualToString:NSFileTypeDirectory];
		if (dstExists && !overwrite) {
			NSError *err = RNFileSystemMakeError(@"EEXIST", [NSString stringWithFormat:@"Destination already exists: %@", dstPath]);
			reject(@"EEXIST", err.localizedDescription, err);
			return;
		}
		if (!srcIsDir && dstIsDir) {
			NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", dstPath]);
			reject(@"EISDIR", err.localizedDescription, err);
			return;
		}
		if (srcIsDir && dstExists && !dstIsDir) {
			NSError *err = RNFileSystemMakeError(@"ENOTDIR", [NSString stringWithFormat:@"Destination is not a directory: %@", dstPath]);
			reject(@"ENOTDIR", err.localizedDescription, err);
			return;
		}
		if (srcIsDir && dstIsDir && RNFileSystemPathIsInsideOrEqual(dstPath, srcPath)) {
			NSError *err = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Cannot overwrite ancestor directory: %@ -> %@", srcPath, dstPath]);
			reject(@"EINVAL", err.localizedDescription, err);
			return;
		}
		if (createParentDirectories && !RNFileSystemEnsureParentDirectory(dstPath, &error)) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		if (!dstExists) {
			if (![fm copyItemAtPath:srcPath toPath:dstPath error:&error]) {
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
			resolve(nil);
			return;
		}

		NSString *tempPath = RNFileSystemSiblingTempPath(dstPath, @"copy");
		if (![fm copyItemAtPath:srcPath toPath:tempPath error:&error]) {
			[fm removeItemAtPath:tempPath error:nil];
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		if (!RNFileSystemAtomicReplace(tempPath, dstPath, YES, &error)) {
			[fm removeItemAtPath:tempPath error:nil];
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(nil);
	});
}

- (void)moveFile:(NSString *)source
	 destination:(NSString *)destination
	   overwrite:(BOOL)overwrite
createParentDirectories:(BOOL)createParentDirectories
		 resolve:(RCTPromiseResolveBlock)resolve
		  reject:(RCTPromiseRejectBlock)reject {
	NSString *rawSrc = [source copy];
	NSString *rawDst = [destination copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *srcPath = RNFileSystemNormalizePath(rawSrc, &error);
		if (srcPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSString *dstPath = RNFileSystemNormalizePath(rawDst, &error);
		if (dstPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSFileManager *fm = [NSFileManager defaultManager];
		NSDictionary<NSFileAttributeKey, id> *srcAttrs = [fm attributesOfItemAtPath:srcPath error:nil];
		if (srcAttrs == nil) {
			NSError *err = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"Source does not exist: %@", srcPath]);
			reject(@"ENOENT", err.localizedDescription, err);
			return;
		}
		if ([[srcPath stringByStandardizingPath] isEqualToString:[dstPath stringByStandardizingPath]]) {
			resolve(nil);
			return;
		}
		BOOL srcIsDir = [srcAttrs[NSFileType] isEqualToString:NSFileTypeDirectory];
		if (srcIsDir && RNFileSystemPathIsInsideOrEqual(srcPath, dstPath)) {
			NSError *err = RNFileSystemMakeError(@"EINVAL", [NSString stringWithFormat:@"Cannot move directory into itself: %@ -> %@", srcPath, dstPath]);
			reject(@"EINVAL", err.localizedDescription, err);
			return;
		}
		if (createParentDirectories && !RNFileSystemEnsureParentDirectory(dstPath, &error)) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		if (!RNFileSystemAtomicReplace(srcPath, dstPath, overwrite, &error)) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(nil);
	});
}

- (void)readFile:(NSString *)path
		encoding:(NSString *)encoding
		 resolve:(RCTPromiseResolveBlock)resolve
		  reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	NSString *enc = [encoding copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSFileManager *fm = [NSFileManager defaultManager];
		BOOL isDir = NO;
		if (![fm fileExistsAtPath:normalized isDirectory:&isDir]) {
			NSError *err = RNFileSystemMakeError(@"ENOENT", [NSString stringWithFormat:@"File does not exist: %@", normalized]);
			reject(@"ENOENT", err.localizedDescription, err);
			return;
		}
		if (isDir) {
			NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", normalized]);
			reject(@"EISDIR", err.localizedDescription, err);
			return;
		}

		NSData *data = [NSData dataWithContentsOfFile:normalized options:NSDataReadingMappedIfSafe error:&error];
		if (data == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSString *decoded = RNFileSystemDecodeData(data, enc, &error);
		if (decoded == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(decoded);
	});
}

- (void)writeFile:(NSString *)path
		 contents:(NSString *)contents
		 encoding:(NSString *)encoding
		   atomic:(BOOL)atomic
createParentDirectories:(BOOL)createParentDirectories
		  resolve:(RCTPromiseResolveBlock)resolve
		   reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	NSString *rawContents = [contents copy];
	NSString *enc = [encoding copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		if (RNFileSystemIsExistingDirectory(normalized)) {
			NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", normalized]);
			reject(@"EISDIR", err.localizedDescription, err);
			return;
		}
		NSData *data = RNFileSystemEncodeString(rawContents, enc, &error);
		if (data == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		if (createParentDirectories && !RNFileSystemEnsureParentDirectory(normalized, &error)) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		if (atomic) {
			NSString *tempPath = RNFileSystemSiblingTempPath(normalized, @"write");
			if (!RNFileSystemWriteDataWithSync(data, tempPath, &error)) {
				[[NSFileManager defaultManager] removeItemAtPath:tempPath error:nil];
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
			if (!RNFileSystemAtomicReplace(tempPath, normalized, YES, &error)) {
				[[NSFileManager defaultManager] removeItemAtPath:tempPath error:nil];
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
		} else {
			if (!RNFileSystemWriteDataWithSync(data, normalized, &error)) {
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
		}
		resolve(nil);
	});
}

- (void)appendFile:(NSString *)path
		  contents:(NSString *)contents
		  encoding:(NSString *)encoding
createParentDirectories:(BOOL)createParentDirectories
		   resolve:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	NSString *rawContents = [contents copy];
	NSString *enc = [encoding copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		if (RNFileSystemIsExistingDirectory(normalized)) {
			NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Path is a directory: %@", normalized]);
			reject(@"EISDIR", err.localizedDescription, err);
			return;
		}
		NSData *data = RNFileSystemEncodeString(rawContents, enc, &error);
		if (data == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		if (createParentDirectories && !RNFileSystemEnsureParentDirectory(normalized, &error)) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		// Use POSIX O_APPEND so concurrent appendFile calls on _ioQueue never overwrite each other.
		int fd = open(normalized.fileSystemRepresentation, O_WRONLY | O_CREAT | O_APPEND, 0644);
		if (fd < 0) {
			int err = errno;
			NSError *posixErr = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
				NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed to open file for appending (%s): %@", strerror(err), normalized],
			}];
			reject(RNFileSystemErrorCodeFromNSError(posixErr), posixErr.localizedDescription, posixErr);
			return;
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
				NSError *posixErr = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
					NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed appending to file (%s): %@", strerror(err), normalized],
				}];
				reject(RNFileSystemErrorCodeFromNSError(posixErr), posixErr.localizedDescription, posixErr);
				return;
			}
			offset += (NSUInteger)written;
			remaining -= (NSUInteger)written;
		}

		if (close(fd) != 0) {
			int err = errno;
			NSError *posixErr = [NSError errorWithDomain:NSPOSIXErrorDomain code:err userInfo:@{
				NSLocalizedDescriptionKey: [NSString stringWithFormat:@"Failed closing appended file (%s): %@", strerror(err), normalized],
			}];
			reject(RNFileSystemErrorCodeFromNSError(posixErr), posixErr.localizedDescription, posixErr);
			return;
		}
		resolve(nil);
	});
}

- (void)concatFiles:(NSArray *)sources
		destination:(NSString *)destination
		  separator:(NSString *)separator
		  overwrite:(BOOL)overwrite
createParentDirectories:(BOOL)createParentDirectories
			resolve:(RCTPromiseResolveBlock)resolve
			 reject:(RCTPromiseRejectBlock)reject {
	NSArray<NSString *> *copiedSources = [sources copy];
	NSString *copiedDest = [destination copy];
	NSString *copiedSep = [separator copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSNumber *written = RNFileSystemConcatFiles(copiedSources,
													copiedDest,
													copiedSep,
													overwrite,
													createParentDirectories,
													&error);
		if (written == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(written);
	});
}

- (void)hash:(NSString *)path
   algorithm:(NSString *)algorithm
	 resolve:(RCTPromiseResolveBlock)resolve
	  reject:(RCTPromiseRejectBlock)reject {
	NSString *rawPath = [path copy];
	NSString *algo = [algorithm copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *normalized = RNFileSystemNormalizePath(rawPath, &error);
		if (normalized == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSString *digest = RNFileSystemHashFile(normalized, algo, &error);
		if (digest == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(digest);
	});
}

- (void)readAsset:(NSString *)assetPath
		 encoding:(NSString *)encoding
		  resolve:(RCTPromiseResolveBlock)resolve
		   reject:(RCTPromiseRejectBlock)reject {
	NSString *rawAsset = [assetPath copy];
	NSString *enc = [encoding copy];
	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSString *resolvedPath = RNFileSystemResolveAssetPath(rawAsset, &error);
		if (resolvedPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSData *data = [NSData dataWithContentsOfFile:resolvedPath options:NSDataReadingMappedIfSafe error:&error];
		if (data == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		NSString *decoded = RNFileSystemDecodeData(data, enc, &error);
		if (decoded == nil) {
			reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(decoded);
	});
}

- (void)getStorageInfo:(RCTPromiseResolveBlock)resolve
				reject:(RCTPromiseRejectBlock)reject {
	dispatch_async(_ioQueue, ^{
		NSString *docDir = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES).firstObject ?: NSHomeDirectory();
		NSURL *docURL = [NSURL fileURLWithPath:docDir isDirectory:YES];
		NSError *error = nil;
		NSDictionary<NSURLResourceKey, id> *values =
			[docURL resourceValuesForKeys:@[NSURLVolumeAvailableCapacityForImportantUsageKey, NSURLVolumeTotalCapacityKey]
									error:&error];
		if (values == nil) {
			NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfFileSystemForPath:docDir error:&error];
			if (attrs == nil) {
				reject(RNFileSystemErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
			resolve(@{
				@"freeBytes": @([attrs[NSFileSystemFreeSize] doubleValue]),
				@"totalBytes": @([attrs[NSFileSystemSize] doubleValue]),
			});
			return;
		}
		double freeBytes = [values[NSURLVolumeAvailableCapacityForImportantUsageKey] doubleValue];
		double totalBytes = [values[NSURLVolumeTotalCapacityKey] doubleValue];
		resolve(@{
			@"freeBytes": @(freeBytes),
			@"totalBytes": @(totalBytes),
		});
	});
}

- (void)downloadFile:(NSString *)taskId
			 options:(NSDictionary *)options
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSDictionary *copiedOptions = [options copy];
	__weak RNFileSystemModule *weakSelf = self;

	RNFileSystemDownloadTask *task = [[RNFileSystemDownloadTask alloc]
		initWithTaskId:copiedTaskId
			   options:copiedOptions
			onProgress:^(NSString *tid, NSString *direction, int64_t bytes, int64_t total, double progress) {
				__strong RNFileSystemModule *strongSelf = weakSelf;
				if (strongSelf != nil) {
					[strongSelf _emitProgress:tid direction:direction bytesTransferred:bytes totalBytes:total progress:progress];
				}
			}
			   resolve:^(NSDictionary<NSString *, id> *result) {
				   resolve(result);
			   }
				reject:^(NSString *code, NSString *message, NSError * _Nullable error) {
					reject(code, message, error);
				}
			  onFinish:^(NSString *tid) {
				  __strong RNFileSystemModule *strongSelf = weakSelf;
				  if (strongSelf != nil) {
					  os_unfair_lock_lock(&strongSelf->_tasksLock);
					  [strongSelf->_tasks removeObjectForKey:tid];
					  os_unfair_lock_unlock(&strongSelf->_tasksLock);
				  }
			  }];

	os_unfair_lock_lock(&_tasksLock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_tasksLock);
		reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
		return;
	}
	_tasks[copiedTaskId] = task;
	os_unfair_lock_unlock(&_tasksLock);

	[task start];
}

- (void)uploadFile:(NSString *)taskId
		   options:(NSDictionary *)options
		   resolve:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSDictionary *copiedOptions = [options copy];
	__weak RNFileSystemModule *weakSelf = self;

	RNFileSystemUploadTask *task = [[RNFileSystemUploadTask alloc]
		initWithTaskId:copiedTaskId
			   options:copiedOptions
			onProgress:^(NSString *tid, NSString *direction, int64_t bytes, int64_t total, double progress) {
				__strong RNFileSystemModule *strongSelf = weakSelf;
				if (strongSelf != nil) {
					[strongSelf _emitProgress:tid direction:direction bytesTransferred:bytes totalBytes:total progress:progress];
				}
			}
			   resolve:^(NSDictionary<NSString *, id> *result) {
				   resolve(result);
			   }
				reject:^(NSString *code, NSString *message, NSError * _Nullable error) {
					reject(code, message, error);
				}
			  onFinish:^(NSString *tid) {
				  __strong RNFileSystemModule *strongSelf = weakSelf;
				  if (strongSelf != nil) {
					  os_unfair_lock_lock(&strongSelf->_tasksLock);
					  [strongSelf->_tasks removeObjectForKey:tid];
					  os_unfair_lock_unlock(&strongSelf->_tasksLock);
				  }
			  }];

	os_unfair_lock_lock(&_tasksLock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_tasksLock);
		reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
		return;
	}
	_tasks[copiedTaskId] = task;
	os_unfair_lock_unlock(&_tasksLock);

	dispatch_async(_ioQueue, ^{
		[task start];
	});
}

- (void)cancelTask:(NSString *)taskId {
	id<RNFileSystemCancellableTask> task = nil;
	os_unfair_lock_lock(&_tasksLock);
	task = _tasks[taskId];
	os_unfair_lock_unlock(&_tasksLock);

	if (task != nil) {
		[task cancel];
	}
}

- (void)startBackgroundDownload:(NSString *)taskId
						options:(NSDictionary *)options
						resolve:(RCTPromiseResolveBlock)resolve
						 reject:(RCTPromiseRejectBlock)reject {
	NSString *owner = [self _currentOwnerToken];
	if (owner == nil) {
		reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
		return;
	}
	[[RNFileSystemBackgroundTransfer sharedManager] startDownloadWithTaskId:taskId
																	options:options
																 ownerToken:owner
																	resolve:resolve
																	 reject:reject];
}

- (void)startBackgroundUpload:(NSString *)taskId
					  options:(NSDictionary *)options
					  resolve:(RCTPromiseResolveBlock)resolve
					   reject:(RCTPromiseRejectBlock)reject {
	NSString *owner = [self _currentOwnerToken];
	if (owner == nil) {
		reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
		return;
	}
	[[RNFileSystemBackgroundTransfer sharedManager] startUploadWithTaskId:taskId
																  options:options
															   ownerToken:owner
																  resolve:resolve
																   reject:reject];
}

- (void)getBackgroundTasks:(RCTPromiseResolveBlock)resolve
					reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] getTasksWithResolve:resolve reject:reject];
}

- (void)getBackgroundTask:(NSString *)taskId
				  resolve:(RCTPromiseResolveBlock)resolve
				   reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] getTaskWithId:taskId resolve:resolve reject:reject];
}

- (void)pauseBackgroundTask:(NSString *)taskId
					resolve:(RCTPromiseResolveBlock)resolve
					 reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] pauseTaskWithId:taskId resolve:resolve reject:reject];
}

- (void)resumeBackgroundTask:(NSString *)taskId
					 resolve:(RCTPromiseResolveBlock)resolve
					  reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] resumeTaskWithId:taskId resolve:resolve reject:reject];
}

- (void)cancelBackgroundTask:(NSString *)taskId
					 resolve:(RCTPromiseResolveBlock)resolve
					  reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] cancelTaskWithId:taskId resolve:resolve reject:reject];
}

- (void)removeBackgroundTask:(NSString *)taskId
					 resolve:(RCTPromiseResolveBlock)resolve
					  reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] removeTaskWithId:taskId resolve:resolve reject:reject];
}

- (void)clearFinishedBackgroundTasks:(RCTPromiseResolveBlock)resolve
							  reject:(RCTPromiseRejectBlock)reject {
	[[RNFileSystemBackgroundTransfer sharedManager] clearFinishedTasksWithResolve:resolve reject:reject];
}

- (void)invalidate {
	NSArray<id<RNFileSystemCancellableTask>> *activeTasks = nil;
	NSString *listenerToken = nil;
	os_unfair_lock_lock(&_tasksLock);
	_invalidated = YES;
	activeTasks = [_tasks allValues];
	[_tasks removeAllObjects];
	listenerToken = _bgListenerToken;
	_bgListenerToken = nil;
	os_unfair_lock_unlock(&_tasksLock);

	if (listenerToken != nil) {
		[[RNFileSystemBackgroundTransfer sharedManager] removeEventListener:listenerToken];
		[[RNFileSystemBackgroundTransfer sharedManager] cancelEphemeralTasksForOwner:listenerToken];
	}
	// Cancel foreground and ephemeral one-shot tasks; persistent background transfers survive JS reload.
	for (id<RNFileSystemCancellableTask> task in activeTasks) {
		[task cancel];
	}
}

@end
