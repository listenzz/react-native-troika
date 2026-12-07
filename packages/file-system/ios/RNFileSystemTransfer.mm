#import "RNFileSystemTransfer.h"
#import "RNFileSystemUtils.h"

#import <os/lock.h>

static void RNFileSystemApplyHeaders(NSMutableURLRequest *request, id rawHeaders) {
	if (![rawHeaders isKindOfClass:[NSDictionary class]]) {
		return;
	}
	[(NSDictionary *)rawHeaders enumerateKeysAndObjectsUsingBlock:^(id key, id obj, BOOL *stop) {
		if (key != nil && obj != nil && obj != [NSNull null]) {
			[request setValue:[NSString stringWithFormat:@"%@", obj]
		   forHTTPHeaderField:[NSString stringWithFormat:@"%@", key]];
		}
	}];
}

#pragma mark - Download Task

@interface RNFileSystemDownloadTask () <NSURLSessionDataDelegate>
@end

@implementation RNFileSystemDownloadTask {
	NSString *_taskId;
	NSDictionary<NSString *, id> *_options;
	RNFileSystemProgressBlock _onProgress;
	RNFileSystemResolveBlock _resolve;
	RNFileSystemRejectBlock _reject;
	RNFileSystemFinishBlock _onFinish;

	os_unfair_lock _lock;
	BOOL _settled;
	BOOL _emitProgress;
	BOOL _atomic;
	BOOL _createParentDirectories;
	uint64_t _progressIntervalMs;
	NSUInteger _maxErrorBodyBytes;
	double _timeoutMs;

	NSString *_destinationPath;
	NSString *_writePath;
	NSURLSession *_session;
	NSURLSessionDataTask *_dataTask;
	dispatch_source_t _timeoutTimer;

	NSInteger _statusCode;
	NSDictionary<NSString *, NSString *> *_responseHeaders;
	int64_t _contentLength;
	int64_t _bytesWritten;
	uint64_t _lastProgressAtMs;
	BOOL _isSuccessResponse;
	NSFileHandle *_fileHandle;
	NSLock *_fileLock;
	NSMutableData *_errorBodyData;
	NSError *_ioFailure;
}

- (instancetype)initWithTaskId:(NSString *)taskId
					   options:(NSDictionary<NSString *, id> *)options
					onProgress:(nullable RNFileSystemProgressBlock)onProgress
					   resolve:(RNFileSystemResolveBlock)resolve
						reject:(RNFileSystemRejectBlock)reject
					  onFinish:(RNFileSystemFinishBlock)onFinish {
	if (self = [super init]) {
		_taskId = [taskId copy];
		_options = [options copy];
		_onProgress = [onProgress copy];
		_resolve = [resolve copy];
		_reject = [reject copy];
		_onFinish = [onFinish copy];
		_lock = OS_UNFAIR_LOCK_INIT;
		_fileLock = [[NSLock alloc] init];
		_contentLength = -1;
	}
	return self;
}

- (void)start {
	if ([self _isSettled]) {
		return;
	}
	NSString *urlString = RNFileSystemOptionString(_options, @"url", @"");
	NSURL *url = nil;
	NSError *urlError = nil;
	if (!RNFileSystemValidateHttpURL(urlString, &url, &urlError)) {
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(urlError)
						  message:urlError.localizedDescription
							error:urlError];
		return;
	}

	NSError *pathError = nil;
	NSString *destPath = RNFileSystemNormalizePath(RNFileSystemOptionString(_options, @"destination", @""), &pathError);
	if (destPath == nil) {
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(pathError)
						  message:pathError.localizedDescription
							error:pathError];
		return;
	}
	if (RNFileSystemIsExistingDirectory(destPath)) {
		[self _rejectOnceWithCode:@"EISDIR"
						  message:[NSString stringWithFormat:@"Destination is a directory: %@", destPath]
							error:nil];
		return;
	}

	_destinationPath = destPath;
	_atomic = RNFileSystemOptionBool(_options, @"atomic", YES);
	_createParentDirectories = RNFileSystemOptionBool(_options, @"createParentDirectories", YES);
	_emitProgress = RNFileSystemOptionBool(_options, @"emitProgress", NO) && _onProgress != nil;
	_progressIntervalMs = (uint64_t)MAX(0.0, RNFileSystemOptionDouble(_options, @"progressIntervalMs", 100.0));
	_maxErrorBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(_options, @"maxErrorBodyBytes", 16384.0));
	_timeoutMs = MAX(0.0, RNFileSystemOptionDouble(_options, @"timeoutMs", 0.0));

	double readTimeoutMs = MAX(1000.0, RNFileSystemOptionDouble(_options, @"readTimeoutMs", 30000.0));
	double connectTimeoutMs = MAX(1000.0, RNFileSystemOptionDouble(_options, @"connectTimeoutMs", 15000.0));

	NSString *method = [RNFileSystemOptionString(_options, @"method", @"GET") uppercaseString];
	NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
	request.HTTPMethod = method.length > 0 ? method : @"GET";
	request.timeoutInterval = MAX(connectTimeoutMs, readTimeoutMs) / 1000.0;
	RNFileSystemApplyHeaders(request, _options[@"headers"]);

	NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
	config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
	config.URLCache = nil;
	config.timeoutIntervalForRequest = readTimeoutMs / 1000.0;
	if (_timeoutMs > 0.0) {
		config.timeoutIntervalForResource = _timeoutMs / 1000.0;
	}

	NSOperationQueue *delegateQueue = [[NSOperationQueue alloc] init];
	delegateQueue.maxConcurrentOperationCount = 1;
	delegateQueue.qualityOfService = NSQualityOfServiceUserInitiated;

	NSURLSession *session = [NSURLSession sessionWithConfiguration:config
														  delegate:self
													 delegateQueue:delegateQueue];
	NSURLSessionDataTask *task = [session dataTaskWithRequest:request];

	BOOL alreadySettled = NO;
	os_unfair_lock_lock(&_lock);
	if (_settled) {
		alreadySettled = YES;
	} else {
		_session = session;
		_dataTask = task;
	}
	os_unfair_lock_unlock(&_lock);

	if (alreadySettled) {
		[session invalidateAndCancel];
		return;
	}

	if (_timeoutMs > 0.0) {
		[self _armTimeoutTimer];
	}

	[task resume];
}

- (void)_armTimeoutTimer {
	dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0));
	uint64_t delayNs = (uint64_t)(_timeoutMs * 1000000.0);
	dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)delayNs), DISPATCH_TIME_FOREVER, 50 * NSEC_PER_MSEC);
	__weak RNFileSystemDownloadTask *weakSelf = self;
	dispatch_source_set_event_handler(timer, ^{
		__strong RNFileSystemDownloadTask *strongSelf = weakSelf;
		if (strongSelf == nil) {
			return;
		}
		[strongSelf _failDueToTimeout];
	});

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		dispatch_source_cancel(timer);
		dispatch_resume(timer);
		return;
	}
	_timeoutTimer = timer;
	os_unfair_lock_unlock(&_lock);
	dispatch_resume(timer);
}

- (void)_failDueToTimeout {
	[self _rejectOnceWithCode:@"ETIMEOUT"
					  message:[NSString stringWithFormat:@"Download timed out after %.0fms", _timeoutMs]
						error:nil];
}

- (void)cancel {
	[self _rejectOnceWithCode:@"ECANCELLED" message:@"Download cancelled" error:nil];
}

- (void)_resolveOnceWithResult:(NSDictionary<NSString *, id> *)result {
	NSURLSession *sessionToFinish = nil;
	dispatch_source_t timerToCancel = nil;
	RNFileSystemResolveBlock resolveBlock = nil;
	RNFileSystemFinishBlock finishBlock = nil;

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		return;
	}
	_settled = YES;
	sessionToFinish = _session;
	_session = nil;
	_dataTask = nil;
	timerToCancel = _timeoutTimer;
	_timeoutTimer = nil;
	resolveBlock = _resolve;
	_resolve = nil;
	_reject = nil;
	_onProgress = nil;
	finishBlock = _onFinish;
	_onFinish = nil;
	os_unfair_lock_unlock(&_lock);

	if (timerToCancel != nil) {
		dispatch_source_cancel(timerToCancel);
	}
	if (sessionToFinish != nil) {
		[sessionToFinish finishTasksAndInvalidate];
	}
	if (finishBlock != nil) {
		finishBlock(_taskId);
	}
	if (resolveBlock != nil) {
		resolveBlock(result);
	}
}

- (void)_rejectOnceWithCode:(NSString *)code message:(NSString *)message error:(nullable NSError *)error {
	NSURLSession *sessionToCancel = nil;
	NSURLSessionDataTask *taskToCancel = nil;
	dispatch_source_t timerToCancel = nil;
	RNFileSystemRejectBlock rejectBlock = nil;
	RNFileSystemFinishBlock finishBlock = nil;
	NSString *tempToDelete = nil;
	NSFileHandle *handleToClose = nil;

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		return;
	}
	_settled = YES;
	sessionToCancel = _session;
	_session = nil;
	taskToCancel = _dataTask;
	_dataTask = nil;
	timerToCancel = _timeoutTimer;
	_timeoutTimer = nil;
	handleToClose = _fileHandle;
	_fileHandle = nil;
	if (_writePath != nil) {
		tempToDelete = _writePath;
		_writePath = nil;
	}
	rejectBlock = _reject;
	_resolve = nil;
	_reject = nil;
	_onProgress = nil;
	finishBlock = _onFinish;
	_onFinish = nil;
	os_unfair_lock_unlock(&_lock);

	if (timerToCancel != nil) {
		dispatch_source_cancel(timerToCancel);
	}
	if (taskToCancel != nil) {
		[taskToCancel cancel];
	}
	if (sessionToCancel != nil) {
		[sessionToCancel invalidateAndCancel];
	}
	if (handleToClose != nil) {
		[_fileLock lock];
		[handleToClose closeAndReturnError:nil];
		[_fileLock unlock];
	}
	if (tempToDelete.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:tempToDelete error:nil];
	}
	if (finishBlock != nil) {
		finishBlock(_taskId);
	}
	if (rejectBlock != nil) {
		rejectBlock(code, message ?: code, error);
	}
}

- (BOOL)_isSettled {
	os_unfair_lock_lock(&_lock);
	BOOL settled = _settled;
	os_unfair_lock_unlock(&_lock);
	return settled;
}

- (void)_emitProgressForce:(BOOL)force {
	if (!_emitProgress) {
		return;
	}
	uint64_t now = RNFileSystemMonotonicMs();
	if (!force && _lastProgressAtMs > 0 && (now - _lastProgressAtMs) < _progressIntervalMs) {
		return;
	}
	_lastProgressAtMs = now;
	double progress = _contentLength > 0 ? MIN(1.0, MAX(0.0, (double)_bytesWritten / (double)_contentLength)) : -1.0;

	os_unfair_lock_lock(&_lock);
	RNFileSystemProgressBlock cb = nil;
	if (!_settled) {
		cb = _onProgress;
	}
	os_unfair_lock_unlock(&_lock);

	if (cb != nil) {
		cb(_taskId, @"download", _bytesWritten, _contentLength, progress);
	}
}

#pragma mark - NSURLSessionDataDelegate

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
	if ([self _isSettled]) {
		completionHandler(NSURLSessionResponseCancel);
		return;
	}

	if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
		NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
		_statusCode = http.statusCode;
		_responseHeaders = RNFileSystemLowercaseHeaders(http.allHeaderFields);
	} else {
		_statusCode = 200;
		_responseHeaders = @{};
	}

	_contentLength = response.expectedContentLength;
	_bytesWritten = 0;
	_isSuccessResponse = (_statusCode >= 200 && _statusCode < 300);

	if (_isSuccessResponse) {
		if (RNFileSystemIsExistingDirectory(_destinationPath)) {
			NSError *err = RNFileSystemMakeError(@"EISDIR", [NSString stringWithFormat:@"Destination is a directory: %@", _destinationPath]);
			_ioFailure = err;
			completionHandler(NSURLSessionResponseCancel);
			[self _rejectOnceWithCode:@"EISDIR" message:err.localizedDescription error:err];
			return;
		}
		NSError *dirError = nil;
		if (_createParentDirectories && !RNFileSystemEnsureParentDirectory(_destinationPath, &dirError)) {
			_ioFailure = dirError;
			completionHandler(NSURLSessionResponseCancel);
			[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(dirError)
							  message:dirError.localizedDescription
								error:dirError];
			return;
		}

		NSString *target = _atomic ? RNFileSystemSiblingTempPath(_destinationPath, @"download") : _destinationPath;
		NSFileManager *fm = [NSFileManager defaultManager];
		if (![fm createFileAtPath:target contents:nil attributes:nil]) {
			NSError *err = RNFileSystemMakeError(@"EIO", [NSString stringWithFormat:@"Failed to create output file: %@", target]);
			_ioFailure = err;
			completionHandler(NSURLSessionResponseCancel);
			[self _rejectOnceWithCode:@"EIO" message:err.localizedDescription error:err];
			return;
		}

		NSFileHandle *handle = [NSFileHandle fileHandleForWritingAtPath:target];
		if (handle == nil) {
			[fm removeItemAtPath:target error:nil];
			NSError *err = RNFileSystemMakeError(@"EIO", [NSString stringWithFormat:@"Failed to open output file: %@", target]);
			_ioFailure = err;
			completionHandler(NSURLSessionResponseCancel);
			[self _rejectOnceWithCode:@"EIO" message:err.localizedDescription error:err];
			return;
		}

		os_unfair_lock_lock(&_lock);
		if (_settled) {
			os_unfair_lock_unlock(&_lock);
			[handle closeAndReturnError:nil];
			[fm removeItemAtPath:target error:nil];
			completionHandler(NSURLSessionResponseCancel);
			return;
		}
		_writePath = target;
		_fileHandle = handle;
		os_unfair_lock_unlock(&_lock);

		[self _emitProgressForce:YES];
	} else if (_maxErrorBodyBytes > 0) {
		_errorBodyData = [NSMutableData data];
	}

	completionHandler(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
	didReceiveData:(NSData *)data {
	if ([self _isSettled] || data.length == 0) {
		return;
	}

	if (_isSuccessResponse) {
		[_fileLock lock];
		os_unfair_lock_lock(&_lock);
		NSFileHandle *handle = _settled ? nil : _fileHandle;
		os_unfair_lock_unlock(&_lock);
		if (handle == nil) {
			[_fileLock unlock];
			return;
		}

		NSError *writeError = nil;
		BOOL wrote = [handle writeData:data error:&writeError];
		[_fileLock unlock];
		if (!wrote) {
			_ioFailure = writeError ?: RNFileSystemMakeError(@"EIO", @"Failed writing downloaded chunk");
			[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(_ioFailure)
							  message:_ioFailure.localizedDescription
								error:_ioFailure];
			return;
		}
		_bytesWritten += (int64_t)data.length;
		[self _emitProgressForce:NO];
	} else if (_errorBodyData != nil && _errorBodyData.length < _maxErrorBodyBytes) {
		NSUInteger remaining = _maxErrorBodyBytes - _errorBodyData.length;
		NSUInteger toTake = MIN(remaining, data.length);
		[_errorBodyData appendBytes:data.bytes length:toTake];
	}
}

- (void)URLSession:(NSURLSession *)session
			  task:(NSURLSessionTask *)task
didCompleteWithError:(nullable NSError *)error {
	if ([self _isSettled]) {
		return;
	}

	if (error != nil) {
		NSError *effective = _ioFailure ?: error;
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(effective)
						  message:effective.localizedDescription
							error:effective];
		return;
	}

	if (_isSuccessResponse) {
		[_fileLock lock];
		os_unfair_lock_lock(&_lock);
		NSFileHandle *handle = _fileHandle;
		NSString *writtenPath = _writePath;
		_fileHandle = nil;
		os_unfair_lock_unlock(&_lock);

		if (handle != nil) {
			[handle synchronizeAndReturnError:nil];
			[handle closeAndReturnError:nil];
		}
		[_fileLock unlock];

		if ([self _isSettled]) {
			if (writtenPath.length > 0) {
				[[NSFileManager defaultManager] removeItemAtPath:writtenPath error:nil];
			}
			return;
		}

		if (_atomic && writtenPath.length > 0) {
			NSError *moveError = nil;
			if (!RNFileSystemAtomicReplace(writtenPath, _destinationPath, YES, &moveError)) {
				[[NSFileManager defaultManager] removeItemAtPath:writtenPath error:nil];
				[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(moveError)
								  message:moveError.localizedDescription
									error:moveError];
				return;
			}
		}

		os_unfair_lock_lock(&_lock);
		_writePath = nil;
		os_unfair_lock_unlock(&_lock);

		[self _emitProgressForce:YES];

		[self _resolveOnceWithResult:@{
			@"statusCode": @(_statusCode),
			@"bytesWritten": @((double)_bytesWritten),
			@"contentLength": @((double)_contentLength),
			@"headers": _responseHeaders ?: @{},
			@"path": _destinationPath,
		}];
	} else {
		NSMutableDictionary<NSString *, id> *result = [NSMutableDictionary dictionaryWithDictionary:@{
			@"statusCode": @(_statusCode),
			@"bytesWritten": @(0),
			@"contentLength": @((double)_contentLength),
			@"headers": _responseHeaders ?: @{},
			@"path": _destinationPath,
		}];
		if (_maxErrorBodyBytes > 0) {
			result[@"errorBody"] = _errorBodyData != nil ? RNFileSystemLossyUTF8String(_errorBodyData) : @"";
		}
		[self _resolveOnceWithResult:[result copy]];
	}
}

@end

#pragma mark - Upload Task

@interface RNFileSystemUploadTask () <NSURLSessionDataDelegate>
@end

@implementation RNFileSystemUploadTask {
	NSString *_taskId;
	NSDictionary<NSString *, id> *_options;
	RNFileSystemProgressBlock _onProgress;
	RNFileSystemResolveBlock _resolve;
	RNFileSystemRejectBlock _reject;
	RNFileSystemFinishBlock _onFinish;

	os_unfair_lock _lock;
	BOOL _settled;
	BOOL _emitProgress;
	uint64_t _progressIntervalMs;
	NSUInteger _maxResponseBodyBytes;
	double _timeoutMs;

	NSString *_tempMultipartPath;
	NSURLSession *_session;
	NSURLSessionUploadTask *_uploadTask;
	dispatch_source_t _timeoutTimer;

	NSInteger _statusCode;
	NSDictionary<NSString *, NSString *> *_responseHeaders;
	int64_t _bytesSent;
	int64_t _totalBytesExpected;
	uint64_t _lastProgressAtMs;
	NSMutableData *_responseBodyData;
}

- (instancetype)initWithTaskId:(NSString *)taskId
					   options:(NSDictionary<NSString *, id> *)options
					onProgress:(nullable RNFileSystemProgressBlock)onProgress
					   resolve:(RNFileSystemResolveBlock)resolve
						reject:(RNFileSystemRejectBlock)reject
					  onFinish:(RNFileSystemFinishBlock)onFinish {
	if (self = [super init]) {
		_taskId = [taskId copy];
		_options = [options copy];
		_onProgress = [onProgress copy];
		_resolve = [resolve copy];
		_reject = [reject copy];
		_onFinish = [onFinish copy];
		_lock = OS_UNFAIR_LOCK_INIT;
		_totalBytesExpected = -1;
	}
	return self;
}

- (void)start {
	if ([self _isSettled]) {
		return;
	}
	NSString *urlString = RNFileSystemOptionString(_options, @"url", @"");
	NSURL *url = nil;
	NSError *urlError = nil;
	if (!RNFileSystemValidateHttpURL(urlString, &url, &urlError)) {
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(urlError)
						  message:urlError.localizedDescription
							error:urlError];
		return;
	}

	NSError *pathError = nil;
	NSString *sourcePath = RNFileSystemNormalizePath(RNFileSystemOptionString(_options, @"filePath", @""), &pathError);
	if (sourcePath == nil) {
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(pathError)
						  message:pathError.localizedDescription
							error:pathError];
		return;
	}

	NSFileManager *fm = [NSFileManager defaultManager];
	BOOL isDir = NO;
	if (![fm fileExistsAtPath:sourcePath isDirectory:&isDir]) {
		[self _rejectOnceWithCode:@"ENOENT" message:[NSString stringWithFormat:@"Upload source does not exist: %@", sourcePath] error:nil];
		return;
	}
	if (isDir) {
		[self _rejectOnceWithCode:@"EISDIR" message:[NSString stringWithFormat:@"Upload source is a directory: %@", sourcePath] error:nil];
		return;
	}

	_emitProgress = RNFileSystemOptionBool(_options, @"emitProgress", NO) && _onProgress != nil;
	_progressIntervalMs = (uint64_t)MAX(0.0, RNFileSystemOptionDouble(_options, @"progressIntervalMs", 100.0));
	_maxResponseBodyBytes = (NSUInteger)MAX(0.0, RNFileSystemOptionDouble(_options, @"maxResponseBodyBytes", 65536.0));
	_timeoutMs = MAX(0.0, RNFileSystemOptionDouble(_options, @"timeoutMs", 0.0));

	double readTimeoutMs = MAX(1000.0, RNFileSystemOptionDouble(_options, @"readTimeoutMs", 60000.0));
	double connectTimeoutMs = MAX(1000.0, RNFileSystemOptionDouble(_options, @"connectTimeoutMs", 15000.0));

	NSString *mode = [RNFileSystemOptionString(_options, @"mode", @"binary") lowercaseString];
	NSString *defaultMethod = [mode isEqualToString:@"multipart"] ? @"POST" : @"PUT";
	NSString *method = [RNFileSystemOptionString(_options, @"method", defaultMethod) uppercaseString];
	NSString *mimeType = RNFileSystemOptionString(_options, @"mimeType", @"application/octet-stream");

	NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
	request.HTTPMethod = method.length > 0 ? method : defaultMethod;
	request.timeoutInterval = MAX(connectTimeoutMs, readTimeoutMs) / 1000.0;
	RNFileSystemApplyHeaders(request, _options[@"headers"]);

	NSURL *uploadFileURL = nil;
	if ([mode isEqualToString:@"multipart"]) {
		NSString *boundary = [NSString stringWithFormat:@"Boundary-%@", [[NSUUID UUID] UUIDString]];
		NSError *buildError = nil;
		NSString *multipartPath = [self _buildMultipartTempFileFromSource:sourcePath
																 boundary:boundary
																fieldName:RNFileSystemOptionString(_options, @"fieldName", @"file")
																 fileName:RNFileSystemOptionString(_options, @"fileName", @"")
																 mimeType:mimeType
																   fields:_options[@"fields"]
																	error:&buildError];
		if (multipartPath == nil) {
			[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(buildError)
							  message:buildError.localizedDescription
								error:buildError];
			return;
		}
		BOOL cancelledDuringStaging = NO;
		os_unfair_lock_lock(&_lock);
		if (_settled) {
			cancelledDuringStaging = YES;
		} else {
			_tempMultipartPath = multipartPath;
		}
		os_unfair_lock_unlock(&_lock);

		if (cancelledDuringStaging) {
			[fm removeItemAtPath:multipartPath error:nil];
			return;
		}

		uploadFileURL = [NSURL fileURLWithPath:multipartPath];
		[request setValue:[NSString stringWithFormat:@"multipart/form-data; boundary=%@", boundary]
	   forHTTPHeaderField:@"Content-Type"];
	} else {
		uploadFileURL = [NSURL fileURLWithPath:sourcePath];
		if ([request valueForHTTPHeaderField:@"Content-Type"].length == 0) {
			[request setValue:(mimeType.length > 0 ? mimeType : @"application/octet-stream")
		   forHTTPHeaderField:@"Content-Type"];
		}
	}

	int64_t uploadLength = RNFileSystemFileSize(uploadFileURL.path);
	_totalBytesExpected = uploadLength;
	if ([request valueForHTTPHeaderField:@"Content-Length"].length == 0) {
		[request setValue:[NSString stringWithFormat:@"%lld", uploadLength] forHTTPHeaderField:@"Content-Length"];
	}

	NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
	config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
	config.URLCache = nil;
	config.timeoutIntervalForRequest = readTimeoutMs / 1000.0;
	if (_timeoutMs > 0.0) {
		config.timeoutIntervalForResource = _timeoutMs / 1000.0;
	}

	NSOperationQueue *delegateQueue = [[NSOperationQueue alloc] init];
	delegateQueue.maxConcurrentOperationCount = 1;
	delegateQueue.qualityOfService = NSQualityOfServiceUserInitiated;

	NSURLSession *session = [NSURLSession sessionWithConfiguration:config
														  delegate:self
													 delegateQueue:delegateQueue];
	NSURLSessionUploadTask *task = [session uploadTaskWithRequest:request fromFile:uploadFileURL];

	BOOL alreadySettled = NO;
	os_unfair_lock_lock(&_lock);
	if (_settled) {
		alreadySettled = YES;
	} else {
		_session = session;
		_uploadTask = task;
	}
	os_unfair_lock_unlock(&_lock);

	if (alreadySettled) {
		[session invalidateAndCancel];
		[self _cleanupTempMultipart];
		return;
	}

	if (_timeoutMs > 0.0) {
		[self _armTimeoutTimer];
	}

	[task resume];
}

- (nullable NSString *)_buildMultipartTempFileFromSource:(NSString *)sourcePath
												boundary:(NSString *)boundary
											   fieldName:(NSString *)fieldName
												fileName:(NSString *)fileName
												mimeType:(NSString *)mimeType
												  fields:(id)rawFields
												   error:(NSError **)error {
	NSString *tempDir = RNFileSystemTrimTrailingSlash(NSTemporaryDirectory());
	NSString *tempPath = [tempDir stringByAppendingPathComponent:
		[NSString stringWithFormat:@"sdcx-fs-upload-%@.multipart", [[NSUUID UUID] UUIDString]]];
	NSDictionary *fieldsDict = [rawFields isKindOfClass:[NSDictionary class]] ? (NSDictionary *)rawFields : nil;
	if (!RNFileSystemWriteMultipartFile(sourcePath, tempPath, boundary, fieldName, fileName, mimeType, fieldsDict, error)) {
		return nil;
	}
	return tempPath;
}

- (void)_cleanupTempMultipart {
	NSString *path = nil;
	os_unfair_lock_lock(&_lock);
	path = _tempMultipartPath;
	_tempMultipartPath = nil;
	os_unfair_lock_unlock(&_lock);

	if (path.length > 0) {
		[[NSFileManager defaultManager] removeItemAtPath:path error:nil];
	}
}

- (void)_armTimeoutTimer {
	dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0));
	uint64_t delayNs = (uint64_t)(_timeoutMs * 1000000.0);
	dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, (int64_t)delayNs), DISPATCH_TIME_FOREVER, 50 * NSEC_PER_MSEC);
	__weak RNFileSystemUploadTask *weakSelf = self;
	dispatch_source_set_event_handler(timer, ^{
		__strong RNFileSystemUploadTask *strongSelf = weakSelf;
		if (strongSelf == nil) {
			return;
		}
		[strongSelf _rejectOnceWithCode:@"ETIMEOUT"
								message:[NSString stringWithFormat:@"Upload timed out after %.0fms", strongSelf->_timeoutMs]
								  error:nil];
	});

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		dispatch_source_cancel(timer);
		dispatch_resume(timer);
		return;
	}
	_timeoutTimer = timer;
	os_unfair_lock_unlock(&_lock);
	dispatch_resume(timer);
}

- (void)cancel {
	[self _rejectOnceWithCode:@"ECANCELLED" message:@"Upload cancelled" error:nil];
}

- (BOOL)_isSettled {
	os_unfair_lock_lock(&_lock);
	BOOL settled = _settled;
	os_unfair_lock_unlock(&_lock);
	return settled;
}

- (void)_resolveOnceWithResult:(NSDictionary<NSString *, id> *)result {
	NSURLSession *sessionToFinish = nil;
	dispatch_source_t timerToCancel = nil;
	RNFileSystemResolveBlock resolveBlock = nil;
	RNFileSystemFinishBlock finishBlock = nil;

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		return;
	}
	_settled = YES;
	sessionToFinish = _session;
	_session = nil;
	_uploadTask = nil;
	timerToCancel = _timeoutTimer;
	_timeoutTimer = nil;
	resolveBlock = _resolve;
	_resolve = nil;
	_reject = nil;
	_onProgress = nil;
	finishBlock = _onFinish;
	_onFinish = nil;
	os_unfair_lock_unlock(&_lock);

	if (timerToCancel != nil) {
		dispatch_source_cancel(timerToCancel);
	}
	if (sessionToFinish != nil) {
		[sessionToFinish finishTasksAndInvalidate];
	}
	[self _cleanupTempMultipart];
	if (finishBlock != nil) {
		finishBlock(_taskId);
	}
	if (resolveBlock != nil) {
		resolveBlock(result);
	}
}

- (void)_rejectOnceWithCode:(NSString *)code message:(NSString *)message error:(nullable NSError *)error {
	NSURLSession *sessionToCancel = nil;
	NSURLSessionUploadTask *taskToCancel = nil;
	dispatch_source_t timerToCancel = nil;
	RNFileSystemRejectBlock rejectBlock = nil;
	RNFileSystemFinishBlock finishBlock = nil;

	os_unfair_lock_lock(&_lock);
	if (_settled) {
		os_unfair_lock_unlock(&_lock);
		return;
	}
	_settled = YES;
	sessionToCancel = _session;
	_session = nil;
	taskToCancel = _uploadTask;
	_uploadTask = nil;
	timerToCancel = _timeoutTimer;
	_timeoutTimer = nil;
	rejectBlock = _reject;
	_resolve = nil;
	_reject = nil;
	_onProgress = nil;
	finishBlock = _onFinish;
	_onFinish = nil;
	os_unfair_lock_unlock(&_lock);

	if (timerToCancel != nil) {
		dispatch_source_cancel(timerToCancel);
	}
	if (taskToCancel != nil) {
		[taskToCancel cancel];
	}
	if (sessionToCancel != nil) {
		[sessionToCancel invalidateAndCancel];
	}
	[self _cleanupTempMultipart];
	if (finishBlock != nil) {
		finishBlock(_taskId);
	}
	if (rejectBlock != nil) {
		rejectBlock(code, message ?: code, error);
	}
}

#pragma mark - NSURLSessionDataDelegate

- (void)URLSession:(NSURLSession *)session
			  task:(NSURLSessionTask *)task
   didSendBodyData:(int64_t)bytesSent
	totalBytesSent:(int64_t)totalBytesSent
totalBytesExpectedToSend:(int64_t)totalBytesExpectedToSend {
	if ([self _isSettled]) {
		return;
	}
	_bytesSent = totalBytesSent;
	if (totalBytesExpectedToSend > 0) {
		_totalBytesExpected = totalBytesExpectedToSend;
	}

	if (!_emitProgress) {
		return;
	}
	uint64_t now = RNFileSystemMonotonicMs();
	BOOL isFinal = (_totalBytesExpected > 0 && totalBytesSent >= _totalBytesExpected);
	if (!isFinal && _lastProgressAtMs > 0 && (now - _lastProgressAtMs) < _progressIntervalMs) {
		return;
	}
	_lastProgressAtMs = now;
	double progress = _totalBytesExpected > 0 ? MIN(1.0, MAX(0.0, (double)totalBytesSent / (double)_totalBytesExpected)) : -1.0;

	os_unfair_lock_lock(&_lock);
	RNFileSystemProgressBlock cb = nil;
	if (!_settled) {
		cb = _onProgress;
	}
	os_unfair_lock_unlock(&_lock);

	if (cb != nil) {
		cb(_taskId, @"upload", totalBytesSent, _totalBytesExpected, progress);
	}
}

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
didReceiveResponse:(NSURLResponse *)response
 completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
	if ([self _isSettled]) {
		completionHandler(NSURLSessionResponseCancel);
		return;
	}
	if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
		NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
		_statusCode = http.statusCode;
		_responseHeaders = RNFileSystemLowercaseHeaders(http.allHeaderFields);
	} else {
		_statusCode = 200;
		_responseHeaders = @{};
	}
	if (_maxResponseBodyBytes > 0) {
		_responseBodyData = [NSMutableData data];
	}
	completionHandler(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session
		  dataTask:(NSURLSessionDataTask *)dataTask
	didReceiveData:(NSData *)data {
	if ([self _isSettled] || data.length == 0) {
		return;
	}
	if (_responseBodyData != nil && _responseBodyData.length < _maxResponseBodyBytes) {
		NSUInteger remaining = _maxResponseBodyBytes - _responseBodyData.length;
		NSUInteger toTake = MIN(remaining, data.length);
		[_responseBodyData appendBytes:data.bytes length:toTake];
	}
}

- (void)URLSession:(NSURLSession *)session
			  task:(NSURLSessionTask *)task
didCompleteWithError:(nullable NSError *)error {
	if ([self _isSettled]) {
		return;
	}
	if (error != nil) {
		[self _rejectOnceWithCode:RNFileSystemErrorCodeFromNSError(error)
						  message:error.localizedDescription
							error:error];
		return;
	}

	int64_t bytesSent = MAX(_bytesSent, task.countOfBytesSent);
	if (bytesSent == 0 && _totalBytesExpected > 0) {
		bytesSent = _totalBytesExpected;
	}
	NSString *body = _responseBodyData != nil ? RNFileSystemLossyUTF8String(_responseBodyData) : @"";
	[self _resolveOnceWithResult:@{
		@"statusCode": @(_statusCode),
		@"headers": _responseHeaders ?: @{},
		@"body": body,
		@"bytesSent": @((double)bytesSent),
	}];
}

@end
