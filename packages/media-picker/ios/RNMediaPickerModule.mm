#import "RNMediaPickerModule.h"
#import "RNMediaPickerFileHelper.h"
#import "RNMediaPickerImageHelper.h"
#import "RNMediaPickerLibraryHelper.h"
#import "RNMediaPickerVideoHelper.h"

#import <AVFoundation/AVFoundation.h>
#import <Photos/Photos.h>
#import <PhotosUI/PhotosUI.h>
#import <React/RCTUtils.h>
#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <os/lock.h>

#pragma mark - Top View Controller & Config Helpers

static UIWindowScene * _Nullable RNMediaPickerActiveWindowScene(void) {
	UIWindow *keyWindow = RCTKeyWindow();
	if ([keyWindow.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
		return keyWindow.windowScene;
	}
	UIWindowScene *fallback = nil;
	for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
		if (![scene isKindOfClass:[UIWindowScene class]] ||
			![scene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
			continue;
		}
		UIWindowScene *windowScene = (UIWindowScene *)scene;
		if (windowScene.activationState == UISceneActivationStateForegroundActive) {
			return windowScene;
		}
		if (fallback == nil && windowScene.activationState == UISceneActivationStateForegroundInactive) {
			fallback = windowScene;
		}
	}
	return fallback;
}

static UIWindow * _Nullable RNMediaPickerPrimaryWindow(void) {
	UIWindowScene *scene = RNMediaPickerActiveWindowScene();
	if (scene != nil) {
		UIWindow *fallback = nil;
		for (UIWindow *window in scene.windows) {
			if (window.isHidden || window.rootViewController == nil) {
				continue;
			}
			if (window.isKeyWindow && window.windowLevel == UIWindowLevelNormal) {
				return window;
			}
			if (fallback == nil && window.windowLevel == UIWindowLevelNormal) {
				fallback = window;
			}
		}
		if (fallback != nil) {
			return fallback;
		}
	}
	UIWindow *keyWindow = RCTKeyWindow();
	if (!keyWindow.isHidden && keyWindow.rootViewController != nil) {
		return keyWindow;
	}
	return nil;
}

static UIViewController * _Nullable RNMediaPickerTopViewController(void) {
	UIWindow *window = RNMediaPickerPrimaryWindow();
	UIViewController *vc = window.rootViewController;
	while (vc.presentedViewController != nil && !vc.presentedViewController.isBeingDismissed) {
		vc = vc.presentedViewController;
	}
	if (vc == nil ||
		vc.view.window == nil ||
		vc.presentedViewController != nil ||
		vc.isBeingDismissed ||
		vc.isBeingPresented) {
		return nil;
	}
	return vc;
}

static RNMediaPickerImageConfig RNMediaPickerParseImageConfig(NSDictionary *options) {
	RNMediaPickerImageConfig cfg;
	cfg.maxWidth = MAX((NSInteger)0, RNMediaPickerIntegerFromObject(options[@"maxWidth"], 0));
	cfg.maxHeight = MAX((NSInteger)0, RNMediaPickerIntegerFromObject(options[@"maxHeight"], 0));
	cfg.quality = MAX(0.05, MIN(1.0, RNMediaPickerDoubleFromObject(options[@"quality"], 0.9)));
	cfg.normalizeOrientation = RNMediaPickerBoolFromObject(options[@"normalizeOrientation"], NO);
	cfg.convertHeicToJpeg = RNMediaPickerBoolFromObject(options[@"convertHeicToJpeg"], YES);
	return cfg;
}

static RNMediaPickerVideoConfig RNMediaPickerParseVideoConfig(NSDictionary *options) {
	RNMediaPickerVideoConfig cfg;
	cfg.includeThumbnail = RNMediaPickerBoolFromObject(options[@"includeVideoThumbnail"], NO);
	cfg.thumbnailMaxSize = MAX((NSInteger)1, RNMediaPickerIntegerFromObject(options[@"videoThumbnailMaxSize"], 640));
	return cfg;
}

#pragma mark - Active Picker / Camera Session

@interface RNMediaPickerSession : NSObject <
	PHPickerViewControllerDelegate,
	UIImagePickerControllerDelegate,
	UINavigationControllerDelegate,
	UIAdaptivePresentationControllerDelegate
>

@property (nonatomic, copy, readonly) NSString *sessionId;
@property (nonatomic, weak, nullable) UIViewController *presentedController;

- (instancetype)initWithSessionId:(NSString *)sessionId
					  imageConfig:(RNMediaPickerImageConfig)imageConfig
					  videoConfig:(RNMediaPickerVideoConfig)videoConfig
					  saveToAlbum:(BOOL)saveToAlbum
							album:(NSString *)album
					  workerQueue:(dispatch_queue_t)workerQueue
						onResolve:(void (^)(NSDictionary *result))onResolve
						 onReject:(void (^)(NSString *code, NSString *message, NSError * _Nullable error))onReject;

- (BOOL)isSettled;
- (void)resolveWithResult:(NSDictionary *)result;
- (void)rejectWithCode:(NSString *)code message:(NSString *)message error:(NSError * _Nullable)error;
- (void)cancelForInvalidation;

@end

@implementation RNMediaPickerSession {
	RNMediaPickerImageConfig _imageConfig;
	RNMediaPickerVideoConfig _videoConfig;
	BOOL _saveToAlbum;
	NSString *_album;
	dispatch_queue_t _workerQueue;
	void (^_onResolve)(NSDictionary *result);
	void (^_onReject)(NSString *code, NSString *message, NSError * _Nullable error);
	os_unfair_lock _lock;
	BOOL _settled;
	BOOL _processingStarted;
}

- (instancetype)initWithSessionId:(NSString *)sessionId
					  imageConfig:(RNMediaPickerImageConfig)imageConfig
					  videoConfig:(RNMediaPickerVideoConfig)videoConfig
					  saveToAlbum:(BOOL)saveToAlbum
							album:(NSString *)album
					  workerQueue:(dispatch_queue_t)workerQueue
						onResolve:(void (^)(NSDictionary *result))onResolve
						 onReject:(void (^)(NSString *code, NSString *message, NSError * _Nullable error))onReject {
	if (self = [super init]) {
		_sessionId = [sessionId copy];
		_imageConfig = imageConfig;
		_videoConfig = videoConfig;
		_saveToAlbum = saveToAlbum;
		_album = [album copy] ?: @"";
		_workerQueue = workerQueue;
		_onResolve = [onResolve copy];
		_onReject = [onReject copy];
		_lock = OS_UNFAIR_LOCK_INIT;
		_settled = NO;
		_processingStarted = NO;
	}
	return self;
}

- (BOOL)isSettled {
	os_unfair_lock_lock(&_lock);
	BOOL settled = _settled;
	os_unfair_lock_unlock(&_lock);
	return settled;
}

- (void)resolveWithResult:(NSDictionary *)result {
	void (^cb)(NSDictionary *) = nil;
	os_unfair_lock_lock(&_lock);
	if (!_settled) {
		_settled = YES;
		cb = _onResolve;
		_onResolve = nil;
		_onReject = nil;
	}
	os_unfair_lock_unlock(&_lock);

	if (cb != nil) {
		dispatch_async(dispatch_get_main_queue(), ^{
			cb(result);
		});
	}
}

- (void)rejectWithCode:(NSString *)code message:(NSString *)message error:(NSError * _Nullable)error {
	void (^cb)(NSString *, NSString *, NSError * _Nullable) = nil;
	os_unfair_lock_lock(&_lock);
	if (!_settled) {
		_settled = YES;
		cb = _onReject;
		_onResolve = nil;
		_onReject = nil;
	}
	os_unfair_lock_unlock(&_lock);

	if (cb != nil) {
		dispatch_async(dispatch_get_main_queue(), ^{
			cb(code, message, error);
		});
	}
}

- (BOOL)_markProcessingStarted {
	os_unfair_lock_lock(&_lock);
	BOOL canStart = !_settled && !_processingStarted;
	if (canStart) {
		_processingStarted = YES;
	}
	os_unfair_lock_unlock(&_lock);
	return canStart;
}

- (void)_dismissController:(UIViewController *)controller completion:(void (^)(void))completion {
	if (controller.presentingViewController != nil && !controller.isBeingDismissed) {
		[controller dismissViewControllerAnimated:YES completion:completion];
	} else {
		completion();
	}
}

- (void)cancelForInvalidation {
	[self rejectWithCode:@"ECANCELLED"
				 message:@"Media picker session cancelled due to module invalidation."
				   error:nil];

	NSString *sessionId = _sessionId;
	dispatch_async(dispatch_get_main_queue(), ^{
		UIViewController *vc = self.presentedController;
		if (vc != nil && vc.presentingViewController != nil && !vc.isBeingDismissed) {
			[vc dismissViewControllerAnimated:NO completion:nil];
		}
		self.presentedController = nil;
	});
	dispatch_async(_workerQueue, ^{
		RNMediaPickerRemoveSessionDir(sessionId);
	});
}

#pragma mark - UIAdaptivePresentationControllerDelegate

- (void)presentationControllerDidDismiss:(UIPresentationController *)presentationController {
	os_unfair_lock_lock(&_lock);
	BOOL alreadyHandling = _settled || _processingStarted;
	os_unfair_lock_unlock(&_lock);
	if (alreadyHandling) {
		return;
	}
	self.presentedController = nil;
	[self resolveWithResult:@{ @"canceled": @YES, @"assets": @[] }];
}

#pragma mark - PHPickerViewControllerDelegate

- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
	if (![self _markProcessingStarted]) {
		return;
	}

	self.presentedController = nil;

	if (results.count == 0) {
		[self _dismissController:picker completion:^{
			[self resolveWithResult:@{ @"canceled": @YES, @"assets": @[] }];
		}];
		return;
	}

	dispatch_group_t group = dispatch_group_create();
	dispatch_group_enter(group);
	[self _dismissController:picker completion:^{
		dispatch_group_leave(group);
	}];

	NSArray<PHPickerResult *> *resultsCopy = [results copy];
	NSString *sessionId = _sessionId;
	RNMediaPickerImageConfig imageConfig = _imageConfig;
	RNMediaPickerVideoConfig videoConfig = _videoConfig;
	dispatch_queue_t workerQueue = _workerQueue;

	dispatch_group_enter(group);
	dispatch_async(workerQueue, ^{
		if ([self isSettled]) {
			RNMediaPickerRemoveSessionDir(sessionId);
			dispatch_group_leave(group);
			return;
		}

		NSError *dirErr = nil;
		NSString *sessionDir = RNMediaPickerEnsureSessionDir(sessionId, &dirErr);
		if (sessionDir == nil) {
			[self rejectWithCode:RNMediaPickerErrorCodeFromError(dirErr)
						 message:dirErr.localizedDescription ?: @"Failed to create cache directory."
						   error:dirErr];
			dispatch_group_leave(group);
			return;
		}

		NSUInteger count = resultsCopy.count;
		NSMutableArray *orderedAssets = [NSMutableArray arrayWithCapacity:count];
		for (NSUInteger i = 0; i < count; i++) {
			[orderedAssets addObject:[NSNull null]];
		}
		NSMutableSet<NSString *> *usedNames = [NSMutableSet set];
		NSLock *stateLock = [[NSLock alloc] init];
		__block NSError *firstError = nil;

		for (NSUInteger idx = 0; idx < count; idx++) {
			PHPickerResult *item = resultsCopy[idx];
			NSItemProvider *provider = item.itemProvider;
			NSString *assetId = item.assetIdentifier;

			BOOL isVideo = NO;
			NSString *typeId = nil;
			if ([provider hasItemConformingToTypeIdentifier:UTTypeMovie.identifier]) {
				isVideo = YES;
				typeId = UTTypeMovie.identifier;
			} else if ([provider hasItemConformingToTypeIdentifier:UTTypeVideo.identifier]) {
				isVideo = YES;
				typeId = UTTypeVideo.identifier;
			} else if ([provider hasItemConformingToTypeIdentifier:UTTypeGIF.identifier]) {
				isVideo = NO;
				typeId = UTTypeGIF.identifier;
			} else if ([provider hasItemConformingToTypeIdentifier:UTTypeImage.identifier]) {
				isVideo = NO;
				typeId = UTTypeImage.identifier;
			}

			if (typeId == nil) {
				[stateLock lock];
				if (firstError == nil) {
					firstError = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Selected item has an unsupported media type.");
				}
				[stateLock unlock];
				continue;
			}

			dispatch_group_enter(group);
			[provider loadFileRepresentationForTypeIdentifier:typeId
											completionHandler:^(NSURL * _Nullable tempURL, NSError * _Nullable loadErr) {
				if ([self isSettled]) {
					dispatch_group_leave(group);
					return;
				}
				if (loadErr != nil || tempURL == nil) {
					[stateLock lock];
					if (firstError == nil) {
						firstError = loadErr ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to load selected media.");
					}
					[stateLock unlock];
					dispatch_group_leave(group);
					return;
				}

				// Must copy synchronously before this completion handler returns,
				// because NSItemProvider deletes tempURL immediately after exit.
				NSString *ext = tempURL.pathExtension.lowercaseString;
				if (!RNMediaPickerIsRecognizedMediaExtension(ext)) {
					ext = RNMediaPickerExtensionForUTTypeIdentifier(typeId, isVideo ? @"mov" : @"jpg");
				}
				NSString *baseName = provider.suggestedName.length > 0
					? provider.suggestedName
					: [NSString stringWithFormat:@"media_%lu", (unsigned long)(idx + 1)];
				NSString *preferredName = RNMediaPickerIsRecognizedMediaExtension(baseName.pathExtension)
					? baseName
					: [NSString stringWithFormat:@"%@.%@", baseName, ext];

				NSError *copyErr = nil;
				NSURL *stagedURL = RNMediaPickerCopyFileIntoSession(
					tempURL,
					sessionDir,
					preferredName,
					usedNames,
					stateLock,
					&copyErr
				);

				if (stagedURL == nil) {
					[stateLock lock];
					if (firstError == nil) {
						firstError = copyErr ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to copy selected media.");
					}
					[stateLock unlock];
					dispatch_group_leave(group);
					return;
				}

				dispatch_async(workerQueue, ^{
					@autoreleasepool {
						if ([self isSettled]) {
							dispatch_group_leave(group);
							return;
						}
						NSError *procErr = nil;
						NSDictionary *assetDict = nil;
						if (isVideo) {
							assetDict = RNMediaPickerProcessVideoFile(
								stagedURL,
								sessionDir,
								assetId,
								videoConfig,
								usedNames,
								stateLock,
								&procErr
							);
						} else {
							assetDict = RNMediaPickerProcessImageFile(
								stagedURL,
								sessionDir,
								assetId,
								imageConfig,
								usedNames,
								stateLock,
								&procErr
							);
						}

						[stateLock lock];
						if (assetDict != nil) {
							orderedAssets[idx] = assetDict;
						} else if (firstError == nil) {
							firstError = procErr ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to process selected media.");
						}
						[stateLock unlock];
						dispatch_group_leave(group);
					}
				});
			}];
		}

		dispatch_group_notify(group, workerQueue, ^{
			if ([self isSettled]) {
				RNMediaPickerRemoveSessionDir(sessionId);
				return;
			}
			if (firstError != nil) {
				RNMediaPickerRemoveSessionDir(sessionId);
				[self rejectWithCode:RNMediaPickerErrorCodeFromError(firstError)
							 message:firstError.localizedDescription ?: @"Failed to process selected media."
							   error:firstError];
				return;
			}

			NSMutableArray<NSDictionary *> *finalAssets = [NSMutableArray arrayWithCapacity:count];
			for (id entry in orderedAssets) {
				if ([entry isKindOfClass:[NSDictionary class]]) {
					[finalAssets addObject:(NSDictionary *)entry];
				}
			}
			if (finalAssets.count == 0) {
				RNMediaPickerRemoveSessionDir(sessionId);
				[self resolveWithResult:@{ @"canceled": @YES, @"assets": @[] }];
			} else {
				[self resolveWithResult:@{ @"canceled": @NO, @"assets": finalAssets }];
			}
		});

		dispatch_group_leave(group);
	});
}

#pragma mark - UIImagePickerControllerDelegate

- (void)imagePickerControllerDidCancel:(UIImagePickerController *)picker {
	if (![self _markProcessingStarted]) {
		return;
	}
	self.presentedController = nil;
	[self _dismissController:picker completion:^{
		[self resolveWithResult:@{ @"canceled": @YES, @"assets": @[] }];
	}];
}

- (void)imagePickerController:(UIImagePickerController *)picker
didFinishPickingMediaWithInfo:(NSDictionary<UIImagePickerControllerInfoKey, id> *)info {
	if (![self _markProcessingStarted]) {
		return;
	}
	self.presentedController = nil;

	dispatch_group_t group = dispatch_group_create();
	dispatch_group_enter(group);
	[self _dismissController:picker completion:^{
		dispatch_group_leave(group);
	}];

	NSDictionary<UIImagePickerControllerInfoKey, id> *infoCopy = [info copy];
	NSString *sessionId = _sessionId;
	RNMediaPickerImageConfig imageConfig = _imageConfig;
	RNMediaPickerVideoConfig videoConfig = _videoConfig;
	BOOL saveToAlbum = _saveToAlbum;
	NSString *album = _album;
	dispatch_queue_t workerQueue = _workerQueue;

	__block NSDictionary *finalAsset = nil;
	__block NSError *finalError = nil;

	dispatch_group_enter(group);
	dispatch_async(workerQueue, ^{
		@autoreleasepool {
			if ([self isSettled]) {
				dispatch_group_leave(group);
				return;
			}

			NSError *dirErr = nil;
			NSString *sessionDir = RNMediaPickerEnsureSessionDir(sessionId, &dirErr);
			if (sessionDir == nil) {
				finalError = dirErr ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to create cache directory.");
				dispatch_group_leave(group);
				return;
			}

			NSString *mediaTypeStr = infoCopy[UIImagePickerControllerMediaType];
			BOOL isVideo = [mediaTypeStr isEqualToString:UTTypeMovie.identifier] ||
						   [mediaTypeStr isEqualToString:UTTypeVideo.identifier] ||
						   infoCopy[UIImagePickerControllerMediaURL] != nil;

			NSDictionary *assetDict = nil;
			NSError *procErr = nil;

			if (isVideo) {
				NSURL *mediaURL = infoCopy[UIImagePickerControllerMediaURL];
				if (mediaURL == nil) {
					procErr = RNMediaPickerMakeError(@"EFAILED", @"Captured video URL is missing.");
				} else {
					NSString *ext = RNMediaPickerIsRecognizedMediaExtension(mediaURL.pathExtension)
						? mediaURL.pathExtension.lowercaseString
						: @"mov";
					NSString *preferredName = [NSString stringWithFormat:@"capture_%@.%@",
						[[[NSUUID UUID] UUIDString] substringToIndex:8].lowercaseString, ext];
					NSURL *stagedURL = RNMediaPickerCopyFileIntoSession(mediaURL, sessionDir, preferredName, nil, nil, &procErr);
					if (stagedURL != nil) {
						assetDict = RNMediaPickerProcessVideoFile(stagedURL, sessionDir, nil, videoConfig, nil, nil, &procErr);
					}
				}
			} else {
				NSURL *imageURL = infoCopy[UIImagePickerControllerImageURL];
				if (imageURL != nil) {
					NSString *ext = RNMediaPickerIsRecognizedMediaExtension(imageURL.pathExtension)
						? imageURL.pathExtension.lowercaseString
						: @"jpg";
					NSString *preferredName = [NSString stringWithFormat:@"capture_%@.%@",
						[[[NSUUID UUID] UUIDString] substringToIndex:8].lowercaseString, ext];
					NSURL *stagedURL = RNMediaPickerCopyFileIntoSession(imageURL, sessionDir, preferredName, nil, nil, &procErr);
					if (stagedURL != nil) {
						assetDict = RNMediaPickerProcessImageFile(stagedURL, sessionDir, nil, imageConfig, nil, nil, &procErr);
					}
				} else {
					UIImage *originalImage = infoCopy[UIImagePickerControllerOriginalImage];
					NSDictionary *metadata = infoCopy[UIImagePickerControllerMediaMetadata];
					if (originalImage != nil) {
						assetDict = RNMediaPickerSaveCapturedImage(originalImage, metadata, sessionDir, imageConfig, &procErr);
					} else {
						procErr = RNMediaPickerMakeError(@"EFAILED", @"Captured photo data is missing.");
					}
				}
			}

			if (assetDict == nil) {
				finalError = procErr ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to process captured media.");
				dispatch_group_leave(group);
				return;
			}

			if (!saveToAlbum) {
				finalAsset = assetDict;
				dispatch_group_leave(group);
				return;
			}

			NSURL *stagedFileURL = [NSURL fileURLWithPath:assetDict[@"path"]];
			RNMediaPickerSaveFileToLibrary(
				stagedFileURL,
				isVideo ? @"video" : @"photo",
				album,
				assetDict[@"fileName"],
				^(NSDictionary * _Nullable saveResult, NSError * _Nullable saveErr) {
					if (saveErr != nil) {
						finalError = saveErr;
					} else {
						NSMutableDictionary *enriched = [assetDict mutableCopy];
						NSString *savedAssetId = saveResult[@"assetId"];
						if (savedAssetId.length > 0) {
							enriched[@"assetId"] = savedAssetId;
						}
						finalAsset = enriched;
					}
					dispatch_group_leave(group);
				}
			);
		}
	});

	dispatch_group_notify(group, workerQueue, ^{
		if ([self isSettled]) {
			RNMediaPickerRemoveSessionDir(sessionId);
			return;
		}
		if (finalError != nil || finalAsset == nil) {
			RNMediaPickerRemoveSessionDir(sessionId);
			NSError *err = finalError ?: RNMediaPickerMakeError(@"EFAILED", @"Failed to process captured media.");
			[self rejectWithCode:RNMediaPickerErrorCodeFromError(err)
						 message:err.localizedDescription ?: @"Failed to process captured media."
						   error:err];
			return;
		}
		[self resolveWithResult:@{ @"canceled": @NO, @"assets": @[finalAsset] }];
	});
}

@end

#pragma mark - RNMediaPickerModule

@implementation RNMediaPickerModule {
	dispatch_queue_t _workerQueue;
	os_unfair_lock _lock;
	RNMediaPickerSession * _Nullable _activeSession;
	BOOL _invalidated;
}

RCT_EXPORT_MODULE(RNMediaPicker)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_workerQueue = dispatch_queue_create("com.sdcx.mediapicker.worker", DISPATCH_QUEUE_CONCURRENT);
		_lock = OS_UNFAIR_LOCK_INIT;
		_activeSession = nil;
		_invalidated = NO;
	}
	return self;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeMediaPickerSpecJSI>(params);
}

- (void)invalidate {
	RNMediaPickerSession *sessionToCancel = nil;
	os_unfair_lock_lock(&_lock);
	_invalidated = YES;
	sessionToCancel = _activeSession;
	_activeSession = nil;
	os_unfair_lock_unlock(&_lock);

	if (sessionToCancel != nil) {
		[sessionToCancel cancelForInvalidation];
	}
}

- (BOOL)_isInvalidated {
	os_unfair_lock_lock(&_lock);
	BOOL inv = _invalidated;
	os_unfair_lock_unlock(&_lock);
	return inv;
}

- (NSString * _Nullable)_activeSessionId {
	os_unfair_lock_lock(&_lock);
	NSString *sessionId = _activeSession.sessionId;
	os_unfair_lock_unlock(&_lock);
	return sessionId;
}

- (BOOL)_tryRegisterSession:(RNMediaPickerSession *)session reject:(RCTPromiseRejectBlock)reject {
	os_unfair_lock_lock(&_lock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_lock);
		reject(@"ECANCELLED", @"MediaPicker module has been invalidated.", nil);
		return NO;
	}
	if (_activeSession != nil) {
		os_unfair_lock_unlock(&_lock);
		reject(@"EBUSY", @"Another media picker or camera session is already active.", nil);
		return NO;
	}
	_activeSession = session;
	os_unfair_lock_unlock(&_lock);
	return YES;
}

- (void)_clearActiveSession:(RNMediaPickerSession *)session {
	os_unfair_lock_lock(&_lock);
	if (_activeSession == session) {
		_activeSession = nil;
	}
	os_unfair_lock_unlock(&_lock);
}

#pragma mark - pickMedia

- (void)pickMedia:(NSDictionary *)options
		  resolve:(RCTPromiseResolveBlock)resolve
		   reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *mediaType = RNMediaPickerStringFromObject(copiedOptions[@"mediaType"]);
	if (mediaType.length == 0) {
		mediaType = @"photo";
	}
	NSInteger selectionLimit = MAX((NSInteger)0, RNMediaPickerIntegerFromObject(copiedOptions[@"selectionLimit"], 1));
	BOOL orderedSelection = RNMediaPickerBoolFromObject(copiedOptions[@"orderedSelection"], YES);
	RNMediaPickerImageConfig imageConfig = RNMediaPickerParseImageConfig(copiedOptions);
	RNMediaPickerVideoConfig videoConfig = RNMediaPickerParseVideoConfig(copiedOptions);

	NSString *sessionId = RNMediaPickerCreateSessionId();
	__weak RNMediaPickerModule *weakSelf = self;
	__block __weak RNMediaPickerSession *weakSession = nil;

	RNMediaPickerSession *session = [[RNMediaPickerSession alloc]
		initWithSessionId:sessionId
			  imageConfig:imageConfig
			  videoConfig:videoConfig
			  saveToAlbum:NO
					album:@""
			  workerQueue:_workerQueue
				onResolve:^(NSDictionary *result) {
					[weakSelf _clearActiveSession:weakSession];
					resolve(result);
				}
				 onReject:^(NSString *code, NSString *message, NSError * _Nullable error) {
					[weakSelf _clearActiveSession:weakSession];
					reject(code, message, error);
				}];
	weakSession = session;

	if (![self _tryRegisterSession:session reject:reject]) {
		return;
	}

	dispatch_async(dispatch_get_main_queue(), ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated] || [session isSettled]) {
			[session rejectWithCode:@"ECANCELLED" message:@"MediaPicker module invalidated." error:nil];
			return;
		}

		UIViewController *presenter = RNMediaPickerTopViewController();
		if (presenter == nil) {
			[session rejectWithCode:@"ENOACTIVITY"
							message:@"No active view controller available to present media picker."
							  error:nil];
			return;
		}

		PHPickerConfiguration *config =
			[[PHPickerConfiguration alloc] initWithPhotoLibrary:[PHPhotoLibrary sharedPhotoLibrary]];
		config.selectionLimit = selectionLimit;
		if (@available(iOS 15.0, *)) {
			config.selection = orderedSelection
				? PHPickerConfigurationSelectionOrdered
				: PHPickerConfigurationSelectionDefault;
		}
		config.preferredAssetRepresentationMode = PHPickerConfigurationAssetRepresentationModeCurrent;

		if ([mediaType isEqualToString:@"photo"]) {
			config.filter = [PHPickerFilter imagesFilter];
		} else if ([mediaType isEqualToString:@"video"]) {
			config.filter = [PHPickerFilter videosFilter];
		} else {
			config.filter = [PHPickerFilter anyFilterMatchingSubfilters:@[
				[PHPickerFilter imagesFilter],
				[PHPickerFilter videosFilter],
			]];
		}

		PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:config];
		picker.delegate = session;
		picker.presentationController.delegate = session;
		session.presentedController = picker;
		[presenter presentViewController:picker animated:YES completion:nil];
	});
}

#pragma mark - captureMedia

- (void)captureMedia:(NSDictionary *)options
			 resolve:(RCTPromiseResolveBlock)resolve
			  reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *mediaType = RNMediaPickerStringFromObject(copiedOptions[@"mediaType"]);
	BOOL isVideo = [mediaType isEqualToString:@"video"];
	NSString *cameraDevice = RNMediaPickerStringFromObject(copiedOptions[@"cameraDevice"]);
	BOOL useFront = [cameraDevice isEqualToString:@"front"];
	NSInteger durationLimit = MAX((NSInteger)0, RNMediaPickerIntegerFromObject(copiedOptions[@"durationLimit"], 0));
	NSString *videoQuality = RNMediaPickerStringFromObject(copiedOptions[@"videoQuality"]);
	BOOL saveToAlbum = RNMediaPickerBoolFromObject(copiedOptions[@"saveToAlbum"], NO);
	NSString *album = RNMediaPickerStringFromObject(copiedOptions[@"album"]);

	RNMediaPickerImageConfig imageConfig = RNMediaPickerParseImageConfig(copiedOptions);
	RNMediaPickerVideoConfig videoConfig = RNMediaPickerParseVideoConfig(copiedOptions);

	NSString *sessionId = RNMediaPickerCreateSessionId();
	__weak RNMediaPickerModule *weakSelf = self;
	__block __weak RNMediaPickerSession *weakSession = nil;

	RNMediaPickerSession *session = [[RNMediaPickerSession alloc]
		initWithSessionId:sessionId
			  imageConfig:imageConfig
			  videoConfig:videoConfig
			  saveToAlbum:saveToAlbum
					album:album
			  workerQueue:_workerQueue
				onResolve:^(NSDictionary *result) {
					[weakSelf _clearActiveSession:weakSession];
					resolve(result);
				}
				 onReject:^(NSString *code, NSString *message, NSError * _Nullable error) {
					[weakSelf _clearActiveSession:weakSession];
					reject(code, message, error);
				}];
	weakSession = session;

	if (![self _tryRegisterSession:session reject:reject]) {
		return;
	}

	void (^presentCameraOnMain)(void) = ^{
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong RNMediaPickerModule *strongSelf = weakSelf;
			if (strongSelf == nil || [strongSelf _isInvalidated] || [session isSettled]) {
				[session rejectWithCode:@"ECANCELLED" message:@"MediaPicker module invalidated." error:nil];
				return;
			}

			if (![UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera]) {
				[session rejectWithCode:@"ECAMERA_UNAVAILABLE"
								message:@"Camera is not available on this device."
								  error:nil];
				return;
			}

			UIViewController *presenter = RNMediaPickerTopViewController();
			if (presenter == nil) {
				[session rejectWithCode:@"ENOACTIVITY"
								message:@"No active view controller available to present camera."
								  error:nil];
				return;
			}

			UIImagePickerController *picker = [[UIImagePickerController alloc] init];
			picker.sourceType = UIImagePickerControllerSourceTypeCamera;
			picker.delegate = session;
			picker.modalPresentationStyle = UIModalPresentationFullScreen;

			if (isVideo) {
				picker.mediaTypes = @[UTTypeMovie.identifier];
				picker.cameraCaptureMode = UIImagePickerControllerCameraCaptureModeVideo;
				if (durationLimit > 0) {
					picker.videoMaximumDuration = (NSTimeInterval)durationLimit;
				}
				if ([videoQuality isEqualToString:@"low"]) {
					picker.videoQuality = UIImagePickerControllerQualityTypeLow;
				} else if ([videoQuality isEqualToString:@"medium"]) {
					picker.videoQuality = UIImagePickerControllerQualityTypeMedium;
				} else {
					picker.videoQuality = UIImagePickerControllerQualityTypeHigh;
				}
			} else {
				picker.mediaTypes = @[UTTypeImage.identifier];
				picker.cameraCaptureMode = UIImagePickerControllerCameraCaptureModePhoto;
			}

			if (useFront && [UIImagePickerController isCameraDeviceAvailable:UIImagePickerControllerCameraDeviceFront]) {
				picker.cameraDevice = UIImagePickerControllerCameraDeviceFront;
			} else if ([UIImagePickerController isCameraDeviceAvailable:UIImagePickerControllerCameraDeviceRear]) {
				picker.cameraDevice = UIImagePickerControllerCameraDeviceRear;
			}

			picker.presentationController.delegate = session;
			session.presentedController = picker;
			[presenter presentViewController:picker animated:YES completion:nil];
		});
	};

	void (^checkLibraryAndPresent)(void) = ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated] || [session isSettled]) {
			[session rejectWithCode:@"ECANCELLED" message:@"MediaPicker module invalidated." error:nil];
			return;
		}
		if (!saveToAlbum) {
			presentCameraOnMain();
			return;
		}
		RNMediaPickerEnsureLibraryPermission(album, ^(NSError * _Nullable permErr) {
			if (permErr != nil) {
				[session rejectWithCode:RNMediaPickerErrorCodeFromError(permErr)
								message:permErr.localizedDescription ?: @"Photos library permission was denied."
								  error:permErr];
				return;
			}
			presentCameraOnMain();
		});
	};

	void (^checkMicAndContinue)(void) = ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated] || [session isSettled]) {
			[session rejectWithCode:@"ECANCELLED" message:@"MediaPicker module invalidated." error:nil];
			return;
		}
		if (!isVideo) {
			checkLibraryAndPresent();
			return;
		}
		AVAuthorizationStatus micStatus = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
		if (micStatus == AVAuthorizationStatusNotDetermined) {
			[AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(__unused BOOL granted) {
				checkLibraryAndPresent();
			}];
		} else {
			checkLibraryAndPresent();
		}
	};

	dispatch_async(dispatch_get_main_queue(), ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated] || [session isSettled]) {
			[session rejectWithCode:@"ECANCELLED" message:@"MediaPicker module invalidated." error:nil];
			return;
		}
		if (![UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera]) {
			[session rejectWithCode:@"ECAMERA_UNAVAILABLE"
							message:@"Camera is not available on this device."
							  error:nil];
			return;
		}
		if (!RNMediaPickerHasInfoPlistKey(@"NSCameraUsageDescription")) {
			[session rejectWithCode:@"ECONFIGURATION"
							message:@"Missing NSCameraUsageDescription in Info.plist."
							  error:nil];
			return;
		}
		if (isVideo && !RNMediaPickerHasInfoPlistKey(@"NSMicrophoneUsageDescription")) {
			[session rejectWithCode:@"ECONFIGURATION"
							message:@"Missing NSMicrophoneUsageDescription in Info.plist (required for video capture)."
							  error:nil];
			return;
		}
		if (saveToAlbum) {
			NSError *configErr = nil;
			if (!RNMediaPickerValidateLibraryConfiguration(album, &configErr)) {
				[session rejectWithCode:RNMediaPickerErrorCodeFromError(configErr)
								message:configErr.localizedDescription ?: @"Missing Photos library usage description in Info.plist."
								  error:configErr];
				return;
			}
		}

		AVAuthorizationStatus camStatus = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
		if (camStatus == AVAuthorizationStatusAuthorized) {
			checkMicAndContinue();
		} else if (camStatus == AVAuthorizationStatusNotDetermined) {
			[AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL granted) {
				if (granted) {
					checkMicAndContinue();
				} else {
					[session rejectWithCode:@"EPERMISSION" message:@"Camera permission was denied." error:nil];
				}
			}];
		} else {
			[session rejectWithCode:@"EPERMISSION" message:@"Camera permission was denied or restricted." error:nil];
		}
	});
}

#pragma mark - saveToLibrary

- (void)saveToLibrary:(NSDictionary *)options
			  resolve:(RCTPromiseResolveBlock)resolve
			   reject:(RCTPromiseRejectBlock)reject {
	if ([self _isInvalidated]) {
		reject(@"ECANCELLED", @"MediaPicker module has been invalidated.", nil);
		return;
	}

	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *rawPath = RNMediaPickerStringFromObject(copiedOptions[@"path"]);
	NSString *mediaType = RNMediaPickerStringFromObject(copiedOptions[@"mediaType"]);
	if (mediaType.length == 0) {
		mediaType = @"auto";
	}
	NSString *album = RNMediaPickerStringFromObject(copiedOptions[@"album"]);
	NSString *fileName = RNMediaPickerStringFromObject(copiedOptions[@"fileName"]);

	__weak RNMediaPickerModule *weakSelf = self;
	dispatch_async(_workerQueue, ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			reject(@"ECANCELLED", @"MediaPicker module invalidated.", nil);
			return;
		}
		NSError *resolveErr = nil;
		NSURL *fileURL = RNMediaPickerResolveExistingFileURL(rawPath, &resolveErr);
		if (fileURL == nil) {
			reject(RNMediaPickerErrorCodeFromError(resolveErr),
				   resolveErr.localizedDescription ?: @"Invalid file path.",
				   resolveErr);
			return;
		}

		RNMediaPickerSaveFileToLibrary(fileURL, mediaType, album, fileName, ^(NSDictionary * _Nullable res, NSError * _Nullable err) {
			if (err != nil) {
				reject(RNMediaPickerErrorCodeFromError(err),
					   err.localizedDescription ?: @"Failed to save media to library.",
					   err);
			} else {
				resolve(res ?: @{});
			}
		});
	});
}

#pragma mark - isCameraAvailable & clearCache

- (void)isCameraAvailable:(RCTPromiseResolveBlock)resolve
				   reject:(__unused RCTPromiseRejectBlock)reject {
	dispatch_async(dispatch_get_main_queue(), ^{
		BOOL available = [UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera];
		resolve(@(available));
	});
}

- (void)clearCache:(RCTPromiseResolveBlock)resolve
			reject:(RCTPromiseRejectBlock)reject {
	if ([self _isInvalidated]) {
		reject(@"ECANCELLED", @"MediaPicker module has been invalidated.", nil);
		return;
	}
	__weak RNMediaPickerModule *weakSelf = self;
	dispatch_async(_workerQueue, ^{
		__strong RNMediaPickerModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			reject(@"ECANCELLED", @"MediaPicker module invalidated.", nil);
			return;
		}
		NSString *activeSessionId = [strongSelf _activeSessionId];
		NSError *err = nil;
		if (!RNMediaPickerClearCacheExcluding(activeSessionId, &err)) {
			reject(@"EFAILED", err.localizedDescription ?: @"Failed to clear media picker cache.", err);
			return;
		}
		resolve(nil);
	});
}

@end
