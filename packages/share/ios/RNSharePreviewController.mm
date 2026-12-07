#import "RNSharePreviewController.h"

@implementation RNSharePreviewItem

- (instancetype)initWithURL:(NSURL *)url title:(nullable NSString *)title {
	if (self = [super init]) {
		_previewItemURL = url;
		_previewItemTitle = title.length > 0 ? [title copy] : nil;
	}
	return self;
}

@end

@interface RNShareQLPreviewController : QLPreviewController

@property (nonatomic, copy, nullable) void (^onFallbackDismiss)(void);

@end

@implementation RNShareQLPreviewController

- (void)viewDidDisappear:(BOOL)animated {
	[super viewDidDisappear:animated];
	if (self.isBeingDismissed || self.navigationController.isBeingDismissed) {
		if (self.onFallbackDismiss != nil) {
			void (^callback)(void) = self.onFallbackDismiss;
			self.onFallbackDismiss = nil;
			dispatch_async(dispatch_get_main_queue(), callback);
		}
	}
}

@end

@implementation RNSharePreviewCoordinator {
	RNSharePreviewItem *_item;
	void (^ _Nullable _onDismiss)(void);
	BOOL _dismissed;
	__weak RNShareQLPreviewController *_previewController;
}

- (instancetype)initWithItem:(RNSharePreviewItem *)item
				   onDismiss:(void (^)(void))onDismiss {
	if (self = [super init]) {
		_item = item;
		_onDismiss = [onDismiss copy];
	}
	return self;
}

- (void)_detachController {
	RNShareQLPreviewController *vc = _previewController;
	if (vc != nil) {
		vc.onFallbackDismiss = nil;
		vc.delegate = nil;
		vc.dataSource = nil;
	}
}

- (void)_notifyDismissedOnce {
	if (_dismissed) {
		return;
	}
	_dismissed = YES;
	[self _detachController];
	void (^callback)(void) = _onDismiss;
	_onDismiss = nil;
	if (callback != nil) {
		callback();
	}
}

- (BOOL)presentFromViewController:(UIViewController *)presenter {
	RNShareQLPreviewController *vc = [[RNShareQLPreviewController alloc] init];
	vc.dataSource = self;
	vc.delegate = self;
	vc.currentPreviewItemIndex = 0;

	__weak RNSharePreviewCoordinator *weakSelf = self;
	vc.onFallbackDismiss = ^{
		__strong RNSharePreviewCoordinator *strongSelf = weakSelf;
		if (strongSelf != nil) {
			[strongSelf _notifyDismissedOnce];
		}
	};

	_previewController = vc;
	[presenter presentViewController:vc animated:YES completion:nil];
	if (vc.presentingViewController == nil && presenter.presentedViewController != vc) {
		_dismissed = YES;
		_onDismiss = nil;
		[self _detachController];
		_previewController = nil;
		return NO;
	}
	return YES;
}

- (void)dismissForInvalidation {
	_dismissed = YES;
	_onDismiss = nil;
	RNShareQLPreviewController *vc = _previewController;
	[self _detachController];
	_previewController = nil;
	if (vc != nil && vc.presentingViewController != nil && !vc.isBeingDismissed) {
		[vc dismissViewControllerAnimated:NO completion:nil];
	}
}

#pragma mark - QLPreviewControllerDataSource

- (NSInteger)numberOfPreviewItemsInPreviewController:(QLPreviewController *)controller {
	return 1;
}

- (id<QLPreviewItem>)previewController:(QLPreviewController *)controller previewItemAtIndex:(NSInteger)index {
	return _item;
}

#pragma mark - QLPreviewControllerDelegate

- (void)previewControllerDidDismiss:(QLPreviewController *)controller {
	[self _notifyDismissedOnce];
}

@end
