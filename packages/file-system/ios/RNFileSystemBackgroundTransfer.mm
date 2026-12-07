#import "RNFileSystemBackgroundTransfer.h"
#import "RNFileSystemUtils.h"

#import <os/lock.h>

static double RNFileSystemEpochMs(void) {
	return floor([[NSDate date] timeIntervalSince1970] * 1000.0);
}

static NSDictionary<NSString *, NSString *> *RNFileSystemNormalizeStringDictionary(id raw) {
	NSMutableDictionary<NSString *, NSString *> *result = [NSMutableDictionary dictionary];
	if (![raw isKindOfClass:[NSDictionary class]]) {
		return @{};
	}
	[(NSDictionary *)raw enumerateKeysAndObjectsUsingBlock:^(id key, id obj, BOOL *stop) {
		if (key != nil && obj != nil && obj != [NSNull null]) {
			result[[NSString stringWithFormat:@"%@", key]] = [NSString stringWithFormat:@"%@", obj];
		}
	}];
	return [result copy];
}

static BOOL RNFileSystemIsTerminalState(NSString *state) {
	return [state isEqualToString:@"completed"]
		|| [state isEqualToString:@"failed"]
		|| [state isEqualToString:@"cancelled"];
}

typedef void (^RNFileSystemPauseWaiter)(NSDictionary<NSString *, id> * _Nullable result,
										NSString * _Nullable errorCode,
										NSString * _Nullable errorMessage);

#pragma mark - Internal Record & Upload Response Buffer

@interface RNFileSystemBgTaskRecord : NSObject

@property (nonatomic, copy) NSString *taskId;
@property (nonatomic, copy) NSString *direction; // @"download" | @"upload"
@property (nonatomic, copy) NSString *state; // pending | running | paused | completed | failed | cancelled
@property (nonatomic, copy) NSString *url;
@property (nonatomic, copy) NSString *method;
@property (nonatomic, copy, nullable) NSString *destination;
@property (nonatomic, copy, nullable) NSString *filePath;
@property (nonatomic, copy) NSDictionary<NSString *, NSString *> *headers;
@property (nonatomic, copy) NSDictionary<NSString *, NSString *> *metadata;

@property (nonatomic, assign) BOOL atomic;
@property (nonatomic, assign) BOOL createParentDirectories;
@property (nonatomic, assign) double progressIntervalMs;
@property (nonatomic, assign) NSUInteger maxErrorBodyBytes;
@property (nonatomic, assign) NSUInteger maxResponseBodyBytes;
@property (nonatomic, assign) BOOL allowsCellular;
@property (nonatomic, assign) BOOL discretionary;
@property (nonatomic, assign) BOOL ephemeral;
@property (nonatomic, copy, nullable) NSString *ownerToken;

@property (nonatomic, copy) NSString *sessionIdentifier;
@property (nonatomic, copy, nullable) NSString *stagingFilePath;
@property (nonatomic, copy, nullable) NSString *resumeDataPath;

@property (nonatomic, assign) int64_t bytesTransferred;
@property (nonatomic, assign) int64_t totalBytes;
@property (nonatomic, assign) double progress;
@property (nonatomic, assign) double createdAt;
@property (nonatomic, assign) double updatedAt;

@property (nonatomic, copy, nullable) NSDictionary<NSString *, id> *downloadResult;
@property (nonatomic, copy, nullable) NSDictionary<NSString *, id> *uploadResult;
@property (nonatomic, copy, nullable) NSString *errorCode;
@property (nonatomic, copy, nullable) NSString *errorMessage;

- (NSDictionary<NSString *, id> *)toPersistedDictionary;
- (NSDictionary<NSString *, id> *)toPublicDictionary;
+ (nullable instancetype)fromPersistedDictionary:(NSDictionary<NSString *, id> *)dict;

@end

@implementation RNFileSystemBgTaskRecord

- (instancetype)init {
	if (self = [super init]) {
		_headers = @{};
		_metadata = @{};
		_atomic = YES;
		_createParentDirectories = YES;
		_progressIntervalMs = 100.0;
		_maxErrorBodyBytes = 16384;
		_maxResponseBodyBytes = 65536;
		_allowsCellular = YES;
		_discretionary = NO;
		_ephemeral = NO;
		_totalBytes = -1;
		_progress = -1.0;
	}
	return self;
}

- (BOOL)canPause {
	return [_direction isEqualToString:@"download"] && [_state isEqualToString:@"running"];
}

- (BOOL)canResume {
	return [_direction isEqualToString:@"download"]
		&& ([_state isEqualToString:@"paused"] || [_state isEqualToString:@"failed"]);
}

- (NSDictionary<NSString *, id> *)toPersistedDictionary {
	NSMutableDictionary<NSString *, id> *d = [NSMutableDictionary dictionaryWithDictionary:@{
		@"id": _taskId ?: @"",
		@"direction": _direction ?: @"download",
		@"state": _state ?: @"pending",
		@"url": _url ?: @"",
		@"method": _method ?: @"GET",
		@"headers": _headers ?: @{},
		@"metadata": _metadata ?: @{},
		@"atomic": @(_atomic),
		@"createParentDirectories": @(_createParentDirectories),
		@"progressIntervalMs": @(_progressIntervalMs),
		@"maxErrorBodyBytes": @((double)_maxErrorBodyBytes),
		@"maxResponseBodyBytes": @((double)_maxResponseBodyBytes),
		@"allowsCellular": @(_allowsCellular),
		@"discretionary": @(_discretionary),
		@"sessionIdentifier": _sessionIdentifier ?: @"",
		@"bytesTransferred": @((double)_bytesTransferred),
		@"totalBytes": @((double)_totalBytes),
		@"progress": @(_progress),
		@"createdAt": @(_createdAt),
		@"updatedAt": @(_updatedAt),
	}];
	if (_destination != nil) {
		d[@"destination"] = _destination;
	}
	if (_filePath != nil) {
		d[@"filePath"] = _filePath;
	}
	if (_stagingFilePath != nil) {
		d[@"stagingFilePath"] = _stagingFilePath;
	}
	if (_resumeDataPath != nil) {
		d[@"resumeDataPath"] = _resumeDataPath;
	}
	if (_downloadResult != nil) {
		d[@"downloadResult"] = _downloadResult;
	}
	if (_uploadResult != nil) {
		d[@"uploadResult"] = _uploadResult;
	}
	if (_errorCode != nil) {
		d[@"errorCode"] = _errorCode;
	}
	if (_errorMessage != nil) {
		d[@"errorMessage"] = _errorMessage;
	}
	return [d copy];
}

- (NSDictionary<NSString *, id> *)toPublicDictionary {
	NSMutableDictionary<NSString *, id> *d = [NSMutableDictionary dictionaryWithDictionary:@{
		@"id": _taskId ?: @"",
		@"direction": _direction ?: @"download",
		@"state": _state ?: @"pending",
		@"url": _url ?: @"",
		@"method": _method ?: @"GET",
		@"bytesTransferred": @((double)_bytesTransferred),
		@"totalBytes": @((double)_totalBytes),
		@"progress": @(_progress),
		@"canPause": @([self canPause]),
		@"canResume": @([self canResume]),
		@"metadata": _metadata ?: @{},
		@"createdAt": @(_createdAt),
		@"updatedAt": @(_updatedAt),
	}];
	if (_ephemeral) {
		d[@"ephemeral"] = @YES;
	}
	if (_destination != nil) {
		d[@"destination"] = _destination;
	}
	if (_filePath != nil) {
		d[@"filePath"] = _filePath;
	}
	if (_downloadResult != nil) {
		d[@"downloadResult"] = _downloadResult;
	}
	if (_uploadResult != nil) {
		d[@"uploadResult"] = _uploadResult;
	}
	if (_errorCode != nil) {
		d[@"errorCode"] = _errorCode;
	}
	if (_errorMessage != nil) {
		d[@"errorMessage"] = _errorMessage;
	}
	return [d copy];
}

+ (nullable instancetype)fromPersistedDictionary:(NSDictionary<NSString *, id> *)dict {
	if (![dict isKindOfClass:[NSDictionary class]]) {
		return nil;
	}
	NSString *tid = dict[@"id"];
	if (![tid isKindOfClass:[NSString class]] || tid.length == 0) {
		return nil;
	}
	RNFileSystemBgTaskRecord *r = [[RNFileSystemBgTaskRecord alloc] init];
	r.taskId = tid;
	r.direction = RNFileSystemOptionString(dict, @"direction", @"download");
	r.state = RNFileSystemOptionString(dict, @"state", @"failed");
	r.url = RNFileSystemOptionString(dict, @"url", @"");
	r.method = RNFileSystemOptionString(dict, @"method", @"GET");
	if ([dict[@"destination"] isKindOfClass:[NSString class]]) {
		r.destination = dict[@"destination"];
	}
	if ([dict[@"filePath"] isKindOfClass:[NSString class]]) {
		r.filePath = dict[@"filePath"];
	}
	r.headers = RNFileSystemNormalizeStringDictionary(dict[@"headers"]);
	r.metadata = RNFileSystemNormalizeStringDictionary(dict[@"metadata"]);
	r.atomic = RNFileSystemOptionBool(dict, @"atomic", YES);
	r.createParentDirectories = RNFileSystemOptionBool(dict, @"createParentDirectories", YES);
	r.progressIntervalMs = RNFileSystemOptionDouble(dict, @"progressIntervalMs", 100.0);
	r.maxErrorBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(dict, @"maxErrorBodyBytes", 16384.0));
	r.maxResponseBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(dict, @"maxResponseBodyBytes", 65536.0));
	r.allowsCellular = RNFileSystemOptionBool(dict, @"allowsCellular", YES);
	r.discretionary = RNFileSystemOptionBool(dict, @"discretionary", NO);
	r.sessionIdentifier = RNFileSystemOptionString(dict, @"sessionIdentifier", @"");
	if ([dict[@"stagingFilePath"] isKindOfClass:[NSString class]]) {
		r.stagingFilePath = dict[@"stagingFilePath"];
	}
	if ([dict[@"resumeDataPath"] isKindOfClass:[NSString class]]) {
		r.resumeDataPath = dict[@"resumeDataPath"];
	}
	r.bytesTransferred = (int64_t)RNFileSystemOptionDouble(dict, @"bytesTransferred", 0.0);
	r.totalBytes = (int64_t)RNFileSystemOptionDouble(dict, @"totalBytes", -1.0);
	r.progress = RNFileSystemOptionDouble(dict, @"progress", -1.0);
	r.createdAt = RNFileSystemOptionDouble(dict, @"createdAt", 0.0);
	r.updatedAt = RNFileSystemOptionDouble(dict, @"updatedAt", 0.0);
	if ([dict[@"downloadResult"] isKindOfClass:[NSDictionary class]]) {
		r.downloadResult = dict[@"downloadResult"];
	}
	if ([dict[@"uploadResult"] isKindOfClass:[NSDictionary class]]) {
		r.uploadResult = dict[@"uploadResult"];
	}
	if ([dict[@"errorCode"] isKindOfClass:[NSString class]]) {
		r.errorCode = dict[@"errorCode"];
	}
	if ([dict[@"errorMessage"] isKindOfClass:[NSString class]]) {
		r.errorMessage = dict[@"errorMessage"];
	}
	return r;
}

@end

@interface RNFileSystemBgUploadResponse : NSObject
@property (nonatomic, assign) NSInteger statusCode;
@property (nonatomic, copy) NSDictionary<NSString *, NSString *> *headers;
@property (nonatomic, strong) NSMutableData *bodyData;
@end

@implementation RNFileSystemBgUploadResponse
- (instancetype)init {
	if (self = [super init]) {
		_headers = @{};
		_bodyData = [NSMutableData data];
	}
	return self;
}
@end

#pragma mark - RNFileSystemBackgroundTransfer

@interface RNFileSystemBackgroundTransfer () <NSURLSessionDownloadDelegate, NSURLSessionDataDelegate>
@end

@implementation RNFileSystemBackgroundTransfer {
	dispatch_queue_t _stateQueue;
	dispatch_queue_t _ioQueue;

	NSString *_baseDir;
	NSString *_tasksFilePath;
	NSString *_resumeDir;
	NSString *_stagingDir;

	NSMutableDictionary<NSString *, NSURLSession *> *_sessions;
	NSMutableDictionary<NSString *, NSNumber *> *_reconciledSessions;
	NSMutableDictionary<NSString *, NSMutableArray<dispatch_block_t> *> *_reconcileWaiters;
	NSMutableDictionary<NSString *, void (^)(void)> *_bgCompletionHandlers;

	NSMutableDictionary<NSString *, RNFileSystemBgTaskRecord *> *_records;
	NSMutableDictionary<NSString *, NSURLSessionTask *> *_activeURLTasks;
	NSHashTable<NSURLSessionTask *> *_pausingTasks;
	NSHashTable<NSURLSessionTask *> *_ignoredTasks;
	NSHashTable<NSURLSessionTask *> *_resumedFromResumeDataTasks;
	NSMutableDictionary<NSString *, NSMutableArray<RNFileSystemPauseWaiter> *> *_pauseWaiters;

	NSMutableDictionary<NSString *, NSDictionary<NSString *, id> *> *_pendingDownloadCompletions;
	NSMutableDictionary<NSString *, NSError *> *_pendingDownloadErrors;
	NSMutableDictionary<NSString *, RNFileSystemBgUploadResponse *> *_uploadResponses;
	NSMutableDictionary<NSString *, NSNumber *> *_lastProgressEmitMs;

	os_unfair_lock _listenersLock;
	NSMutableDictionary<NSString *, RNFileSystemBackgroundEventBlock> *_listeners;
}

+ (instancetype)sharedManager {
	static RNFileSystemBackgroundTransfer *instance = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		instance = [[RNFileSystemBackgroundTransfer alloc] init];
	});
	return instance;
}

+ (NSString *)defaultSessionIdentifier {
	static NSString *identifier = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		NSString *bundleId = [[NSBundle mainBundle] bundleIdentifier];
		if (bundleId.length == 0) {
			bundleId = @"com.sdcx.app";
		}
		identifier = [NSString stringWithFormat:@"%@.sdcx.filesystem.background", bundleId];
	});
	return identifier;
}

+ (NSString *)discretionarySessionIdentifier {
	static NSString *identifier = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		identifier = [NSString stringWithFormat:@"%@.discretionary", [self defaultSessionIdentifier]];
	});
	return identifier;
}

+ (BOOL)handleEventsForBackgroundURLSession:(NSString *)identifier
						  completionHandler:(void (^)(void))completionHandler {
	if (identifier.length == 0 || completionHandler == nil) {
		return NO;
	}
	BOOL isDefault = [identifier isEqualToString:[self defaultSessionIdentifier]];
	BOOL isDiscretionary = [identifier isEqualToString:[self discretionarySessionIdentifier]];
	if (!isDefault && !isDiscretionary) {
		return NO;
	}
	[[self sharedManager] _handleBackgroundEventsForIdentifier:identifier
												   discretionary:isDiscretionary
											   completionHandler:completionHandler];
	return YES;
}

- (instancetype)init {
	if (self = [super init]) {
		_stateQueue = dispatch_queue_create("com.sdcx.filesystem.bg.state", DISPATCH_QUEUE_SERIAL);
		_ioQueue = dispatch_queue_create("com.sdcx.filesystem.bg.io", DISPATCH_QUEUE_CONCURRENT);
		_listenersLock = OS_UNFAIR_LOCK_INIT;
		_listeners = [NSMutableDictionary dictionary];

		_sessions = [NSMutableDictionary dictionary];
		_reconciledSessions = [NSMutableDictionary dictionary];
		_reconcileWaiters = [NSMutableDictionary dictionary];
		_bgCompletionHandlers = [NSMutableDictionary dictionary];

		_records = [NSMutableDictionary dictionary];
		_activeURLTasks = [NSMutableDictionary dictionary];
		NSPointerFunctionsOptions pointerIdentity =
			NSPointerFunctionsWeakMemory | NSPointerFunctionsObjectPointerPersonality;
		_pausingTasks = [NSHashTable hashTableWithOptions:pointerIdentity];
		_ignoredTasks = [NSHashTable hashTableWithOptions:pointerIdentity];
		_resumedFromResumeDataTasks = [NSHashTable hashTableWithOptions:pointerIdentity];
		_pauseWaiters = [NSMutableDictionary dictionary];

		_pendingDownloadCompletions = [NSMutableDictionary dictionary];
		_pendingDownloadErrors = [NSMutableDictionary dictionary];
		_uploadResponses = [NSMutableDictionary dictionary];
		_lastProgressEmitMs = [NSMutableDictionary dictionary];

		[self _setupStorageDirectories];
		dispatch_async(_stateQueue, ^{
			[self _loadRecordsFromDisk];
			[self _cleanupOrphanDiskArtifacts];
			[self _reconnectActiveSessionsLocked];
		});
	}
	return self;
}

- (void)_reconnectActiveSessionsLocked {
	BOOL needsDefault = NO;
	BOOL needsDiscretionary = NO;
	for (RNFileSystemBgTaskRecord *record in _records.allValues) {
		if (!RNFileSystemIsTerminalState(record.state)) {
			if (record.discretionary) {
				needsDiscretionary = YES;
			} else {
				needsDefault = YES;
			}
		}
	}
	if (needsDefault) {
		[self _sessionForDiscretionary:NO];
	}
	if (needsDiscretionary) {
		[self _sessionForDiscretionary:YES];
	}
}

- (void)_setupStorageDirectories {
	NSString *appSupport = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
	if (appSupport.length == 0) {
		appSupport = NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES).firstObject ?: NSTemporaryDirectory();
	}
	_baseDir = [appSupport stringByAppendingPathComponent:@"com.sdcx.filesystem.bg"];
	_tasksFilePath = [_baseDir stringByAppendingPathComponent:@"tasks.json"];
	_resumeDir = [_baseDir stringByAppendingPathComponent:@"resume"];
	_stagingDir = [_baseDir stringByAppendingPathComponent:@"staging"];

	NSFileManager *fm = [NSFileManager defaultManager];
	for (NSString *dir in @[_baseDir, _resumeDir, _stagingDir]) {
		if (![fm fileExistsAtPath:dir]) {
			[fm createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
		}
	}
	NSURL *baseURL = [NSURL fileURLWithPath:_baseDir isDirectory:YES];
	[baseURL setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
}

- (void)_loadRecordsFromDisk {
	NSData *data = [NSData dataWithContentsOfFile:_tasksFilePath];
	if (data.length == 0) {
		return;
	}
	id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
	if (![parsed isKindOfClass:[NSDictionary class]]) {
		return;
	}
	[(NSDictionary *)parsed enumerateKeysAndObjectsUsingBlock:^(id key, id obj, BOOL *stop) {
		if ([obj isKindOfClass:[NSDictionary class]]) {
			RNFileSystemBgTaskRecord *record = [RNFileSystemBgTaskRecord fromPersistedDictionary:obj];
			if (record != nil) {
				if (record.sessionIdentifier.length == 0) {
					record.sessionIdentifier = record.discretionary
						? [RNFileSystemBackgroundTransfer discretionarySessionIdentifier]
						: [RNFileSystemBackgroundTransfer defaultSessionIdentifier];
				}
				self->_records[record.taskId] = record;
			}
		}
	}];
}

- (void)_cleanupOrphanDiskArtifacts {
	NSMutableSet<NSString *> *referenced = [NSMutableSet set];
	for (RNFileSystemBgTaskRecord *record in _records.allValues) {
		if (record.resumeDataPath.length > 0) {
			[referenced addObject:[record.resumeDataPath stringByStandardizingPath]];
		}
		if (record.stagingFilePath.length > 0) {
			[referenced addObject:[record.stagingFilePath stringByStandardizingPath]];
		}
	}
	NSFileManager *fm = [NSFileManager defaultManager];
	for (NSString *dir in @[_resumeDir, _stagingDir]) {
		NSArray<NSString *> *names = [fm contentsOfDirectoryAtPath:dir error:nil];
		for (NSString *name in names) {
			NSString *fullPath = [[dir stringByAppendingPathComponent:name] stringByStandardizingPath];
			if (![referenced containsObject:fullPath]) {
				[fm removeItemAtPath:fullPath error:nil];
			}
		}
	}
}

- (void)_persistRecordsLocked {
	NSMutableDictionary<NSString *, NSDictionary<NSString *, id> *> *payload =
		[NSMutableDictionary dictionaryWithCapacity:_records.count];
	for (NSString *tid in _records) {
		RNFileSystemBgTaskRecord *record = _records[tid];
		if (!record.ephemeral) {
			payload[tid] = [record toPersistedDictionary];
		}
	}
	NSError *jsonError = nil;
	NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:&jsonError];
	if (data != nil) {
		[data writeToFile:_tasksFilePath options:NSDataWritingAtomic error:nil];
	}
}

#pragma mark - Listeners

- (NSString *)addEventListener:(RNFileSystemBackgroundEventBlock)listener {
	NSString *token = [[NSUUID UUID] UUIDString];
	os_unfair_lock_lock(&_listenersLock);
	_listeners[token] = [listener copy];
	os_unfair_lock_unlock(&_listenersLock);
	return token;
}

- (void)removeEventListener:(NSString *)token {
	if (token.length == 0) {
		return;
	}
	os_unfair_lock_lock(&_listenersLock);
	[_listeners removeObjectForKey:token];
	os_unfair_lock_unlock(&_listenersLock);
}

- (BOOL)_hasListenerToken:(nullable NSString *)token {
	if (token.length == 0) {
		return NO;
	}
	os_unfair_lock_lock(&_listenersLock);
	BOOL exists = (_listeners[token] != nil);
	os_unfair_lock_unlock(&_listenersLock);
	return exists;
}

- (void)_emitEvent:(NSString *)eventType forRecord:(RNFileSystemBgTaskRecord *)record {
	NSDictionary<NSString *, id> *snapshot = [record toPublicDictionary];
	NSArray<RNFileSystemBackgroundEventBlock> *callbacks = nil;
	os_unfair_lock_lock(&_listenersLock);
	if (_listeners.count > 0) {
		callbacks = [_listeners allValues];
	}
	os_unfair_lock_unlock(&_listenersLock);

	for (RNFileSystemBackgroundEventBlock cb in callbacks) {
		cb(eventType, snapshot);
	}
}

#pragma mark - Session Management & Reconciliation

- (NSURLSession *)_sessionForDiscretionary:(BOOL)discretionary {
	NSString *identifier = discretionary
		? [RNFileSystemBackgroundTransfer discretionarySessionIdentifier]
		: [RNFileSystemBackgroundTransfer defaultSessionIdentifier];
	NSURLSession *existing = _sessions[identifier];
	if (existing != nil) {
		return existing;
	}

	NSURLSessionConfiguration *config =
		[NSURLSessionConfiguration backgroundSessionConfigurationWithIdentifier:identifier];
	config.discretionary = discretionary;
	config.sessionSendsLaunchEvents = YES;
	config.allowsCellularAccess = YES;
	config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
	config.URLCache = nil;
	if (@available(iOS 13.0, *)) {
		config.allowsExpensiveNetworkAccess = YES;
		config.allowsConstrainedNetworkAccess = YES;
	}

	NSOperationQueue *delegateQueue = [[NSOperationQueue alloc] init];
	delegateQueue.maxConcurrentOperationCount = 1;
	delegateQueue.underlyingQueue = _stateQueue;

	NSURLSession *session = [NSURLSession sessionWithConfiguration:config
														  delegate:self
													 delegateQueue:delegateQueue];
	_sessions[identifier] = session;
	[self _beginReconcileForSession:session identifier:identifier];
	return session;
}

- (void)_beginReconcileForSession:(NSURLSession *)session identifier:(NSString *)identifier {
	if ([_reconciledSessions[identifier] boolValue]) {
		return;
	}
	if (_reconcileWaiters[identifier] != nil) {
		return;
	}
	_reconcileWaiters[identifier] = [NSMutableArray array];

	[session getAllTasksWithCompletionHandler:^(NSArray<NSURLSessionTask *> *tasks) {
		dispatch_async(self->_stateQueue, ^{
			NSMutableSet<NSString *> *liveTaskIds = [NSMutableSet set];
			BOOL changed = NO;

			for (NSURLSessionTask *task in tasks) {
				NSString *tid = task.taskDescription;
				if (tid.length == 0) {
					continue;
				}
				RNFileSystemBgTaskRecord *record = self->_records[tid];
				if (record == nil) {
					if (task.state == NSURLSessionTaskStateRunning || task.state == NSURLSessionTaskStateSuspended) {
						[self->_ignoredTasks addObject:task];
						[task cancel];
					}
					continue;
				}
				[liveTaskIds addObject:tid];
				if (!RNFileSystemIsTerminalState(record.state) && self->_activeURLTasks[tid] == nil) {
					self->_activeURLTasks[tid] = task;
					if ([record.direction isEqualToString:@"upload"]) {
						if (task.countOfBytesSent > 0) {
							record.bytesTransferred = task.countOfBytesSent;
						}
						if (task.countOfBytesExpectedToSend > 0) {
							record.totalBytes = task.countOfBytesExpectedToSend;
						}
					} else {
						if (task.countOfBytesReceived > 0) {
							record.bytesTransferred = task.countOfBytesReceived;
						}
						if (task.countOfBytesExpectedToReceive > 0) {
							record.totalBytes = task.countOfBytesExpectedToReceive;
						}
					}
					if (record.totalBytes > 0) {
						record.progress = MIN(1.0, MAX(0.0, (double)record.bytesTransferred / (double)record.totalBytes));
					}
					if (task.state == NSURLSessionTaskStateRunning && ![record.state isEqualToString:@"running"]) {
						record.state = @"running";
						record.updatedAt = RNFileSystemEpochMs();
						changed = YES;
					}
				}
			}

			for (NSString *tid in self->_records) {
				RNFileSystemBgTaskRecord *record = self->_records[tid];
				if (![record.sessionIdentifier isEqualToString:identifier]) {
					continue;
				}
				BOOL isActiveInStore = [record.state isEqualToString:@"running"] || [record.state isEqualToString:@"pending"];
				NSURLSessionTask *currentTask = self->_activeURLTasks[tid];
				BOOL isPausing = currentTask != nil && [self->_pausingTasks containsObject:currentTask];
				if (isActiveInStore && ![liveTaskIds containsObject:tid] && !isPausing) {
					[self _cleanupStagingForRecord:record];
					record.state = @"failed";
					record.errorCode = @"ENETWORK";
					record.errorMessage = @"Background transfer was interrupted before completion";
					record.updatedAt = RNFileSystemEpochMs();
					changed = YES;
				}
			}

			if (changed) {
				[self _persistRecordsLocked];
			}

			self->_reconciledSessions[identifier] = @YES;
			NSArray<dispatch_block_t> *waiters = [self->_reconcileWaiters[identifier] copy];
			[self->_reconcileWaiters removeObjectForKey:identifier];
			for (dispatch_block_t waiter in waiters) {
				waiter();
			}
		});
	}];
}

- (void)_whenReconciledDiscretionary:(BOOL)discretionary perform:(dispatch_block_t)block {
	NSString *identifier = discretionary
		? [RNFileSystemBackgroundTransfer discretionarySessionIdentifier]
		: [RNFileSystemBackgroundTransfer defaultSessionIdentifier];
	[self _sessionForDiscretionary:discretionary];
	if ([_reconciledSessions[identifier] boolValue]) {
		block();
		return;
	}
	NSMutableArray<dispatch_block_t> *waiters = _reconcileWaiters[identifier];
	if (waiters != nil) {
		[waiters addObject:[block copy]];
	} else {
		block();
	}
}

- (void)_whenAllNeededSessionsReconciledPerform:(dispatch_block_t)block {
	BOOL needsDiscretionary = (_sessions[[RNFileSystemBackgroundTransfer discretionarySessionIdentifier]] != nil);
	if (!needsDiscretionary) {
		for (RNFileSystemBgTaskRecord *record in _records.allValues) {
			if (record.discretionary && !RNFileSystemIsTerminalState(record.state)) {
				needsDiscretionary = YES;
				break;
			}
		}
	}
	[self _whenReconciledDiscretionary:NO perform:^{
		if (needsDiscretionary) {
			[self _whenReconciledDiscretionary:YES perform:block];
		} else {
			block();
		}
	}];
}

- (void)_handleBackgroundEventsForIdentifier:(NSString *)identifier
							   discretionary:(BOOL)discretionary
						   completionHandler:(void (^)(void))completionHandler {
	void (^copiedHandler)(void) = [completionHandler copy];
	dispatch_async(_stateQueue, ^{
		self->_bgCompletionHandlers[identifier] = copiedHandler;
		[self _sessionForDiscretionary:discretionary];
	});
}

#pragma mark - Request & Artifact Helpers

- (NSMutableURLRequest *)_buildRequestForRecord:(RNFileSystemBgTaskRecord *)record {
	NSURL *url = [NSURL URLWithString:record.url];
	NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
	request.HTTPMethod = record.method.length > 0 ? [record.method uppercaseString] : @"GET";
	request.allowsCellularAccess = record.allowsCellular;
	if (@available(iOS 13.0, *)) {
		request.allowsExpensiveNetworkAccess = record.allowsCellular;
		request.allowsConstrainedNetworkAccess = record.allowsCellular;
	}
	[record.headers enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSString *val, BOOL *stop) {
		[request setValue:val forHTTPHeaderField:key];
	}];
	return request;
}

- (NSString *)_resumeFilePathForTaskId:(NSString *)taskId {
	return [_resumeDir stringByAppendingPathComponent:
		[NSString stringWithFormat:@"%@.resume", RNFileSystemSHA256String(taskId)]];
}

- (NSString *)_stagingFilePathForTaskId:(NSString *)taskId {
	return [_stagingDir stringByAppendingPathComponent:
		[NSString stringWithFormat:@"%@.multipart", RNFileSystemSHA256String(taskId)]];
}

- (void)_cleanupResumeDataForRecord:(RNFileSystemBgTaskRecord *)record {
	if (record.resumeDataPath.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:record.resumeDataPath error:nil];
		record.resumeDataPath = nil;
	}
}

- (void)_cleanupStagingForRecord:(RNFileSystemBgTaskRecord *)record {
	if (record.stagingFilePath.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:record.stagingFilePath error:nil];
		record.stagingFilePath = nil;
	}
}

- (void)_cleanupArtifactsForRecord:(RNFileSystemBgTaskRecord *)record {
	[self _cleanupResumeDataForRecord:record];
	[self _cleanupStagingForRecord:record];
}

- (void)_resolvePauseWaitersForTaskId:(NSString *)tid
							   result:(nullable NSDictionary<NSString *, id> *)result
							errorCode:(nullable NSString *)errorCode
						 errorMessage:(nullable NSString *)errorMessage {
	NSArray<RNFileSystemPauseWaiter> *waiters = [_pauseWaiters[tid] copy];
	[_pauseWaiters removeObjectForKey:tid];
	for (RNFileSystemPauseWaiter waiter in waiters) {
		waiter(result, errorCode, errorMessage);
	}
}

- (BOOL)_isCurrentTask:(NSURLSessionTask *)task forTaskId:(NSString *)tid {
	if ([_ignoredTasks containsObject:task]) {
		return NO;
	}
	NSURLSessionTask *active = _activeURLTasks[tid];
	if (active != nil && active != task) {
		return NO;
	}
	return YES;
}

#pragma mark - Public API Operations

- (void)startDownloadWithTaskId:(NSString *)taskId
						options:(NSDictionary<NSString *, id> *)options
					 ownerToken:(nullable NSString *)ownerToken
						resolve:(RNFileSystemBackgroundResolveBlock)resolve
						 reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	NSDictionary *opts = [options copy];
	NSString *owner = [ownerToken copy];

	dispatch_async(_stateQueue, ^{
		if (tid.length == 0) {
			reject(@"EINVAL", @"Background task id must not be empty", nil);
			return;
		}
		NSString *urlString = RNFileSystemOptionString(opts, @"url", @"");
		NSError *urlError = nil;
		if (!RNFileSystemValidateHttpURL(urlString, NULL, &urlError)) {
			reject(RNFileSystemErrorCodeFromNSError(urlError), urlError.localizedDescription, urlError);
			return;
		}
		NSError *pathError = nil;
		NSString *destPath = RNFileSystemNormalizePath(RNFileSystemOptionString(opts, @"destination", @""), &pathError);
		if (destPath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(pathError), pathError.localizedDescription, pathError);
			return;
		}
		if (RNFileSystemIsExistingDirectory(destPath)) {
			reject(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destPath], nil);
			return;
		}

		BOOL discretionary = RNFileSystemOptionBool(opts, @"discretionary", NO);
		[self _whenAllNeededSessionsReconciledPerform:^{
			[self _whenReconciledDiscretionary:discretionary perform:^{
				BOOL ephemeral = RNFileSystemOptionBool(opts, @"ephemeral", NO);
				if (ephemeral && owner.length > 0 && ![self _hasListenerToken:owner]) {
					reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
					return;
				}
				RNFileSystemBgTaskRecord *existing = self->_records[tid];
				if (existing != nil && !RNFileSystemIsTerminalState(existing.state)) {
					reject(@"EEXIST", [NSString stringWithFormat:@"Active background task already exists with id: %@", tid], nil);
					return;
				}
				if (existing != nil) {
					[self _cleanupArtifactsForRecord:existing];
				}

				double now = RNFileSystemEpochMs();
				RNFileSystemBgTaskRecord *record = [[RNFileSystemBgTaskRecord alloc] init];
				record.taskId = tid;
				record.direction = @"download";
				record.state = @"running";
				record.url = urlString;
				NSString *method = [RNFileSystemOptionString(opts, @"method", @"GET") uppercaseString];
				record.method = method.length > 0 ? method : @"GET";
				record.destination = destPath;
				record.headers = RNFileSystemNormalizeStringDictionary(opts[@"headers"]);
				record.metadata = RNFileSystemNormalizeStringDictionary(opts[@"metadata"]);
				record.atomic = RNFileSystemOptionBool(opts, @"atomic", YES);
				record.createParentDirectories = RNFileSystemOptionBool(opts, @"createParentDirectories", YES);
				record.progressIntervalMs = MAX(0.0, RNFileSystemOptionDouble(opts, @"progressIntervalMs", 100.0));
				record.maxErrorBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(opts, @"maxErrorBodyBytes", 16384.0));
				record.allowsCellular = RNFileSystemOptionBool(opts, @"allowsCellular", YES);
				record.discretionary = discretionary;
				record.ephemeral = ephemeral;
				record.ownerToken = ephemeral ? owner : nil;
				record.sessionIdentifier = discretionary
					? [RNFileSystemBackgroundTransfer discretionarySessionIdentifier]
					: [RNFileSystemBackgroundTransfer defaultSessionIdentifier];
				record.bytesTransferred = 0;
				record.totalBytes = -1;
				record.progress = -1.0;
				record.createdAt = now;
				record.updatedAt = now;

				NSURLSession *session = [self _sessionForDiscretionary:discretionary];
				NSMutableURLRequest *request = [self _buildRequestForRecord:record];
				NSURLSessionDownloadTask *downloadTask = [session downloadTaskWithRequest:request];
				downloadTask.taskDescription = tid;

				self->_records[tid] = record;
				self->_activeURLTasks[tid] = downloadTask;
				[self->_lastProgressEmitMs removeObjectForKey:tid];
				[self->_pendingDownloadCompletions removeObjectForKey:tid];
				[self->_pendingDownloadErrors removeObjectForKey:tid];
				if (!record.ephemeral) {
					[self _persistRecordsLocked];
				}

				[downloadTask resume];
				[self _emitEvent:@"state" forRecord:record];
				resolve([record toPublicDictionary]);
			}];
		}];
	});
}

- (void)startUploadWithTaskId:(NSString *)taskId
					  options:(NSDictionary<NSString *, id> *)options
				   ownerToken:(nullable NSString *)ownerToken
					  resolve:(RNFileSystemBackgroundResolveBlock)resolve
					   reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	NSDictionary *opts = [options copy];
	NSString *owner = [ownerToken copy];

	dispatch_async(_stateQueue, ^{
		if (tid.length == 0) {
			reject(@"EINVAL", @"Background task id must not be empty", nil);
			return;
		}
		NSString *urlString = RNFileSystemOptionString(opts, @"url", @"");
		NSError *urlError = nil;
		if (!RNFileSystemValidateHttpURL(urlString, NULL, &urlError)) {
			reject(RNFileSystemErrorCodeFromNSError(urlError), urlError.localizedDescription, urlError);
			return;
		}
		NSError *pathError = nil;
		NSString *sourcePath = RNFileSystemNormalizePath(RNFileSystemOptionString(opts, @"filePath", @""), &pathError);
		if (sourcePath == nil) {
			reject(RNFileSystemErrorCodeFromNSError(pathError), pathError.localizedDescription, pathError);
			return;
		}
		NSFileManager *fm = [NSFileManager defaultManager];
		BOOL isDir = NO;
		if (![fm fileExistsAtPath:sourcePath isDirectory:&isDir]) {
			reject(@"ENOENT", [NSString stringWithFormat:@"Upload source does not exist: %@", sourcePath], nil);
			return;
		}
		if (isDir) {
			reject(@"EISDIR", [NSString stringWithFormat:@"Upload source is a directory: %@", sourcePath], nil);
			return;
		}

		BOOL discretionary = RNFileSystemOptionBool(opts, @"discretionary", NO);
		[self _whenAllNeededSessionsReconciledPerform:^{
			[self _whenReconciledDiscretionary:discretionary perform:^{
				BOOL ephemeral = RNFileSystemOptionBool(opts, @"ephemeral", NO);
				if (ephemeral && owner.length > 0 && ![self _hasListenerToken:owner]) {
					reject(@"ECANCELLED", @"FileSystem module invalidated", nil);
					return;
				}
				RNFileSystemBgTaskRecord *existing = self->_records[tid];
				if (existing != nil && !RNFileSystemIsTerminalState(existing.state)) {
					reject(@"EEXIST", [NSString stringWithFormat:@"Active background task already exists with id: %@", tid], nil);
					return;
				}
				if (existing != nil) {
					[self _cleanupArtifactsForRecord:existing];
				}

				NSString *mode = [RNFileSystemOptionString(opts, @"mode", @"binary") lowercaseString];
				NSString *defaultMethod = [mode isEqualToString:@"multipart"] ? @"POST" : @"PUT";
				NSString *method = [RNFileSystemOptionString(opts, @"method", defaultMethod) uppercaseString];
				if (method.length == 0) {
					method = defaultMethod;
				}
				NSString *mimeType = RNFileSystemOptionString(opts, @"mimeType", @"application/octet-stream");
				if (mimeType.length == 0) {
					mimeType = @"application/octet-stream";
				}

				double now = RNFileSystemEpochMs();
				RNFileSystemBgTaskRecord *record = [[RNFileSystemBgTaskRecord alloc] init];
				record.taskId = tid;
				record.direction = @"upload";
				record.state = @"pending";
				record.url = urlString;
				record.method = method;
				record.filePath = sourcePath;
				record.headers = RNFileSystemNormalizeStringDictionary(opts[@"headers"]);
				record.metadata = RNFileSystemNormalizeStringDictionary(opts[@"metadata"]);
				record.progressIntervalMs = MAX(0.0, RNFileSystemOptionDouble(opts, @"progressIntervalMs", 100.0));
				record.maxResponseBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(opts, @"maxResponseBodyBytes", 65536.0));
				record.allowsCellular = RNFileSystemOptionBool(opts, @"allowsCellular", YES);
				record.discretionary = discretionary;
				record.ephemeral = ephemeral;
				record.ownerToken = ephemeral ? owner : nil;
				record.sessionIdentifier = discretionary
					? [RNFileSystemBackgroundTransfer discretionarySessionIdentifier]
					: [RNFileSystemBackgroundTransfer defaultSessionIdentifier];
				record.bytesTransferred = 0;
				record.totalBytes = -1;
				record.progress = -1.0;
				record.createdAt = now;
				record.updatedAt = now;

				self->_records[tid] = record;
				[self->_uploadResponses removeObjectForKey:tid];
				[self->_lastProgressEmitMs removeObjectForKey:tid];

				if ([mode isEqualToString:@"multipart"]) {
					NSString *boundary = [NSString stringWithFormat:@"Boundary-%@", [[NSUUID UUID] UUIDString]];
					NSString *stagingPath = [self _stagingFilePathForTaskId:tid];
					NSString *fieldName = RNFileSystemOptionString(opts, @"fieldName", @"file");
					NSString *fileName = RNFileSystemOptionString(opts, @"fileName", @"");
					NSDictionary *fields = [opts[@"fields"] isKindOfClass:[NSDictionary class]] ? opts[@"fields"] : nil;

					dispatch_async(self->_ioQueue, ^{
						NSError *buildError = nil;
						BOOL ok = RNFileSystemWriteMultipartFile(sourcePath,
																 stagingPath,
																 boundary,
																 fieldName,
																 fileName,
																 mimeType,
																 fields,
																 &buildError);
						dispatch_async(self->_stateQueue, ^{
							RNFileSystemBgTaskRecord *current = self->_records[tid];
							if (current != record || RNFileSystemIsTerminalState(current.state)) {
								[[NSFileManager defaultManager] removeItemAtPath:stagingPath error:nil];
								reject(@"ECANCELLED", @"Upload cancelled before start", nil);
								return;
							}
							if (!ok) {
								[self->_records removeObjectForKey:tid];
								if (!record.ephemeral) {
									[self _persistRecordsLocked];
								}
								reject(RNFileSystemErrorCodeFromNSError(buildError),
									   buildError.localizedDescription,
									   buildError);
								return;
							}
							record.stagingFilePath = stagingPath;
							NSString *contentType = [NSString stringWithFormat:@"multipart/form-data; boundary=%@", boundary];
							[self _launchUploadRecord:record
									   uploadFilePath:stagingPath
										  contentType:contentType
											  resolve:resolve
											   reject:reject];
						});
					});
				} else {
					[self _launchUploadRecord:record
							   uploadFilePath:sourcePath
								  contentType:mimeType
									  resolve:resolve
									   reject:reject];
				}
			}];
		}];
	});
}

- (void)_launchUploadRecord:(RNFileSystemBgTaskRecord *)record
			 uploadFilePath:(NSString *)uploadFilePath
				contentType:(NSString *)contentType
					resolve:(RNFileSystemBackgroundResolveBlock)resolve
					 reject:(RNFileSystemBackgroundRejectBlock)reject {
	int64_t uploadLength = RNFileSystemFileSize(uploadFilePath);
	record.totalBytes = uploadLength;
	record.progress = uploadLength > 0 ? 0.0 : -1.0;

	NSMutableURLRequest *request = [self _buildRequestForRecord:record];
	if (record.stagingFilePath != nil) {
		[request setValue:contentType forHTTPHeaderField:@"Content-Type"];
	} else if ([request valueForHTTPHeaderField:@"Content-Type"].length == 0) {
		[request setValue:contentType forHTTPHeaderField:@"Content-Type"];
	}
	if ([request valueForHTTPHeaderField:@"Content-Length"].length == 0) {
		[request setValue:[NSString stringWithFormat:@"%lld", uploadLength] forHTTPHeaderField:@"Content-Length"];
	}

	NSURLSession *session = [self _sessionForDiscretionary:record.discretionary];
	NSURL *fileURL = [NSURL fileURLWithPath:uploadFilePath];
	NSURLSessionUploadTask *uploadTask = [session uploadTaskWithRequest:request fromFile:fileURL];
	uploadTask.taskDescription = record.taskId;

	record.state = @"running";
	record.updatedAt = RNFileSystemEpochMs();
	_activeURLTasks[record.taskId] = uploadTask;
	if (!record.ephemeral) {
		[self _persistRecordsLocked];
	}

	[uploadTask resume];
	[self _emitEvent:@"state" forRecord:record];
	resolve([record toPublicDictionary]);
}

- (void)cancelEphemeralTasksForOwner:(NSString *)ownerToken {
	if (ownerToken.length == 0) {
		return;
	}
	NSString *owner = [ownerToken copy];
	dispatch_async(_stateQueue, ^{
		NSMutableArray<NSString *> *toRemove = [NSMutableArray array];
		for (NSString *tid in self->_records) {
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record.ephemeral && [record.ownerToken isEqualToString:owner]) {
				[toRemove addObject:tid];
			}
		}
		for (NSString *tid in toRemove) {
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			NSURLSessionTask *activeTask = self->_activeURLTasks[tid];
			if (activeTask != nil) {
				[self->_ignoredTasks addObject:activeTask];
				[self->_activeURLTasks removeObjectForKey:tid];
				[activeTask cancel];
			}
			[self _cleanupArtifactsForRecord:record];
			[self->_records removeObjectForKey:tid];
			[self->_pendingDownloadCompletions removeObjectForKey:tid];
			[self->_pendingDownloadErrors removeObjectForKey:tid];
			[self->_uploadResponses removeObjectForKey:tid];
			[self->_lastProgressEmitMs removeObjectForKey:tid];
		}
	});
}

- (void)getTasksWithResolve:(RNFileSystemBackgroundResolveBlock)resolve
					 reject:(RNFileSystemBackgroundRejectBlock)reject {
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			NSMutableArray<RNFileSystemBgTaskRecord *> *visible = [NSMutableArray array];
			for (RNFileSystemBgTaskRecord *record in self->_records.allValues) {
				if (!record.ephemeral) {
					[visible addObject:record];
				}
			}
			NSArray<RNFileSystemBgTaskRecord *> *sorted = [visible sortedArrayUsingComparator:^NSComparisonResult(RNFileSystemBgTaskRecord *a, RNFileSystemBgTaskRecord *b) {
				if (a.createdAt > b.createdAt) {
					return NSOrderedAscending;
				}
				if (a.createdAt < b.createdAt) {
					return NSOrderedDescending;
				}
				return [a.taskId compare:b.taskId];
			}];
			NSMutableArray<NSDictionary<NSString *, id> *> *out = [NSMutableArray arrayWithCapacity:sorted.count];
			for (RNFileSystemBgTaskRecord *record in sorted) {
				[out addObject:[record toPublicDictionary]];
			}
			resolve(out);
		}];
	});
}

- (void)getTaskWithId:(NSString *)taskId
			  resolve:(RNFileSystemBackgroundResolveBlock)resolve
			   reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record == nil || record.ephemeral) {
				resolve(nil);
				return;
			}
			resolve([record toPublicDictionary]);
		}];
	});
}

- (void)pauseTaskWithId:(NSString *)taskId
				resolve:(RNFileSystemBackgroundResolveBlock)resolve
				 reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record == nil) {
				reject(@"ENOENT", [NSString stringWithFormat:@"Background task not found: %@", tid], nil);
				return;
			}
			if (![record.direction isEqualToString:@"download"]) {
				reject(@"EINVAL", @"Pause is only supported for download tasks", nil);
				return;
			}
			if ([record.state isEqualToString:@"paused"]) {
				resolve([record toPublicDictionary]);
				return;
			}
			if (![record.state isEqualToString:@"running"]) {
				reject(@"EINVAL", [NSString stringWithFormat:@"Cannot pause task in state: %@", record.state], nil);
				return;
			}

			NSURLSessionTask *activeTask = self->_activeURLTasks[tid];
			if (![activeTask isKindOfClass:[NSURLSessionDownloadTask class]]) {
				record.state = @"paused";
				record.updatedAt = RNFileSystemEpochMs();
				if (!record.ephemeral) {
					[self _persistRecordsLocked];
				}
				[self _emitEvent:@"state" forRecord:record];
				resolve([record toPublicDictionary]);
				return;
			}

			RNFileSystemPauseWaiter waiter = ^(NSDictionary<NSString *, id> * _Nullable result,
											   NSString * _Nullable errorCode,
											   NSString * _Nullable errorMessage) {
				if (errorCode != nil) {
					reject(errorCode, errorMessage ?: errorCode, nil);
				} else {
					resolve(result);
				}
			};
			NSMutableArray<RNFileSystemPauseWaiter> *waiters = self->_pauseWaiters[tid];
			if (waiters != nil) {
				[waiters addObject:[waiter copy]];
				return;
			}
			self->_pauseWaiters[tid] = [NSMutableArray arrayWithObject:[waiter copy]];

			[self->_pausingTasks addObject:activeTask];
			NSURLSessionDownloadTask *downloadTask = (NSURLSessionDownloadTask *)activeTask;
			[downloadTask cancelByProducingResumeData:^(NSData * _Nullable resumeData) {
				dispatch_async(self->_stateQueue, ^{
					[self->_pausingTasks removeObject:downloadTask];
					[self->_ignoredTasks addObject:downloadTask];
					if (self->_activeURLTasks[tid] == downloadTask) {
						[self->_activeURLTasks removeObjectForKey:tid];
					}

					RNFileSystemBgTaskRecord *current = self->_records[tid];
					if (current == nil || current != record || [current.state isEqualToString:@"cancelled"]) {
						[self _resolvePauseWaitersForTaskId:tid
													 result:nil
												  errorCode:@"ECANCELLED"
											   errorMessage:@"Transfer was cancelled while pausing"];
						return;
					}
					if (RNFileSystemIsTerminalState(current.state)) {
						[self _resolvePauseWaitersForTaskId:tid
													 result:[current toPublicDictionary]
												  errorCode:nil
											   errorMessage:nil];
						return;
					}
					if (resumeData.length > 0) {
						NSString *resumePath = [self _resumeFilePathForTaskId:tid];
						if ([resumeData writeToFile:resumePath options:NSDataWritingAtomic error:nil]) {
							current.resumeDataPath = resumePath;
						}
					}
					current.state = @"paused";
					current.updatedAt = RNFileSystemEpochMs();
					if (!current.ephemeral) {
						[self _persistRecordsLocked];
					}
					[self _emitEvent:@"state" forRecord:current];
					[self _resolvePauseWaitersForTaskId:tid
												 result:[current toPublicDictionary]
											  errorCode:nil
										   errorMessage:nil];
				});
			}];
		}];
	});
}

- (void)resumeTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record == nil) {
				reject(@"ENOENT", [NSString stringWithFormat:@"Background task not found: %@", tid], nil);
				return;
			}
			if (![record.direction isEqualToString:@"download"]) {
				reject(@"EINVAL", @"Resume is only supported for download tasks", nil);
				return;
			}
			if ([record.state isEqualToString:@"running"]) {
				resolve([record toPublicDictionary]);
				return;
			}
			if (![record.state isEqualToString:@"paused"] && ![record.state isEqualToString:@"failed"]) {
				reject(@"EINVAL", [NSString stringWithFormat:@"Cannot resume task in state: %@", record.state], nil);
				return;
			}

			NSURLSession *session = [self _sessionForDiscretionary:record.discretionary];
			NSURLSessionDownloadTask *downloadTask = nil;
			BOOL usedResumeData = NO;

			if (record.resumeDataPath.length > 0) {
				NSData *resumeData = [NSData dataWithContentsOfFile:record.resumeDataPath];
				[self _cleanupResumeDataForRecord:record];
				if (resumeData.length > 0) {
					downloadTask = [session downloadTaskWithResumeData:resumeData];
					usedResumeData = (downloadTask != nil);
				}
			}

			if (downloadTask == nil) {
				NSMutableURLRequest *request = [self _buildRequestForRecord:record];
				downloadTask = [session downloadTaskWithRequest:request];
				record.bytesTransferred = 0;
				record.progress = record.totalBytes > 0 ? 0.0 : -1.0;
			}

			downloadTask.taskDescription = tid;
			if (usedResumeData) {
				[self->_resumedFromResumeDataTasks addObject:downloadTask];
			}

			record.state = @"running";
			record.errorCode = nil;
			record.errorMessage = nil;
			record.downloadResult = nil;
			record.updatedAt = RNFileSystemEpochMs();

			self->_activeURLTasks[tid] = downloadTask;
			[self->_pendingDownloadCompletions removeObjectForKey:tid];
			[self->_pendingDownloadErrors removeObjectForKey:tid];
			[self->_lastProgressEmitMs removeObjectForKey:tid];
			if (!record.ephemeral) {
				[self _persistRecordsLocked];
			}

			[downloadTask resume];
			[self _emitEvent:@"state" forRecord:record];
			resolve([record toPublicDictionary]);
		}];
	});
}

- (void)cancelTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record == nil || RNFileSystemIsTerminalState(record.state)) {
				resolve(nil);
				return;
			}

			NSURLSessionTask *activeTask = self->_activeURLTasks[tid];
			if (activeTask != nil) {
				[self->_ignoredTasks addObject:activeTask];
				[self->_activeURLTasks removeObjectForKey:tid];
				[activeTask cancel];
			}
			[self->_pendingDownloadCompletions removeObjectForKey:tid];
			[self->_pendingDownloadErrors removeObjectForKey:tid];
			[self->_uploadResponses removeObjectForKey:tid];
			[self->_lastProgressEmitMs removeObjectForKey:tid];
			[self _cleanupArtifactsForRecord:record];

			record.state = @"cancelled";
			record.errorCode = @"ECANCELLED";
			record.errorMessage = @"Transfer cancelled";
			record.updatedAt = RNFileSystemEpochMs();
			if (!record.ephemeral) {
				[self _persistRecordsLocked];
			}
			[self _resolvePauseWaitersForTaskId:tid
										 result:nil
									  errorCode:@"ECANCELLED"
								   errorMessage:@"Transfer was cancelled while pausing"];
			[self _emitEvent:@"cancelled" forRecord:record];
			resolve(nil);
		}];
	});
}

- (void)removeTaskWithId:(NSString *)taskId
				 resolve:(RNFileSystemBackgroundResolveBlock)resolve
				  reject:(RNFileSystemBackgroundRejectBlock)reject {
	NSString *tid = [taskId copy];
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			RNFileSystemBgTaskRecord *record = self->_records[tid];
			if (record == nil) {
				resolve(nil);
				return;
			}
			BOOL wasEphemeral = record.ephemeral;
			NSURLSessionTask *activeTask = self->_activeURLTasks[tid];
			if (activeTask != nil) {
				[self->_ignoredTasks addObject:activeTask];
				[self->_activeURLTasks removeObjectForKey:tid];
				[activeTask cancel];
			}
			[self _cleanupArtifactsForRecord:record];
			[self->_records removeObjectForKey:tid];
			[self->_pendingDownloadCompletions removeObjectForKey:tid];
			[self->_pendingDownloadErrors removeObjectForKey:tid];
			[self->_uploadResponses removeObjectForKey:tid];
			[self->_lastProgressEmitMs removeObjectForKey:tid];
			[self _resolvePauseWaitersForTaskId:tid
										 result:nil
									  errorCode:@"ECANCELLED"
								   errorMessage:@"Transfer was removed while pausing"];
			if (!wasEphemeral) {
				[self _persistRecordsLocked];
			}
			resolve(nil);
		}];
	});
}

- (void)clearFinishedTasksWithResolve:(RNFileSystemBackgroundResolveBlock)resolve
							   reject:(RNFileSystemBackgroundRejectBlock)reject {
	dispatch_async(_stateQueue, ^{
		[self _whenAllNeededSessionsReconciledPerform:^{
			NSMutableArray<NSString *> *toRemove = [NSMutableArray array];
			for (NSString *tid in self->_records) {
				RNFileSystemBgTaskRecord *record = self->_records[tid];
				if (!record.ephemeral && RNFileSystemIsTerminalState(record.state)) {
					[self _cleanupArtifactsForRecord:record];
					[toRemove addObject:tid];
				}
			}
			for (NSString *tid in toRemove) {
				[self->_records removeObjectForKey:tid];
				[self->_pendingDownloadCompletions removeObjectForKey:tid];
				[self->_pendingDownloadErrors removeObjectForKey:tid];
				[self->_uploadResponses removeObjectForKey:tid];
				[self->_lastProgressEmitMs removeObjectForKey:tid];
			}
			if (toRemove.count > 0) {
				[self _persistRecordsLocked];
			}
			resolve(nil);
		}];
	});
}

#pragma mark - Progress Helper

- (void)_maybeEmitProgressForRecord:(RNFileSystemBgTaskRecord *)record force:(BOOL)force {
	uint64_t nowMonotonic = RNFileSystemMonotonicMs();
	NSNumber *last = _lastProgressEmitMs[record.taskId];
	if (!force && last != nil && (nowMonotonic - last.unsignedLongLongValue) < (uint64_t)record.progressIntervalMs) {
		return;
	}
	_lastProgressEmitMs[record.taskId] = @(nowMonotonic);
	record.updatedAt = RNFileSystemEpochMs();
	[self _emitEvent:@"progress" forRecord:record];
}

#pragma mark - NSURLSessionDownloadDelegate

- (void)URLSession:(NSURLSession *)session
	  downloadTask:(NSURLSessionDownloadTask *)downloadTask
	  didWriteData:(int64_t)bytesWritten
 totalBytesWritten:(int64_t)totalBytesWritten
totalBytesExpectedToWrite:(int64_t)totalBytesExpectedToWrite {
	NSString *tid = downloadTask.taskDescription;
	if (tid.length == 0 || ![self _isCurrentTask:downloadTask forTaskId:tid]) {
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state) || [_pausingTasks containsObject:downloadTask]) {
		return;
	}
	if ([downloadTask.response isKindOfClass:[NSHTTPURLResponse class]]) {
		NSInteger statusCode = ((NSHTTPURLResponse *)downloadTask.response).statusCode;
		if (statusCode < 200 || statusCode >= 300) {
			return;
		}
	}
	[_resumedFromResumeDataTasks removeObject:downloadTask];

	record.bytesTransferred = totalBytesWritten;
	record.totalBytes = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : -1;
	record.progress = record.totalBytes > 0
		? MIN(1.0, MAX(0.0, (double)totalBytesWritten / (double)record.totalBytes))
		: -1.0;

	BOOL isFinal = (record.totalBytes > 0 && totalBytesWritten >= record.totalBytes);
	[self _maybeEmitProgressForRecord:record force:isFinal];
}

- (void)URLSession:(NSURLSession *)session
	  downloadTask:(NSURLSessionDownloadTask *)downloadTask
 didResumeAtOffset:(int64_t)fileOffset
expectedTotalBytes:(int64_t)expectedTotalBytes {
	NSString *tid = downloadTask.taskDescription;
	if (tid.length == 0 || ![self _isCurrentTask:downloadTask forTaskId:tid]) {
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state) || [_pausingTasks containsObject:downloadTask]) {
		return;
	}
	[_resumedFromResumeDataTasks removeObject:downloadTask];
	record.bytesTransferred = fileOffset;
	record.totalBytes = expectedTotalBytes > 0 ? expectedTotalBytes : record.totalBytes;
	record.progress = record.totalBytes > 0
		? MIN(1.0, MAX(0.0, (double)fileOffset / (double)record.totalBytes))
		: -1.0;
	[self _maybeEmitProgressForRecord:record force:YES];
}

- (void)URLSession:(NSURLSession *)session
	  downloadTask:(NSURLSessionDownloadTask *)downloadTask
didFinishDownloadingToURL:(NSURL *)location {
	NSString *tid = downloadTask.taskDescription;
	if (tid.length == 0 || ![self _isCurrentTask:downloadTask forTaskId:tid]) {
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state)) {
		return;
	}

	NSInteger statusCode = 200;
	NSDictionary<NSString *, NSString *> *headers = @{};
	int64_t contentLength = downloadTask.response.expectedContentLength;
	if ([downloadTask.response isKindOfClass:[NSHTTPURLResponse class]]) {
		NSHTTPURLResponse *http = (NSHTTPURLResponse *)downloadTask.response;
		statusCode = http.statusCode;
		headers = RNFileSystemLowercaseHeaders(http.allHeaderFields);
	}

	BOOL isSuccess = (statusCode >= 200 && statusCode < 300);
	if (isSuccess) {
		NSString *destPath = record.destination;
		if (RNFileSystemIsExistingDirectory(destPath)) {
			_pendingDownloadErrors[tid] = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", destPath]);
			return;
		}
		NSError *fsError = nil;
		if (record.createParentDirectories && !RNFileSystemEnsureParentDirectory(destPath, &fsError)) {
			_pendingDownloadErrors[tid] = fsError ?: RNFileSystemMakeError(@"EIO", @"Failed to create destination parent directory");
			return;
		}

		NSFileManager *fm = [NSFileManager defaultManager];
		BOOL moved = RNFileSystemAtomicReplace(location.path, destPath, YES, &fsError);
		if (!moved) {
			// Fallback if cross-volume move failed: copy to sibling temp file then replace atomically.
			NSString *sibling = RNFileSystemSiblingTempPath(destPath, @"bgdownload");
			NSError *copyError = nil;
			if ([fm copyItemAtPath:location.path toPath:sibling error:&copyError]) {
				NSError *replaceError = nil;
				if (RNFileSystemAtomicReplace(sibling, destPath, YES, &replaceError)) {
					moved = YES;
					fsError = nil;
				} else {
					[fm removeItemAtPath:sibling error:nil];
					fsError = replaceError;
				}
			} else {
				[fm removeItemAtPath:sibling error:nil];
				fsError = copyError ?: fsError;
			}
		}

		if (!moved) {
			_pendingDownloadErrors[tid] = fsError ?: RNFileSystemMakeError(@"EIO", @"Failed moving downloaded file to destination");
			return;
		}

		int64_t bytesWritten = RNFileSystemFileSize(destPath);
		int64_t resolvedContentLength = contentLength;
		if (statusCode == 206) {
			int64_t rangeTotal = RNFileSystemParseContentRangeTotal(headers[@"content-range"]);
			if (rangeTotal > 0) {
				resolvedContentLength = rangeTotal;
			} else if (record.totalBytes > 0) {
				resolvedContentLength = record.totalBytes;
			} else {
				resolvedContentLength = bytesWritten;
			}
		}
		_pendingDownloadCompletions[tid] = @{
			@"statusCode": @(statusCode),
			@"bytesWritten": @((double)bytesWritten),
			@"contentLength": @((double)resolvedContentLength),
			@"headers": headers,
			@"path": destPath,
		};
	} else {
		NSMutableDictionary<NSString *, id> *result = [NSMutableDictionary dictionaryWithDictionary:@{
			@"statusCode": @(statusCode),
			@"bytesWritten": @(0),
			@"contentLength": @((double)contentLength),
			@"headers": headers,
			@"path": record.destination ?: @"",
		}];
		if (record.maxErrorBodyBytes > 0) {
			NSString *errorBody = @"";
			NSFileHandle *handle = [NSFileHandle fileHandleForReadingAtPath:location.path];
			if (handle != nil) {
				NSData *snippet = [handle readDataUpToLength:record.maxErrorBodyBytes error:nil];
				[handle closeAndReturnError:nil];
				if (snippet.length > 0) {
					errorBody = RNFileSystemLossyUTF8String(snippet);
				}
			}
			result[@"errorBody"] = errorBody;
		}
		_pendingDownloadCompletions[tid] = [result copy];
	}
}

#pragma mark - NSURLSessionDataDelegate (Upload Response Capture)

- (void)URLSession:(NSURLSession *)session
			  task:(NSURLSessionTask *)task
   didSendBodyData:(int64_t)bytesSent
	totalBytesSent:(int64_t)totalBytesSent
totalBytesExpectedToSend:(int64_t)totalBytesExpectedToSend {
	NSString *tid = task.taskDescription;
	if (tid.length == 0 || ![self _isCurrentTask:task forTaskId:tid]) {
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state)) {
		return;
	}
	record.bytesTransferred = totalBytesSent;
	if (totalBytesExpectedToSend > 0) {
		record.totalBytes = totalBytesExpectedToSend;
	}
	record.progress = record.totalBytes > 0
		? MIN(1.0, MAX(0.0, (double)totalBytesSent / (double)record.totalBytes))
		: -1.0;

	BOOL isFinal = (record.totalBytes > 0 && totalBytesSent >= record.totalBytes);
	[self _maybeEmitProgressForRecord:record force:isFinal];
}

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
	NSString *tid = dataTask.taskDescription;
	if (tid.length == 0) {
		completionHandler(NSURLSessionResponseAllow);
		return;
	}
	if (![self _isCurrentTask:dataTask forTaskId:tid]) {
		completionHandler(NSURLSessionResponseCancel);
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state)) {
		completionHandler(NSURLSessionResponseCancel);
		return;
	}
	RNFileSystemBgUploadResponse *resp = [[RNFileSystemBgUploadResponse alloc] init];
	if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
		NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
		resp.statusCode = http.statusCode;
		resp.headers = RNFileSystemLowercaseHeaders(http.allHeaderFields);
	} else {
		resp.statusCode = 200;
		resp.headers = @{};
	}
	_uploadResponses[tid] = resp;
	completionHandler(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
	didReceiveData:(NSData *)data {
	NSString *tid = dataTask.taskDescription;
	if (tid.length == 0 || data.length == 0 || ![self _isCurrentTask:dataTask forTaskId:tid]) {
		return;
	}
	RNFileSystemBgTaskRecord *record = _records[tid];
	RNFileSystemBgUploadResponse *resp = _uploadResponses[tid];
	if (record == nil || resp == nil || record.maxResponseBodyBytes == 0) {
		return;
	}
	if (resp.bodyData.length < record.maxResponseBodyBytes) {
		NSUInteger remaining = record.maxResponseBodyBytes - resp.bodyData.length;
		NSUInteger toTake = MIN(remaining, data.length);
		[resp.bodyData appendBytes:data.bytes length:toTake];
	}
}

#pragma mark - NSURLSessionTaskDelegate

- (void)URLSession:(NSURLSession *)session
			  task:(NSURLSessionTask *)task
didCompleteWithError:(nullable NSError *)error {
	NSString *tid = task.taskDescription;
	if (tid.length == 0) {
		return;
	}

	if ([_ignoredTasks containsObject:task]) {
		[_ignoredTasks removeObject:task];
		[_pausingTasks removeObject:task];
		[_resumedFromResumeDataTasks removeObject:task];
		return;
	}

	BOOL wasPausing = [_pausingTasks containsObject:task];
	if (wasPausing) {
		[_pausingTasks removeObject:task];
		// Only suppress completion if the task actually ended with an error (pause cancellation).
		// If error == nil, the download finished right before cancel took effect and must complete normally.
		if (error != nil) {
			[_resumedFromResumeDataTasks removeObject:task];
			return;
		}
	}

	NSURLSessionTask *activeTask = _activeURLTasks[tid];
	if (activeTask != nil && activeTask != task) {
		[_resumedFromResumeDataTasks removeObject:task];
		return;
	}
	if (activeTask == task) {
		[_activeURLTasks removeObjectForKey:tid];
	}

	RNFileSystemBgTaskRecord *record = _records[tid];
	if (record == nil || RNFileSystemIsTerminalState(record.state)) {
		[_resumedFromResumeDataTasks removeObject:task];
		[_pendingDownloadCompletions removeObjectForKey:tid];
		[_pendingDownloadErrors removeObjectForKey:tid];
		[_uploadResponses removeObjectForKey:tid];
		[_lastProgressEmitMs removeObjectForKey:tid];
		return;
	}

	// Automatic fallback if resumeData pointed to a purged temp file.
	if (error != nil && [_resumedFromResumeDataTasks containsObject:task]) {
		[_resumedFromResumeDataTasks removeObject:task];
		BOOL isStaleResumeError =
			([error.domain isEqualToString:NSCocoaErrorDomain] && (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError))
			|| ([error.domain isEqualToString:NSURLErrorDomain] && error.code == NSURLErrorCannotOpenFile);
		if (isStaleResumeError && [record.direction isEqualToString:@"download"]) {
			NSMutableURLRequest *freshRequest = [self _buildRequestForRecord:record];
			NSURLSessionDownloadTask *retryTask = [session downloadTaskWithRequest:freshRequest];
			retryTask.taskDescription = tid;
			record.bytesTransferred = 0;
			record.progress = record.totalBytes > 0 ? 0.0 : -1.0;
			_activeURLTasks[tid] = retryTask;
			[retryTask resume];
			return;
		}
	}
	[_resumedFromResumeDataTasks removeObject:task];

	NSError *effectiveError = _pendingDownloadErrors[tid] ?: error;
	[_pendingDownloadErrors removeObjectForKey:tid];
	NSDictionary<NSString *, id> *downloadCompletion = _pendingDownloadCompletions[tid];
	[_pendingDownloadCompletions removeObjectForKey:tid];
	RNFileSystemBgUploadResponse *uploadResp = _uploadResponses[tid];
	[_uploadResponses removeObjectForKey:tid];
	[_lastProgressEmitMs removeObjectForKey:tid];

	[self _cleanupStagingForRecord:record];

	if (effectiveError != nil) {
		NSData *resumeData = effectiveError.userInfo[NSURLSessionDownloadTaskResumeData];
		if (!record.ephemeral && [record.direction isEqualToString:@"download"] && [resumeData isKindOfClass:[NSData class]] && resumeData.length > 0) {
			NSString *resumePath = [self _resumeFilePathForTaskId:tid];
			if ([resumeData writeToFile:resumePath options:NSDataWritingAtomic error:nil]) {
				record.resumeDataPath = resumePath;
			}
		}

		NSString *code = RNFileSystemErrorCodeFromNSError(effectiveError);
		if ([code isEqualToString:@"ECANCELLED"]) {
			record.state = @"cancelled";
		} else {
			record.state = @"failed";
		}
		record.errorCode = code;
		record.errorMessage = effectiveError.localizedDescription ?: code;
		record.updatedAt = RNFileSystemEpochMs();
		if (!record.ephemeral) {
			[self _persistRecordsLocked];
		}
		[self _emitEvent:([record.state isEqualToString:@"cancelled"] ? @"cancelled" : @"error")
			   forRecord:record];
		return;
	}

	[self _cleanupResumeDataForRecord:record];

	if ([record.direction isEqualToString:@"download"]) {
		if (downloadCompletion == nil) {
			NSInteger statusCode = 200;
			NSDictionary<NSString *, NSString *> *headers = @{};
			if ([task.response isKindOfClass:[NSHTTPURLResponse class]]) {
				NSHTTPURLResponse *http = (NSHTTPURLResponse *)task.response;
				statusCode = http.statusCode;
				headers = RNFileSystemLowercaseHeaders(http.allHeaderFields);
			}
			BOOL isSuccess = (statusCode >= 200 && statusCode < 300);
			int64_t fallbackContentLength = task.response.expectedContentLength;
			if (statusCode == 206) {
				int64_t rangeTotal = RNFileSystemParseContentRangeTotal(headers[@"content-range"]);
				if (rangeTotal > 0) {
					fallbackContentLength = rangeTotal;
				} else if (record.totalBytes > 0) {
					fallbackContentLength = record.totalBytes;
				}
			}
			downloadCompletion = @{
				@"statusCode": @(statusCode),
				@"bytesWritten": @(isSuccess ? (double)MAX((int64_t)0, task.countOfBytesReceived) : 0.0),
				@"contentLength": @((double)fallbackContentLength),
				@"headers": headers,
				@"path": record.destination ?: @"",
			};
		}
		record.downloadResult = downloadCompletion;
		int64_t bytesWritten = (int64_t)[downloadCompletion[@"bytesWritten"] doubleValue];
		int64_t contentLength = (int64_t)[downloadCompletion[@"contentLength"] doubleValue];
		NSInteger statusCode = [downloadCompletion[@"statusCode"] integerValue];
		BOOL isSuccess = (statusCode >= 200 && statusCode < 300);
		record.bytesTransferred = isSuccess ? bytesWritten : 0;
		record.totalBytes = contentLength > 0 ? contentLength : (isSuccess ? bytesWritten : -1);
		record.progress = isSuccess ? 1.0 : -1.0;
	} else {
		NSInteger statusCode = uploadResp != nil ? uploadResp.statusCode : 0;
		NSDictionary<NSString *, NSString *> *headers = uploadResp != nil ? uploadResp.headers : @{};
		if (statusCode == 0 && [task.response isKindOfClass:[NSHTTPURLResponse class]]) {
			NSHTTPURLResponse *http = (NSHTTPURLResponse *)task.response;
			statusCode = http.statusCode;
			headers = RNFileSystemLowercaseHeaders(http.allHeaderFields);
		}
		NSString *body = (uploadResp != nil && uploadResp.bodyData.length > 0)
			? RNFileSystemLossyUTF8String(uploadResp.bodyData)
			: @"";
		int64_t bytesSent = MAX(record.bytesTransferred, task.countOfBytesSent);
		if (bytesSent == 0 && record.totalBytes > 0) {
			bytesSent = record.totalBytes;
		}
		record.bytesTransferred = bytesSent;
		if (record.totalBytes <= 0 && bytesSent > 0) {
			record.totalBytes = bytesSent;
		}
		record.progress = 1.0;
		record.uploadResult = @{
			@"statusCode": @(statusCode),
			@"headers": headers ?: @{},
			@"body": body,
			@"bytesSent": @((double)bytesSent),
		};
	}

	record.state = @"completed";
	record.errorCode = nil;
	record.errorMessage = nil;
	record.updatedAt = RNFileSystemEpochMs();
	if (!record.ephemeral) {
		[self _persistRecordsLocked];
	}
	[self _emitEvent:@"complete" forRecord:record];
}

- (void)URLSessionDidFinishEventsForBackgroundURLSession:(NSURLSession *)session {
	NSString *identifier = session.configuration.identifier;
	if (identifier.length == 0) {
		return;
	}
	void (^handler)(void) = _bgCompletionHandlers[identifier];
	[_bgCompletionHandlers removeObjectForKey:identifier];
	if (handler != nil) {
		dispatch_async(dispatch_get_main_queue(), handler);
	}
}

@end
