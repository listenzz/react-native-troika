#import "RNArchiveModule.h"
#import "RNArchiveGzip.h"
#import "RNArchiveTar.h"
#import "RNArchiveUtils.h"
#import "RNArchiveZip.h"

#import <os/lock.h>

@implementation RNArchiveModule {
	dispatch_queue_t _ioQueue;
	os_unfair_lock _tasksLock;
	NSMutableDictionary<NSString *, RNArchiveTaskContext *> *_tasks;
	BOOL _invalidated;
}

RCT_EXPORT_MODULE(RNArchive)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_ioQueue = dispatch_queue_create("com.sdcx.archive.io", DISPATCH_QUEUE_CONCURRENT);
		_tasksLock = OS_UNFAIR_LOCK_INIT;
		_tasks = [NSMutableDictionary dictionary];
	}
	return self;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeArchiveSpecJSI>(params);
}

- (BOOL)_isInvalidated {
	os_unfair_lock_lock(&_tasksLock);
	BOOL inv = _invalidated;
	os_unfair_lock_unlock(&_tasksLock);
	return inv;
}

- (void)_emitProgress:(NSString *)taskId
			operation:(NSString *)operation
		 currentEntry:(NSString *)currentEntry
	 processedEntries:(int64_t)processedEntries
		 totalEntries:(int64_t)totalEntries
	   processedBytes:(int64_t)processedBytes
		   totalBytes:(int64_t)totalBytes
			 progress:(double)progress {
	if (![self _isInvalidated] && self->_eventEmitterCallback) {
		[self emitOnArchiveProgress:@{
			@"taskId": taskId,
			@"operation": operation,
			@"currentEntry": currentEntry ?: @"",
			@"processedEntries": @((double)processedEntries),
			@"totalEntries": @((double)totalEntries),
			@"processedBytes": @((double)processedBytes),
			@"totalBytes": @((double)totalBytes),
			@"progress": @(progress),
		}];
	}
}

- (RNArchiveTaskContext * _Nullable)_registerTask:(NSString *)taskId
										operation:(NSString *)operation
										  options:(NSDictionary * _Nullable)options
										   reject:(RCTPromiseRejectBlock)reject {
	BOOL emitProgress = RNArchiveOptionBool(options, @"emitProgress", NO);
	int64_t intervalMs = RNArchiveOptionInt64(options, @"progressIntervalMs", 100);
	__weak RNArchiveModule *weakSelf = self;

	RNArchiveTaskContext *ctx = [[RNArchiveTaskContext alloc]
		initWithTaskId:taskId
			 operation:operation
		  emitProgress:emitProgress
	progressIntervalMs:intervalMs
			onProgress:^(NSString *tid, NSString *op, NSString *entry, int64_t procEntries, int64_t totEntries, int64_t procBytes, int64_t totBytes, double progress) {
				__strong RNArchiveModule *strongSelf = weakSelf;
				if (strongSelf != nil) {
					[strongSelf _emitProgress:tid
									operation:op
								 currentEntry:entry
							 processedEntries:procEntries
								 totalEntries:totEntries
							   processedBytes:procBytes
								   totalBytes:totBytes
									 progress:progress];
				}
			}];

	os_unfair_lock_lock(&_tasksLock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_tasksLock);
		reject(@"ECANCELLED", @"Archive module invalidated", nil);
		return nil;
	}
	_tasks[taskId] = ctx;
	os_unfair_lock_unlock(&_tasksLock);
	return ctx;
}

- (void)_unregisterTask:(NSString *)taskId {
	os_unfair_lock_lock(&_tasksLock);
	[_tasks removeObjectForKey:taskId];
	os_unfair_lock_unlock(&_tasksLock);
}

- (void)detectFormat:(NSString *)path
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	if ([self _isInvalidated]) {
		reject(@"ECANCELLED", @"Archive module invalidated", nil);
		return;
	}
	NSString *copiedPath = [path copy];
	dispatch_async(_ioQueue, ^{
		if ([self _isInvalidated]) {
			reject(@"ECANCELLED", @"Archive module invalidated", nil);
			return;
		}
		NSError *error = nil;
		NSString *format = RNArchiveDetectFormat(copiedPath, &error);
		if (format == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(format);
	});
}

- (void)listEntries:(NSString *)taskId
			 source:(NSString *)source
			options:(NSDictionary *)options
			resolve:(RCTPromiseResolveBlock)resolve
			 reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSString *copiedSource = [source copy];
	NSDictionary *copiedOptions = [options copy];
	RNArchiveTaskContext *ctx = [self _registerTask:copiedTaskId operation:@"list" options:nil reject:reject];
	if (ctx == nil) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		if (![ctx checkCancelled:&error]) {
			[self _unregisterTask:copiedTaskId];
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSString *requestedFormat = RNArchiveOptionString(copiedOptions, @"format", @"auto");
		NSString *format = requestedFormat;
		if ([requestedFormat isEqualToString:@"auto"]) {
			format = RNArchiveDetectFormat(copiedSource, &error);
			if (format == nil) {
				[self _unregisterTask:copiedTaskId];
				reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
		} else if (![requestedFormat isEqualToString:@"zip"] &&
				   ![requestedFormat isEqualToString:@"tar"] &&
				   ![requestedFormat isEqualToString:@"tar.gz"]) {
			[self _unregisterTask:copiedTaskId];
			reject(@"EINVAL", [NSString stringWithFormat:@"Invalid format option: %@", requestedFormat], nil);
			return;
		}

		NSArray<NSDictionary<NSString *, id> *> *entries = nil;
		if ([format isEqualToString:@"zip"]) {
			entries = RNArchiveListZipEntries(copiedSource, copiedOptions, ctx, &error);
		} else if ([format isEqualToString:@"tar"]) {
			entries = RNArchiveListTarEntries(copiedSource, NO, copiedOptions, ctx, &error);
		} else if ([format isEqualToString:@"tar.gz"]) {
			entries = RNArchiveListTarEntries(copiedSource, YES, copiedOptions, ctx, &error);
		} else if ([format isEqualToString:@"gzip"]) {
			error = RNArchiveMakeError(@"EINVAL", @"Single-file GZIP archive does not contain entries");
		} else {
			error = RNArchiveMakeError(@"EUNSUPPORTED", [NSString stringWithFormat:@"Unsupported archive format: %@", format]);
		}

		[self _unregisterTask:copiedTaskId];
		if (entries == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(entries);
	});
}

- (void)createArchive:(NSString *)taskId
			   format:(NSString *)format
			  sources:(NSArray *)sources
		  destination:(NSString *)destination
			  options:(NSDictionary *)options
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSString *copiedFormat = [format copy];
	NSArray<NSString *> *copiedSources = [sources copy];
	NSString *copiedDest = [destination copy];
	NSDictionary *copiedOptions = [options copy];

	if (![copiedFormat isEqualToString:@"zip"] &&
		![copiedFormat isEqualToString:@"tar"] &&
		![copiedFormat isEqualToString:@"tar.gz"]) {
		reject(@"EINVAL", [NSString stringWithFormat:@"Unsupported archive creation format: %@", copiedFormat], nil);
		return;
	}

	RNArchiveTaskContext *ctx = [self _registerTask:copiedTaskId operation:copiedFormat options:copiedOptions reject:reject];
	if (ctx == nil) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSDictionary<NSString *, id> *result = nil;
		if ([ctx checkCancelled:&error]) {
			if ([copiedFormat isEqualToString:@"zip"]) {
				result = RNArchiveCreateZip(copiedSources, copiedDest, copiedOptions, ctx, &error);
			} else if ([copiedFormat isEqualToString:@"tar"]) {
				result = RNArchiveCreateTar(copiedSources, copiedDest, NO, copiedOptions, ctx, &error);
			} else {
				result = RNArchiveCreateTar(copiedSources, copiedDest, YES, copiedOptions, ctx, &error);
			}
		}

		[self _unregisterTask:copiedTaskId];
		if (result == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(result);
	});
}

- (void)extract:(NSString *)taskId
		 source:(NSString *)source
	destination:(NSString *)destination
		options:(NSDictionary *)options
		resolve:(RCTPromiseResolveBlock)resolve
		 reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSString *copiedSource = [source copy];
	NSString *copiedDest = [destination copy];
	NSDictionary *copiedOptions = [options copy];
	RNArchiveTaskContext *ctx = [self _registerTask:copiedTaskId operation:@"unzip" options:copiedOptions reject:reject];
	if (ctx == nil) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		if (![ctx checkCancelled:&error]) {
			[self _unregisterTask:copiedTaskId];
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}

		NSString *requestedFormat = RNArchiveOptionString(copiedOptions, @"format", @"auto");
		NSString *format = requestedFormat;
		if ([requestedFormat isEqualToString:@"auto"]) {
			format = RNArchiveDetectFormat(copiedSource, &error);
			if (format == nil) {
				[self _unregisterTask:copiedTaskId];
				reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
				return;
			}
		} else if (![requestedFormat isEqualToString:@"zip"] &&
				   ![requestedFormat isEqualToString:@"tar"] &&
				   ![requestedFormat isEqualToString:@"tar.gz"]) {
			[self _unregisterTask:copiedTaskId];
			reject(@"EINVAL", [NSString stringWithFormat:@"Invalid format option: %@", requestedFormat], nil);
			return;
		}

		if ([format isEqualToString:@"tar"]) {
			[ctx updateOperation:@"untar"];
		} else if ([format isEqualToString:@"tar.gz"]) {
			[ctx updateOperation:@"untar.gz"];
		} else if ([format isEqualToString:@"zip"]) {
			[ctx updateOperation:@"unzip"];
		} else if ([format isEqualToString:@"gzip"]) {
			[self _unregisterTask:copiedTaskId];
			reject(@"EINVAL", @"Source is a single-file GZIP stream; use gunzip() instead of extract()", nil);
			return;
		} else {
			[self _unregisterTask:copiedTaskId];
			reject(@"EUNSUPPORTED", [NSString stringWithFormat:@"Unsupported or unrecognized archive format: %@", format], nil);
			return;
		}

		NSDictionary<NSString *, id> *result = nil;
		if ([format isEqualToString:@"zip"]) {
			result = RNArchiveUnzipFile(copiedSource, copiedDest, copiedOptions, ctx, &error);
		} else if ([format isEqualToString:@"tar"]) {
			result = RNArchiveExtractTar(copiedSource, copiedDest, NO, copiedOptions, ctx, &error);
		} else {
			result = RNArchiveExtractTar(copiedSource, copiedDest, YES, copiedOptions, ctx, &error);
		}

		[self _unregisterTask:copiedTaskId];
		if (result == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(result);
	});
}

- (void)gzip:(NSString *)taskId
	  source:(NSString *)source
 destination:(NSString *)destination
	 options:(NSDictionary *)options
	 resolve:(RCTPromiseResolveBlock)resolve
	  reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSString *copiedSource = [source copy];
	NSString *copiedDest = [destination copy];
	NSDictionary *copiedOptions = [options copy];
	RNArchiveTaskContext *ctx = [self _registerTask:copiedTaskId operation:@"gzip" options:copiedOptions reject:reject];
	if (ctx == nil) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSDictionary<NSString *, id> *result = nil;
		if ([ctx checkCancelled:&error]) {
			result = RNArchiveGzipFile(copiedSource, copiedDest, copiedOptions, ctx, &error);
		}
		[self _unregisterTask:copiedTaskId];
		if (result == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(result);
	});
}

- (void)gunzip:(NSString *)taskId
		source:(NSString *)source
   destination:(NSString *)destination
	   options:(NSDictionary *)options
	   resolve:(RCTPromiseResolveBlock)resolve
		reject:(RCTPromiseRejectBlock)reject {
	NSString *copiedTaskId = [taskId copy];
	NSString *copiedSource = [source copy];
	NSString *copiedDest = [destination copy];
	NSDictionary *copiedOptions = [options copy];
	RNArchiveTaskContext *ctx = [self _registerTask:copiedTaskId operation:@"gunzip" options:copiedOptions reject:reject];
	if (ctx == nil) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		NSError *error = nil;
		NSDictionary<NSString *, id> *result = nil;
		if ([ctx checkCancelled:&error]) {
			result = RNArchiveGunzipFile(copiedSource, copiedDest, copiedOptions, ctx, &error);
		}
		[self _unregisterTask:copiedTaskId];
		if (result == nil) {
			reject(RNArchiveErrorCodeFromNSError(error), error.localizedDescription, error);
			return;
		}
		resolve(result);
	});
}

- (void)cancelTask:(NSString *)taskId {
	RNArchiveTaskContext *ctx = nil;
	os_unfair_lock_lock(&_tasksLock);
	ctx = _tasks[taskId];
	os_unfair_lock_unlock(&_tasksLock);

	if (ctx != nil) {
		[ctx cancel];
	}
}

- (void)invalidate {
	NSArray<RNArchiveTaskContext *> *activeTasks = nil;
	os_unfair_lock_lock(&_tasksLock);
	_invalidated = YES;
	activeTasks = [_tasks allValues];
	[_tasks removeAllObjects];
	os_unfair_lock_unlock(&_tasksLock);

	for (RNArchiveTaskContext *ctx in activeTasks) {
		[ctx cancel];
	}
}

@end
