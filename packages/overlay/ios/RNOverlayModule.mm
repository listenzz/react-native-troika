#import "RNOverlayModule.h"
#import "RNOverlayHostingView.h"
#import "RNOverlayWindow.h"

#import <os/lock.h>
#import <React/RCTLog.h>
#import <React/RCTUtils.h>
#import <ReactCommon/RCTHost.h>

typedef struct {
	CGRect frame;
	UIEdgeInsets insets;
	BOOL valid;
} RNOverlayMetricsSnapshot;

static NSDictionary *RNOverlayMetricsToDictionary(RNOverlayMetricsSnapshot snapshot) {
	return @{
		@"frameX": @(snapshot.frame.origin.x),
		@"frameY": @(snapshot.frame.origin.y),
		@"frameWidth": @(snapshot.frame.size.width),
		@"frameHeight": @(snapshot.frame.size.height),
		@"insetTop": @(snapshot.insets.top),
		@"insetRight": @(snapshot.insets.right),
		@"insetBottom": @(snapshot.insets.bottom),
		@"insetLeft": @(snapshot.insets.left),
	};
}

@interface RNOverlayModule ()

@property (nonatomic, strong, nullable) RNOverlayWindow *overlayWindow;
@property (nonatomic, strong, nullable) RNOverlayHostingView *hostingView;
@property (nonatomic, strong, nullable) RCTHost *host;
@property (nonatomic, assign) BOOL invalidated;

@end

@implementation RNOverlayModule {
	os_unfair_lock _metricsLock;
	RNOverlayMetricsSnapshot _metricsSnapshot;
}

+ (BOOL)requiresMainQueueSetup {
	return YES;
}

- (dispatch_queue_t)methodQueue {
	return dispatch_get_main_queue();
}

RCT_EXPORT_MODULE(OverlayHost)

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:(const facebook::react::ObjCTurboModule::InitParams &)params {
	return std::make_shared<facebook::react::NativeOverlaySpecJSI>(params);
}

- (instancetype)init {
	if (self = [super init]) {
		_metricsLock = OS_UNFAIR_LOCK_INIT;
		_metricsSnapshot = (RNOverlayMetricsSnapshot){ CGRectZero, UIEdgeInsetsZero, NO };
		__weak RNOverlayModule *weakSelf = self;
		RCTExecuteOnMainQueue(^{
			__strong RNOverlayModule *strongSelf = weakSelf;
			if (strongSelf && !strongSelf.invalidated) {
				[strongSelf _refreshMetricsAndEmit:NO];
			}
		});
	}
	return self;
}

- (instancetype)initWithHost:(RCTHost *)host {
	if (self = [self init]) {
		_host = host;
	}
	return self;
}

- (RNOverlayMetricsSnapshot)_readMetricsSnapshot {
	os_unfair_lock_lock(&_metricsLock);
	RNOverlayMetricsSnapshot copy = _metricsSnapshot;
	os_unfair_lock_unlock(&_metricsLock);
	return copy;
}

- (BOOL)_storeMetricsFrame:(CGRect)frame insets:(UIEdgeInsets)insets {
	if (CGRectIsEmpty(frame)) {
		return NO;
	}
	os_unfair_lock_lock(&_metricsLock);
	BOOL changed = !_metricsSnapshot.valid ||
		!CGRectEqualToRect(_metricsSnapshot.frame, frame) ||
		!UIEdgeInsetsEqualToEdgeInsets(_metricsSnapshot.insets, insets);
	_metricsSnapshot.frame = frame;
	_metricsSnapshot.insets = insets;
	_metricsSnapshot.valid = YES;
	os_unfair_lock_unlock(&_metricsLock);
	return changed;
}

- (void)_safeEmitMetricsChange:(RNOverlayMetricsSnapshot)snapshot {
	if (!self.invalidated && self->_eventEmitterCallback) {
		[self emitOnMetricsChange:RNOverlayMetricsToDictionary(snapshot)];
	}
}

- (RNOverlayMetricsSnapshot)_refreshMetricsAndEmit:(BOOL)shouldEmit {
	RCTAssertMainQueue();
	UIWindowScene *scene = self.overlayWindow.windowScene ?: [RNOverlayWindow activeWindowScene];
	UIWindow *primary = [RNOverlayWindow primaryWindowInScene:scene excludingWindow:self.overlayWindow];
	CGRect frame = CGRectZero;
	UIEdgeInsets insets = UIEdgeInsetsZero;

	if (self.overlayWindow != nil && !self.overlayWindow.isHidden) {
		frame = self.overlayWindow.containerView.bounds;
		insets = self.overlayWindow.containerView.safeAreaInsets;
		if (UIEdgeInsetsEqualToEdgeInsets(insets, UIEdgeInsetsZero) && primary != nil &&
			!UIEdgeInsetsEqualToEdgeInsets(primary.safeAreaInsets, UIEdgeInsetsZero)) {
			insets = primary.safeAreaInsets;
		}
	} else if (primary != nil) {
		frame = primary.bounds;
		insets = primary.safeAreaInsets;
	}

	if (!CGRectIsEmpty(frame)) {
		BOOL changed = [self _storeMetricsFrame:frame insets:insets];
		if (changed && shouldEmit) {
			[self _safeEmitMetricsChange:[self _readMetricsSnapshot]];
		}
	}
	return [self _readMetricsSnapshot];
}

- (nullable RNOverlayWindow *)_ensureOverlayWindow {
	RCTAssertMainQueue();
	UIWindowScene *scene = [RNOverlayWindow activeWindowScene];
	if (scene == nil) {
		return nil;
	}
	if (self.overlayWindow != nil && self.overlayWindow.windowScene != scene) {
		self.overlayWindow.windowScene = scene;
	}
	if (self.overlayWindow == nil) {
		RNOverlayWindow *window = [[RNOverlayWindow alloc] initWithWindowScene:scene];
		__weak RNOverlayModule *weakSelf = self;
		window.onMetricsChange = ^(CGRect frame, UIEdgeInsets insets) {
			__strong RNOverlayModule *strongSelf = weakSelf;
			if (!strongSelf || strongSelf.invalidated) {
				return;
			}
			if ([strongSelf _storeMetricsFrame:frame insets:insets]) {
				[strongSelf _safeEmitMetricsChange:[strongSelf _readMetricsSnapshot]];
			}
		};
		self.overlayWindow = window;
	}
	[self.overlayWindow syncWithPrimaryWindow];
	return self.overlayWindow;
}

- (void)setHost:(NSString *)moduleName
		visible:(BOOL)visible
passThroughTouches:(BOOL)passThroughTouches {
	NSString *copiedModuleName = [moduleName copy];
	RCTExecuteOnMainQueue(^{
		if (self.invalidated) {
			return;
		}
		if (!visible) {
			if (self.hostingView != nil) {
				self.hostingView.passThroughTouches = YES;
			}
			if (self.overlayWindow != nil) {
				self.overlayWindow.hidden = YES;
			}
			return;
		}

		if (self.host == nil) {
			RCTLogWarn(@"[Overlay] RCTHost is nil, unable to show overlay host");
			return;
		}

		RNOverlayWindow *window = [self _ensureOverlayWindow];
		if (window == nil) {
			RCTLogWarn(@"[Overlay] No active UIWindowScene available");
			return;
		}

		window.hidden = NO;
		[window layoutIfNeeded];
		[window.containerView layoutIfNeeded];
		RNOverlayMetricsSnapshot metrics = [self _refreshMetricsAndEmit:YES];

		if (self.hostingView == nil) {
			NSDictionary *initialProps = @{
				@"frame": @{
					@"x": @(metrics.frame.origin.x),
					@"y": @(metrics.frame.origin.y),
					@"width": @(metrics.frame.size.width),
					@"height": @(metrics.frame.size.height),
				},
				@"insets": @{
					@"top": @(metrics.insets.top),
					@"right": @(metrics.insets.right),
					@"bottom": @(metrics.insets.bottom),
					@"left": @(metrics.insets.left),
				},
			};
			RCTFabricSurface *surface = [self.host createSurfaceWithModuleName:copiedModuleName
															 initialProperties:initialProps];
			RNOverlayHostingView *hostingView = [[RNOverlayHostingView alloc] initWithSurface:(id)surface];
			hostingView.frame = window.containerView.bounds;
			hostingView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
			[window.containerView addSubview:hostingView];
			self.hostingView = hostingView;
		} else if (self.hostingView.superview != window.containerView) {
			self.hostingView.frame = window.containerView.bounds;
			[window.containerView addSubview:self.hostingView];
		}

		self.hostingView.passThroughTouches = passThroughTouches;
		[self.hostingView setNeedsLayout];
		[window emitCurrentMetricsIfNeeded];
	});
}

- (NSDictionary *)getMetrics {
	if ([NSThread isMainThread] && !self.invalidated) {
		return RNOverlayMetricsToDictionary([self _refreshMetricsAndEmit:NO]);
	}
	return RNOverlayMetricsToDictionary([self _readMetricsSnapshot]);
}

- (void)invalidate {
	RCTExecuteOnMainQueue(^{
		self.invalidated = YES;
		if (self.hostingView != nil) {
			[self.hostingView.surface stop];
			[self.hostingView removeFromSuperview];
			self.hostingView = nil;
		}
		if (self.overlayWindow != nil) {
			self.overlayWindow.hidden = YES;
			self.overlayWindow.onMetricsChange = nil;
			self.overlayWindow.rootViewController = nil;
			self.overlayWindow.windowScene = nil;
			self.overlayWindow = nil;
		}
		self.host = nil;
	});
}

@end
