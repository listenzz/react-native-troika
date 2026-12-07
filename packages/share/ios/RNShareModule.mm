#import "RNShareModule.h"
#import "RNShareFileHelper.h"
#import "RNShareItemSource.h"
#import "RNSharePreviewController.h"

#import <QuickLook/QuickLook.h>
#import <React/RCTUtils.h>
#import <UIKit/UIKit.h>
#import <math.h>
#import <os/lock.h>

static NSString *RNShareStringFromObject(id _Nullable value) {
	if ([value isKindOfClass:[NSString class]]) {
		return (NSString *)value;
	}
	return @"";
}

static UIWindowScene * _Nullable RNShareActiveWindowScene(void) {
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

static UIWindow * _Nullable RNSharePrimaryWindow(void) {
	UIWindowScene *scene = RNShareActiveWindowScene();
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

static UIViewController * _Nullable RNShareTopViewController(void) {
	UIWindow *window = RNSharePrimaryWindow();
	UIViewController *vc = window.rootViewController;
	while (vc.presentedViewController != nil) {
		if (vc.presentedViewController.isBeingDismissed) {
			return nil;
		}
		vc = vc.presentedViewController;
	}
	if (vc == nil || vc.isBeingDismissed || vc.view.window == nil) {
		return nil;
	}
	return vc;
}

static CGRect RNSharePopoverRectInView(UIView *view, NSDictionary * _Nullable anchorDict, BOOL *outHasAnchor) {
	CGRect bounds = view.bounds;
	if ([anchorDict isKindOfClass:[NSDictionary class]]) {
		NSNumber *xNum = anchorDict[@"x"];
		NSNumber *yNum = anchorDict[@"y"];
		if ([xNum isKindOfClass:[NSNumber class]] && [yNum isKindOfClass:[NSNumber class]]) {
			double xVal = xNum.doubleValue;
			double yVal = yNum.doubleValue;
			if (isfinite(xVal) && isfinite(yVal)) {
				NSNumber *wNum = anchorDict[@"width"];
				NSNumber *hNum = anchorDict[@"height"];
				double wVal = [wNum isKindOfClass:[NSNumber class]] ? wNum.doubleValue : 0.0;
				double hVal = [hNum isKindOfClass:[NSNumber class]] ? hNum.doubleValue : 0.0;
				CGFloat w = isfinite(wVal) ? MAX(1.0, (CGFloat)wVal) : 1.0;
				CGFloat h = isfinite(hVal) ? MAX(1.0, (CGFloat)hVal) : 1.0;

				CGRect rectInWindow = CGRectMake((CGFloat)xVal, (CGFloat)yVal, w, h);
				CGRect converted = view.window != nil
					? [view convertRect:rectInWindow fromView:view.window]
					: rectInWindow;

				if (!CGRectIsEmpty(bounds)) {
					CGFloat clampedX = MAX(CGRectGetMinX(bounds), MIN(converted.origin.x, CGRectGetMaxX(bounds) - 1.0));
					CGFloat clampedY = MAX(CGRectGetMinY(bounds), MIN(converted.origin.y, CGRectGetMaxY(bounds) - 1.0));
					CGFloat maxW = MAX(1.0, CGRectGetMaxX(bounds) - clampedX);
					CGFloat maxH = MAX(1.0, CGRectGetMaxY(bounds) - clampedY);
					converted = CGRectMake(clampedX, clampedY, MIN(converted.size.width, maxW), MIN(converted.size.height, maxH));
				}

				if (outHasAnchor != NULL) {
					*outHasAnchor = YES;
				}
				return converted;
			}
		}
	}

	if (outHasAnchor != NULL) {
		*outHasAnchor = NO;
	}
	return CGRectMake(CGRectGetMidX(bounds), CGRectGetMidY(bounds), 1.0, 1.0);
}

#pragma mark - UIDocumentInteractionController session

@interface RNShareDocumentInteractionSession : NSObject <UIDocumentInteractionControllerDelegate>

@property (nonatomic, strong, readonly) UIDocumentInteractionController *controller;

- (instancetype)initWithURL:(NSURL *)fileURL
						uti:(nullable NSString *)uti
					   name:(nullable NSString *)name
				  presenter:(UIViewController *)presenter
				   onFinish:(void (^)(NSString *action, NSString * _Nullable appId))onFinish;

- (BOOL)presentFromRect:(CGRect)rect inView:(UIView *)view;
- (void)dismiss;

@end

@implementation RNShareDocumentInteractionSession {
	__weak UIViewController *_presenter;
	void (^ _Nullable _onFinish)(NSString *action, NSString * _Nullable appId);
	NSString * _Nullable _sentApplication;
	BOOL _didBeginSending;
	BOOL _finished;
}

- (instancetype)initWithURL:(NSURL *)fileURL
						uti:(nullable NSString *)uti
					   name:(nullable NSString *)name
				  presenter:(UIViewController *)presenter
				   onFinish:(void (^)(NSString *action, NSString * _Nullable appId))onFinish {
	if (self = [super init]) {
		_presenter = presenter;
		_onFinish = [onFinish copy];
		_controller = [UIDocumentInteractionController interactionControllerWithURL:fileURL];
		if (uti.length > 0) {
			_controller.UTI = uti;
		}
		if (name.length > 0) {
			_controller.name = name;
		}
		_controller.delegate = self;
	}
	return self;
}

- (BOOL)presentFromRect:(CGRect)rect inView:(UIView *)view {
	return [_controller presentOpenInMenuFromRect:rect inView:view animated:YES];
}

- (void)dismiss {
	_finished = YES;
	_onFinish = nil;
	_controller.delegate = nil;
	[_controller dismissMenuAnimated:NO];
}

- (void)_finishOnce {
	if (_finished) {
		return;
	}
	_finished = YES;
	_controller.delegate = nil;
	void (^callback)(NSString *, NSString * _Nullable) = _onFinish;
	_onFinish = nil;
	if (callback != nil) {
		NSString *action = _didBeginSending ? @"opened" : @"dismissed";
		callback(action, _sentApplication);
	}
}

- (UIViewController *)documentInteractionControllerViewControllerForPreview:(UIDocumentInteractionController *)controller {
	return _presenter ?: RNShareTopViewController();
}

- (void)documentInteractionController:(UIDocumentInteractionController *)controller
		willBeginSendingToApplication:(nullable NSString *)application {
	_didBeginSending = YES;
	if (application.length > 0) {
		_sentApplication = [application copy];
	}
}

- (void)documentInteractionControllerDidDismissOpenInMenu:(UIDocumentInteractionController *)controller {
	[self _finishOnce];
}

@end

#pragma mark - RNShareModule

@implementation RNShareModule {
	dispatch_queue_t _ioQueue;
	os_unfair_lock _stateLock;
	NSString * _Nullable _activeSessionId;
	BOOL _invalidated;
	void (^ _Nullable _cancelActiveSession)(RNShareModule *module);

	// Retained on main queue for the duration of an active presentation.
	NSArray<RNShareItemSource *> * _Nullable _activeItemSources;
	__weak UIActivityViewController *_activeActivityVC;
	RNSharePreviewCoordinator * _Nullable _activePreviewCoordinator;
	RNShareDocumentInteractionSession * _Nullable _activeDocSession;
}

RCT_EXPORT_MODULE(RNShare)

+ (BOOL)requiresMainQueueSetup {
	return NO;
}

- (instancetype)init {
	if (self = [super init]) {
		_ioQueue = dispatch_queue_create("com.sdcx.share.io", DISPATCH_QUEUE_SERIAL);
		_stateLock = OS_UNFAIR_LOCK_INIT;
	}
	return self;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
	(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeShareSpecJSI>(params);
}

- (BOOL)_tryBeginSessionWithId:(NSString *)sessionId
						reject:(RCTPromiseRejectBlock)reject
				 cancelHandler:(void (^)(RNShareModule *module))cancelHandler {
	os_unfair_lock_lock(&_stateLock);
	if (_invalidated) {
		os_unfair_lock_unlock(&_stateLock);
		reject(@"ECANCELLED", @"Share module invalidated.", nil);
		return NO;
	}
	if (_activeSessionId != nil) {
		os_unfair_lock_unlock(&_stateLock);
		reject(@"EBUSY", @"Another share or preview presentation is already active.", nil);
		return NO;
	}
	_activeSessionId = [sessionId copy];
	_cancelActiveSession = [cancelHandler copy];
	os_unfair_lock_unlock(&_stateLock);
	return YES;
}

- (void)_endSessionWithId:(NSString *)sessionId {
	BOOL matched = NO;
	os_unfair_lock_lock(&_stateLock);
	if (_activeSessionId != nil && [_activeSessionId isEqualToString:sessionId]) {
		_activeSessionId = nil;
		_cancelActiveSession = nil;
		matched = YES;
	}
	os_unfair_lock_unlock(&_stateLock);

	if (!matched) {
		return;
	}

	dispatch_block_t clearUI = ^{
		// Only clear UI refs if no newer session has started since releasing the lock.
		if ([self _activeSessionId] != nil) {
			return;
		}
		self->_activeItemSources = nil;
		self->_activeActivityVC = nil;
		self->_activePreviewCoordinator = nil;
		self->_activeDocSession = nil;
	};
	if ([NSThread isMainThread]) {
		clearUI();
	} else {
		dispatch_async(dispatch_get_main_queue(), clearUI);
	}
}

- (NSString * _Nullable)_activeSessionId {
	os_unfair_lock_lock(&_stateLock);
	NSString *sessionId = _activeSessionId;
	os_unfair_lock_unlock(&_stateLock);
	return sessionId;
}

- (BOOL)_isInvalidated {
	os_unfair_lock_lock(&_stateLock);
	BOOL value = _invalidated;
	os_unfair_lock_unlock(&_stateLock);
	return value;
}

#pragma mark - share

- (void)share:(NSDictionary *)options
	  resolve:(RCTPromiseResolveBlock)resolve
	   reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *sessionId = RNShareCreateSessionId();

	__block BOOL settled = NO;
	__weak RNShareModule *weakSelf = self;

	void (^settleResolve)(NSDictionary *) = ^(NSDictionary *result) {
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		resolve(result);
	};

	void (^settleReject)(NSString *, NSString *, NSError * _Nullable) = ^(NSString *code, NSString *msg, NSError * _Nullable err) {
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		reject(code, msg, err);
	};

	if (![self _tryBeginSessionWithId:sessionId reject:reject cancelHandler:^(RNShareModule *module) {
		dispatch_block_t cleanup = ^{
			UIActivityViewController *vc = module->_activeActivityVC;
			if (vc != nil) {
				vc.completionWithItemsHandler = nil;
				if (vc.presentingViewController != nil && !vc.isBeingDismissed) {
					[vc dismissViewControllerAnimated:NO completion:nil];
				}
			}
			settleReject(@"ECANCELLED", @"Share session cancelled due to module invalidation.", nil);
		};
		if ([NSThread isMainThread]) {
			cleanup();
		} else {
			dispatch_async(dispatch_get_main_queue(), cleanup);
		}
	}]) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		__strong RNShareModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
			});
			return;
		}

		NSString *message = RNShareStringFromObject(copiedOptions[@"message"]);
		NSString *urlString = [RNShareStringFromObject(copiedOptions[@"url"])
			stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
		NSString *title = RNShareStringFromObject(copiedOptions[@"title"]);
		NSString *subject = RNShareStringFromObject(copiedOptions[@"subject"]);
		NSArray *rawFiles = [copiedOptions[@"files"] isKindOfClass:[NSArray class]] ? copiedOptions[@"files"] : @[];
		NSArray *excludedRaw = [copiedOptions[@"excludedActivityTypes"] isKindOfClass:[NSArray class]]
			? copiedOptions[@"excludedActivityTypes"]
			: @[];
		NSDictionary *anchorDict = [copiedOptions[@"anchor"] isKindOfClass:[NSDictionary class]]
			? copiedOptions[@"anchor"]
			: nil;

		NSURL *webURL = nil;
		if (urlString.length > 0) {
			webURL = [NSURL URLWithString:urlString];
			if (webURL == nil || webURL.scheme.length == 0) {
				NSString *encoded = [urlString stringByAddingPercentEncodingWithAllowedCharacters:
									 [NSCharacterSet URLFragmentAllowedCharacterSet]];
				if (encoded != nil) {
					webURL = [NSURL URLWithString:encoded];
				}
			}
			if (webURL == nil || webURL.scheme.length == 0) {
				dispatch_async(dispatch_get_main_queue(), ^{
					settleReject(@"EINVAL", [NSString stringWithFormat:@"Invalid URL: %@", urlString], nil);
				});
				return;
			}
			NSString *lowerScheme = webURL.scheme.lowercaseString;
			if (webURL.isFileURL || [lowerScheme isEqualToString:@"file"] || [lowerScheme isEqualToString:@"content"]) {
				dispatch_async(dispatch_get_main_queue(), ^{
					settleReject(@"EINVAL", @"Use 'file' or 'files' instead of 'url' for local files.", nil);
				});
				return;
			}
		}

		NSMutableArray<NSURL *> *resolvedFileURLs = [NSMutableArray arrayWithCapacity:rawFiles.count];
		NSMutableSet<NSString *> *usedNames = [NSMutableSet set];
		BOOL didSweepStaging = NO;

		for (id entry in rawFiles) {
			if (![entry isKindOfClass:[NSDictionary class]]) {
				dispatch_async(dispatch_get_main_queue(), ^{
					settleReject(@"EINVAL", @"Each file entry must be an object.", nil);
				});
				return;
			}
			NSDictionary *fileDict = (NSDictionary *)entry;
			NSString *rawPath = RNShareStringFromObject(fileDict[@"path"]);
			NSString *customFilename = RNShareStringFromObject(fileDict[@"filename"]);

			NSError *resolveErr = nil;
			NSURL *fileURL = RNShareResolveFileURL(rawPath, &resolveErr);
			if (fileURL == nil) {
				dispatch_async(dispatch_get_main_queue(), ^{
					settleReject(RNShareErrorCodeFromError(resolveErr), resolveErr.localizedDescription, resolveErr);
				});
				return;
			}

			if (customFilename.length > 0) {
				if (!didSweepStaging) {
					RNShareSweepStaleStagingDirsExcluding(sessionId);
					didSweepStaging = YES;
				}
				NSError *stageErr = nil;
				NSURL *stagedURL = RNShareStageFileURL(fileURL, customFilename, sessionId, usedNames, &stageErr);
				if (stagedURL == nil) {
					dispatch_async(dispatch_get_main_queue(), ^{
						settleReject(RNShareErrorCodeFromError(stageErr), stageErr.localizedDescription, stageErr);
					});
					return;
				}
				fileURL = stagedURL;
			}
			[resolvedFileURLs addObject:fileURL];
		}

		NSString *trimmedMessage = [message stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
		if (trimmedMessage.length == 0 && webURL == nil && resolvedFileURLs.count == 0) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(@"EINVAL", @"Nothing to share.", nil);
			});
			return;
		}

		dispatch_async(dispatch_get_main_queue(), ^{
			__strong RNShareModule *mainSelf = weakSelf;
			if (mainSelf == nil || [mainSelf _isInvalidated]) {
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
				return;
			}

			UIViewController *presenter = RNShareTopViewController();
			if (presenter == nil) {
				settleReject(@"ENOACTIVITY", @"No active view controller available to present share sheet.", nil);
				return;
			}

			NSMutableArray<RNShareItemSource *> *sources = [NSMutableArray array];
			BOOL hasTitle = title.length > 0;
			BOOL metadataAssigned = NO;

			for (NSURL *fileURL in resolvedFileURLs) {
				BOOL attachMeta = hasTitle && !metadataAssigned;
				if (attachMeta) {
					metadataAssigned = YES;
				}
				RNShareItemSource *source = [[RNShareItemSource alloc] initWithItem:fileURL
																			  title:attachMeta ? title : nil
																			subject:subject
																includeLinkMetadata:attachMeta];
				[sources addObject:source];
			}

			if (webURL != nil) {
				BOOL attachMeta = hasTitle && !metadataAssigned;
				if (attachMeta) {
					metadataAssigned = YES;
				}
				RNShareItemSource *source = [[RNShareItemSource alloc] initWithItem:webURL
																			  title:attachMeta ? title : nil
																			subject:subject
																includeLinkMetadata:attachMeta];
				[sources addObject:source];
			}

			if (trimmedMessage.length > 0) {
				BOOL attachMeta = hasTitle && !metadataAssigned;
				if (attachMeta) {
					metadataAssigned = YES;
				}
				RNShareItemSource *source = [[RNShareItemSource alloc] initWithItem:message
																			  title:attachMeta ? title : nil
																			subject:subject
																includeLinkMetadata:attachMeta];
				[sources addObject:source];
			}

			UIActivityViewController *activityVC = [[UIActivityViewController alloc] initWithActivityItems:sources
																				   applicationActivities:nil];

			if (excludedRaw.count > 0) {
				NSMutableArray<UIActivityType> *excluded = [NSMutableArray arrayWithCapacity:excludedRaw.count];
				for (id item in excludedRaw) {
					if ([item isKindOfClass:[NSString class]] && ((NSString *)item).length > 0) {
						[excluded addObject:(UIActivityType)item];
					}
				}
				if (excluded.count > 0) {
					activityVC.excludedActivityTypes = excluded;
				}
			}

			UIPopoverPresentationController *popover = activityVC.popoverPresentationController;
			if (popover != nil) {
				BOOL hasAnchor = NO;
				CGRect rect = RNSharePopoverRectInView(presenter.view, anchorDict, &hasAnchor);
				popover.sourceView = presenter.view;
				popover.sourceRect = rect;
				popover.permittedArrowDirections = hasAnchor ? UIPopoverArrowDirectionAny : (UIPopoverArrowDirection)0;
			}

			activityVC.completionWithItemsHandler = ^(
				UIActivityType _Nullable activityType,
				BOOL completed,
				NSArray * _Nullable returnedItems,
				NSError * _Nullable activityError
			) {
				if (activityError != nil) {
					settleReject(@"EFAILED", activityError.localizedDescription ?: @"Share failed.", activityError);
					return;
				}
				NSMutableDictionary *result = [NSMutableDictionary dictionary];
				result[@"action"] = completed ? @"shared" : @"dismissed";
				if (activityType.length > 0) {
					result[@"activityType"] = activityType;
				}
				settleResolve(result);
			};

			mainSelf->_activeItemSources = sources;
			mainSelf->_activeActivityVC = activityVC;
			[presenter presentViewController:activityVC animated:YES completion:nil];
			if (activityVC.presentingViewController == nil && presenter.presentedViewController != activityVC) {
				activityVC.completionWithItemsHandler = nil;
				settleReject(@"ENOACTIVITY", @"Failed to present share sheet from active view controller.", nil);
			}
		});
	});
}

#pragma mark - previewFile

- (void)previewFile:(NSDictionary *)options
			resolve:(RCTPromiseResolveBlock)resolve
			 reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *sessionId = RNShareCreateSessionId();

	__block BOOL settled = NO;
	__weak RNShareModule *weakSelf = self;

	void (^settleResolve)(void) = ^{
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		resolve(nil);
	};

	void (^settleReject)(NSString *, NSString *, NSError * _Nullable) = ^(NSString *code, NSString *msg, NSError * _Nullable err) {
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		reject(code, msg, err);
	};

	if (![self _tryBeginSessionWithId:sessionId reject:reject cancelHandler:^(RNShareModule *module) {
		dispatch_block_t cleanup = ^{
			if (module->_activePreviewCoordinator != nil) {
				[module->_activePreviewCoordinator dismissForInvalidation];
			}
			settleReject(@"ECANCELLED", @"Preview session cancelled due to module invalidation.", nil);
		};
		if ([NSThread isMainThread]) {
			cleanup();
		} else {
			dispatch_async(dispatch_get_main_queue(), cleanup);
		}
	}]) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		__strong RNShareModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
			});
			return;
		}

		NSString *rawPath = RNShareStringFromObject(copiedOptions[@"path"]);
		NSString *title = RNShareStringFromObject(copiedOptions[@"title"]);
		NSString *mimeType = RNShareStringFromObject(copiedOptions[@"mimeType"]);
		NSString *customFilename = RNShareStringFromObject(copiedOptions[@"filename"]);

		NSError *resolveErr = nil;
		NSURL *sourceURL = RNShareResolveFileURL(rawPath, &resolveErr);
		if (sourceURL == nil) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(RNShareErrorCodeFromError(resolveErr), resolveErr.localizedDescription, resolveErr);
			});
			return;
		}

		NSError *stageErr = nil;
		NSURL *previewURL = RNSharePreparePreviewFileURL(sourceURL, mimeType, customFilename, sessionId, &stageErr);
		if (previewURL == nil) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(RNShareErrorCodeFromError(stageErr), stageErr.localizedDescription, stageErr);
			});
			return;
		}

		if (![QLPreviewController canPreviewItem:previewURL]) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(
					@"EUNSUPPORTED",
					[NSString stringWithFormat:@"QuickLook cannot preview file: %@", sourceURL.lastPathComponent],
					nil
				);
			});
			return;
		}

		NSString *displayTitle = title.length > 0
			? title
			: (customFilename.length > 0 ? RNShareSanitizeFilename(customFilename, sourceURL.lastPathComponent) : sourceURL.lastPathComponent);

		dispatch_async(dispatch_get_main_queue(), ^{
			__strong RNShareModule *mainSelf = weakSelf;
			if (mainSelf == nil || [mainSelf _isInvalidated]) {
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
				return;
			}

			UIViewController *presenter = RNShareTopViewController();
			if (presenter == nil) {
				settleReject(@"ENOACTIVITY", @"No active view controller available to present preview.", nil);
				return;
			}

			RNSharePreviewItem *item = [[RNSharePreviewItem alloc] initWithURL:previewURL title:displayTitle];
			RNSharePreviewCoordinator *coordinator = [[RNSharePreviewCoordinator alloc]
				initWithItem:item
				   onDismiss:^{
					   settleResolve();
				   }];

			mainSelf->_activePreviewCoordinator = coordinator;
			if (![coordinator presentFromViewController:presenter]) {
				settleReject(@"ENOACTIVITY", @"Failed to present preview from active view controller.", nil);
			}
		});
	});
}

#pragma mark - openWith

- (void)openWith:(NSDictionary *)options
		 resolve:(RCTPromiseResolveBlock)resolve
		  reject:(RCTPromiseRejectBlock)reject {
	NSDictionary *copiedOptions = [options copy] ?: @{};
	NSString *sessionId = RNShareCreateSessionId();

	__block BOOL settled = NO;
	__weak RNShareModule *weakSelf = self;

	void (^settleResolve)(NSDictionary *) = ^(NSDictionary *result) {
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		resolve(result);
	};

	void (^settleReject)(NSString *, NSString *, NSError * _Nullable) = ^(NSString *code, NSString *msg, NSError * _Nullable err) {
		if (settled) {
			return;
		}
		settled = YES;
		[weakSelf _endSessionWithId:sessionId];
		reject(code, msg, err);
	};

	if (![self _tryBeginSessionWithId:sessionId reject:reject cancelHandler:^(RNShareModule *module) {
		dispatch_block_t cleanup = ^{
			if (module->_activeDocSession != nil) {
				[module->_activeDocSession dismiss];
			}
			settleReject(@"ECANCELLED", @"Open-with session cancelled due to module invalidation.", nil);
		};
		if ([NSThread isMainThread]) {
			cleanup();
		} else {
			dispatch_async(dispatch_get_main_queue(), cleanup);
		}
	}]) {
		return;
	}

	dispatch_async(_ioQueue, ^{
		__strong RNShareModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
			});
			return;
		}

		NSString *rawPath = RNShareStringFromObject(copiedOptions[@"path"]);
		NSString *title = RNShareStringFromObject(copiedOptions[@"title"]);
		NSString *mimeType = RNShareStringFromObject(copiedOptions[@"mimeType"]);
		NSString *customFilename = RNShareStringFromObject(copiedOptions[@"filename"]);
		NSDictionary *anchorDict = [copiedOptions[@"anchor"] isKindOfClass:[NSDictionary class]]
			? copiedOptions[@"anchor"]
			: nil;

		NSError *resolveErr = nil;
		NSURL *sourceURL = RNShareResolveFileURL(rawPath, &resolveErr);
		if (sourceURL == nil) {
			dispatch_async(dispatch_get_main_queue(), ^{
				settleReject(RNShareErrorCodeFromError(resolveErr), resolveErr.localizedDescription, resolveErr);
			});
			return;
		}

		NSURL *targetURL = sourceURL;
		if (customFilename.length > 0) {
			RNShareSweepStaleStagingDirsExcluding(sessionId);
			NSError *stageErr = nil;
			targetURL = RNShareStageFileURL(sourceURL, customFilename, sessionId, nil, &stageErr);
			if (targetURL == nil) {
				dispatch_async(dispatch_get_main_queue(), ^{
					settleReject(RNShareErrorCodeFromError(stageErr), stageErr.localizedDescription, stageErr);
				});
				return;
			}
		}

		NSString *uti = RNShareUTIFromMimeTypeOrURL(mimeType, targetURL);
		NSString *displayName = title.length > 0 ? title : targetURL.lastPathComponent;

		dispatch_async(dispatch_get_main_queue(), ^{
			__strong RNShareModule *mainSelf = weakSelf;
			if (mainSelf == nil || [mainSelf _isInvalidated]) {
				settleReject(@"ECANCELLED", @"Share module invalidated.", nil);
				return;
			}

			UIViewController *presenter = RNShareTopViewController();
			if (presenter == nil) {
				settleReject(@"ENOACTIVITY", @"No active view controller available to present open-with menu.", nil);
				return;
			}

			RNShareDocumentInteractionSession *session = [[RNShareDocumentInteractionSession alloc]
				initWithURL:targetURL
						uti:uti
					   name:displayName
				  presenter:presenter
				   onFinish:^(NSString *action, NSString * _Nullable appId) {
					   NSMutableDictionary *result = [NSMutableDictionary dictionary];
					   result[@"action"] = action;
					   if (appId.length > 0) {
						   result[@"activityType"] = appId;
					   }
					   settleResolve(result);
				   }];

			mainSelf->_activeDocSession = session;
			BOOL hasAnchor = NO;
			CGRect rect = RNSharePopoverRectInView(presenter.view, anchorDict, &hasAnchor);
			BOOL presented = [session presentFromRect:rect inView:presenter.view];
			if (!presented) {
				[session dismiss];
				settleReject(
					@"ENOAPP",
					[NSString stringWithFormat:@"No application available to open file: %@", targetURL.lastPathComponent],
					nil
				);
			}
		});
	});
}

#pragma mark - canPreviewFile & clearCache

- (void)canPreviewFile:(NSString *)path
			  mimeType:(NSString *)mimeType
			   resolve:(RCTPromiseResolveBlock)resolve
				reject:(RCTPromiseRejectBlock)reject {
	if ([self _isInvalidated]) {
		resolve(@NO);
		return;
	}
	NSString *copiedPath = [path copy];
	NSString *copiedMime = [mimeType copy];
	__weak RNShareModule *weakSelf = self;
	dispatch_async(_ioQueue, ^{
		__strong RNShareModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			resolve(@NO);
			return;
		}
		NSError *error = nil;
		NSURL *fileURL = RNShareResolveFileURL(copiedPath, &error);
		if (fileURL == nil) {
			resolve(@NO);
			return;
		}
		BOOL canPreview = RNShareCanPreviewFileURL(fileURL, copiedMime);
		resolve(@(canPreview));
	});
}

- (void)clearCache:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
	if ([self _isInvalidated]) {
		reject(@"ECANCELLED", @"Share module invalidated.", nil);
		return;
	}
	__weak RNShareModule *weakSelf = self;
	dispatch_async(_ioQueue, ^{
		__strong RNShareModule *strongSelf = weakSelf;
		if (strongSelf == nil || [strongSelf _isInvalidated]) {
			reject(@"ECANCELLED", @"Share module invalidated.", nil);
			return;
		}
		NSString *activeSessionId = [strongSelf _activeSessionId];
		NSError *error = nil;
		if (!RNShareClearStagingCacheExcluding(activeSessionId, &error)) {
			reject(RNShareErrorCodeFromError(error), error.localizedDescription ?: @"Failed to clear staging cache.", error);
			return;
		}
		resolve(nil);
	});
}

#pragma mark - RCTInvalidating

- (void)invalidate {
	void (^cancelBlock)(RNShareModule *) = nil;
	os_unfair_lock_lock(&_stateLock);
	_invalidated = YES;
	cancelBlock = _cancelActiveSession;
	_cancelActiveSession = nil;
	os_unfair_lock_unlock(&_stateLock);

	if (cancelBlock != nil) {
		cancelBlock(self);
	}
}

@end
