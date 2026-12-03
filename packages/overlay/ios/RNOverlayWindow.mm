#import "RNOverlayWindow.h"

#import <React/RCTUtils.h>

@interface RNOverlayRootViewController : UIViewController

@property (nonatomic, weak, nullable) RNOverlayWindow *overlayWindow;
@property (nonatomic, copy, nullable) RNOverlayMetricsBlock onMetricsChange;

- (void)notifyMetricsIfChanged;

@end

@implementation RNOverlayRootViewController {
	BOOL _hasEmittedMetrics;
	CGRect _lastFrame;
	UIEdgeInsets _lastInsets;
}

- (void)loadView {
	CGRect initialFrame = CGRectZero;
	if (self.overlayWindow.windowScene != nil) {
		initialFrame = self.overlayWindow.windowScene.coordinateSpace.bounds;
	} else if (self.overlayWindow != nil) {
		initialFrame = self.overlayWindow.bounds;
	}
	UIView *view = [[UIView alloc] initWithFrame:initialFrame];
	view.backgroundColor = UIColor.clearColor;
	view.opaque = NO;
	view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
	self.view = view;
}

- (void)viewDidLayoutSubviews {
	[super viewDidLayoutSubviews];
	[self notifyMetricsIfChanged];
}

- (void)viewSafeAreaInsetsDidChange {
	[super viewSafeAreaInsetsDidChange];
	[self notifyMetricsIfChanged];
}

- (void)notifyMetricsIfChanged {
	if (!self.isViewLoaded || self.overlayWindow == nil || self.overlayWindow.isHidden) {
		return;
	}
	CGRect frame = self.view.bounds;
	if (CGRectIsEmpty(frame)) {
		return;
	}
	UIEdgeInsets insets = self.view.safeAreaInsets;
	// 窗口刚切为可见的首帧可能尚未完成 safeArea 传播，回退主窗口安全区避免发出全 0 导致首帧跳动。
	if (UIEdgeInsetsEqualToEdgeInsets(insets, UIEdgeInsetsZero)) {
		UIWindow *primary = [RNOverlayWindow primaryWindowInScene:self.overlayWindow.windowScene
												  excludingWindow:self.overlayWindow];
		if (primary != nil && !UIEdgeInsetsEqualToEdgeInsets(primary.safeAreaInsets, UIEdgeInsetsZero)) {
			insets = primary.safeAreaInsets;
		}
	}
	if (_hasEmittedMetrics &&
		CGRectEqualToRect(frame, _lastFrame) &&
		UIEdgeInsetsEqualToEdgeInsets(insets, _lastInsets)) {
		return;
	}
	_hasEmittedMetrics = YES;
	_lastFrame = frame;
	_lastInsets = insets;
	if (self.onMetricsChange) {
		self.onMetricsChange(frame, insets);
	}
}

- (nullable UIViewController *)primaryTopViewController {
	UIWindow *primary = [RNOverlayWindow primaryWindowInScene:self.overlayWindow.windowScene
											  excludingWindow:self.overlayWindow];
	UIViewController *vc = primary.rootViewController;
	while (vc.presentedViewController != nil && !vc.presentedViewController.isBeingDismissed) {
		vc = vc.presentedViewController;
	}
	return vc;
}

- (nullable UIViewController *)statusBarStyleTargetViewController {
	UIViewController *vc = [self primaryTopViewController];
	NSUInteger depth = 0;
	while (vc != nil && depth < 32) {
		UIViewController *child = [vc childViewControllerForStatusBarStyle];
		if (child == nil || child == vc) {
			break;
		}
		vc = child;
		depth++;
	}
	return vc;
}

- (nullable UIViewController *)statusBarHiddenTargetViewController {
	UIViewController *vc = [self primaryTopViewController];
	NSUInteger depth = 0;
	while (vc != nil && depth < 32) {
		UIViewController *child = [vc childViewControllerForStatusBarHidden];
		if (child == nil || child == vc) {
			break;
		}
		vc = child;
		depth++;
	}
	return vc;
}

- (UIStatusBarStyle)preferredStatusBarStyle {
	UIViewController *target = [self statusBarStyleTargetViewController];
	return target ? [target preferredStatusBarStyle] : [super preferredStatusBarStyle];
}

- (BOOL)prefersStatusBarHidden {
	UIViewController *target = [self statusBarHiddenTargetViewController];
	return target ? [target prefersStatusBarHidden] : [super prefersStatusBarHidden];
}

- (UIInterfaceOrientationMask)supportedInterfaceOrientations {
	// 返回全方向掩码，确保与主窗口/AppDelegate 取交集时永不误拦截主窗口发起的横竖屏旋转。
	return UIInterfaceOrientationMaskAll;
}

@end

@interface RNOverlayWindow ()

@property (nonatomic, strong) RNOverlayRootViewController *overlayRootViewController;

@end

@implementation RNOverlayWindow

+ (nullable UIWindowScene *)activeWindowScene {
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

+ (nullable UIWindow *)primaryWindowInScene:(nullable UIWindowScene *)scene
							excludingWindow:(nullable UIWindow *)excluded {
	if (scene != nil) {
		UIWindow *fallback = nil;
		for (UIWindow *window in scene.windows) {
			if (window == excluded || window.isHidden || window.rootViewController == nil) {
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
	if (keyWindow != excluded && keyWindow.windowScene == scene &&
		[keyWindow.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
		return keyWindow;
	}
	return nil;
}

- (instancetype)initWithWindowScene:(UIWindowScene *)windowScene {
	if (self = [super initWithWindowScene:windowScene]) {
		// 位于主窗口及 presentViewController/showModal (UIWindowLevelNormal) 之上，
		// 同时低于自定义启动窗口 (+1)、键盘窗口与系统 UIAlertController。
		self.windowLevel = UIWindowLevelNormal + 0.5;
		self.backgroundColor = UIColor.clearColor;
		self.opaque = NO;
		self.hidden = YES;

		RNOverlayRootViewController *rootVC = [[RNOverlayRootViewController alloc] init];
		rootVC.overlayWindow = self;
		__weak RNOverlayWindow *weakSelf = self;
		rootVC.onMetricsChange = ^(CGRect frame, UIEdgeInsets insets) {
			__strong RNOverlayWindow *strongSelf = weakSelf;
			if (strongSelf.onMetricsChange) {
				strongSelf.onMetricsChange(frame, insets);
			}
		};
		_overlayRootViewController = rootVC;
		self.rootViewController = rootVC;
	}
	return self;
}

- (UIView *)containerView {
	return self.overlayRootViewController.view;
}

- (void)syncWithPrimaryWindow {
	UIWindowScene *scene = self.windowScene;
	if (scene != nil && !CGRectEqualToRect(self.frame, scene.coordinateSpace.bounds)) {
		self.frame = scene.coordinateSpace.bounds;
	}
	if (@available(iOS 16.0, *)) {
		[self.overlayRootViewController setNeedsUpdateOfSupportedInterfaceOrientations];
	}
	[self.overlayRootViewController setNeedsStatusBarAppearanceUpdate];
}

- (void)emitCurrentMetricsIfNeeded {
	[self.overlayRootViewController notifyMetricsIfChanged];
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	if (self.isHidden || self.alpha <= 0.01 || !self.userInteractionEnabled) {
		return nil;
	}
	UIView *hitView = [super hitTest:point withEvent:event];
	if (hitView == nil || hitView == self || hitView == self.overlayRootViewController.view) {
		return nil;
	}
	return hitView;
}

@end
