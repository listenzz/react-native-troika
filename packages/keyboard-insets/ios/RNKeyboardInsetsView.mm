#import "RNKeyboardInsetsView.h"
#import "RNKeyboardAutoHandler.h"
#import "RNKeyboardManualHandler.h"
#import <SDCXCoordination/SDCXKeyboardCoordination.h>
#import "RNKeyboardStatusChangedEvent.h"
#import "RNKeyboardPositionChangedEvent.h"

#import <React/RCTLog.h>
#import <React/RCTUIManager.h>
#import <React/RCTScrollView.h>

#import <react/renderer/components/keyboardinsets/KeyboardInsetsViewComponentDescriptor.h>
#import <react/renderer/components/keyboardinsets/KeyboardInsetsViewShadowNode.h>
#import <react/renderer/components/keyboardinsets/EventEmitters.h>
#import <react/renderer/components/keyboardinsets/Props.h>
#import <react/renderer/components/keyboardinsets/RCTComponentViewHelpers.h>

static void
RCTSendStatusForNativeAnimations_DEPRECATED(NSInteger tag, BOOL shown, BOOL transitioning, CGFloat height) {
	RNKeyboardStatusChangedEvent *event =[[RNKeyboardStatusChangedEvent alloc] initWithReactTag:@(tag) shown:shown transitioning:transitioning height:height];
	NSDictionary *userInfo = [NSDictionary dictionaryWithObjectsAndKeys:event, @"event", nil];
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
													  object:nil
													userInfo:userInfo];
}

static void
RCTSendPositionForNativeAnimations_DEPRECATED(NSInteger tag, CGFloat position) {
	RNKeyboardPositionChangedEvent *event =[[RNKeyboardPositionChangedEvent alloc] initWithReactTag:@(tag) position:@(position)];
	NSDictionary *userInfo = [NSDictionary dictionaryWithObjectsAndKeys:event, @"event", nil];
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
													  object:nil
													userInfo:userInfo];
}

using namespace facebook::react;

@interface RNKeyboardInsetsView ()

@property(nonatomic, assign) KeyboardInsetsViewMode mode;


@end

@implementation RNKeyboardInsetsView {
    UIView *_focusView;

    CADisplayLink *_displayLink;
    UIView *_keyboardLayoutHost;
    UIView *_keyboardPositionMarker;
    UIView *_legacyKeyboardView;
    CGFloat _keyboardHeight;

    RNKeyboardAutoHandler *_autoHandler;
    RNKeyboardManualHandler *_manualHandler;

    std::shared_ptr<const KeyboardInsetsViewShadowNode::ConcreteState> _state;
    CGFloat _lastSyncedTranslationY;
    BOOL _ignoringInteractivePopHide;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<KeyboardInsetsViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const KeyboardInsetsViewProps>();
		_props = defaultProps;
		_lastSyncedTranslationY = NAN;
	}
	return self;
}

- (void)updateState:(const facebook::react::State::Shared &)state oldState:(const facebook::react::State::Shared &)oldState {
	BOOL firstAttach = (_state == nullptr);
	_state = std::static_pointer_cast<const KeyboardInsetsViewShadowNode::ConcreteState>(state);
	if (firstAttach) {
		_lastSyncedTranslationY = NAN;
	}
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	const auto &oldViewProps = static_cast<const KeyboardInsetsViewProps &>(*_props);
	const auto &newViewProps = static_cast<const KeyboardInsetsViewProps &>(*props);
	const bool trackingChanged = newViewProps.mode != oldViewProps.mode ||
		newViewProps.explicitly != oldViewProps.explicitly;
	const bool extraHeightChanged = newViewProps.extraHeight != oldViewProps.extraHeight;

	// `mode`
	if (newViewProps.mode != oldViewProps.mode) {
		self.mode = newViewProps.mode;
	}

	// `extraHeight`
	if (newViewProps.extraHeight != oldViewProps.extraHeight) {
		self.extraHeight = newViewProps.extraHeight;
	}

	// `explicitly`
	if (newViewProps.explicitly != oldViewProps.explicitly) {
		self.explicitly = newViewProps.explicitly;
	}

	[super updateProps:props oldProps:oldProps];

	if (trackingChanged) {
		[self updateKeyboardPositionTracker];
	}

	if (extraHeightChanged && [self isAutoMode] && self.window != nil && _keyboardHeight > 0.0 && [[self autoHandler] isKeyboardShown]) {
		UIView *focusView = _focusView;
		if (focusView == nil || focusView.window == nil) {
			focusView = [RNKeyboardInsetsView findFocusView:self];
		}
		if ([self shouldHandleKeyboardTransition:focusView]) {
			_focusView = focusView;
			[[self autoHandler] reapplyKeyboardAvoidanceForFocusView:focusView keyboardHeight:_keyboardHeight];
		}
	}
}

- (void)updateTranslationY:(CGFloat)translationY {
	[self updateTranslationY:translationY force:NO];
}

- (void)updateTranslationY:(CGFloat)translationY force:(BOOL)force {
	if (!_state) {
		return;
	}
	if (!force && !isnan(_lastSyncedTranslationY) && fabs(_lastSyncedTranslationY - translationY) < 0.1) {
		return;
	}
	_lastSyncedTranslationY = translationY;
	_state->updateState(
		[translationY](const KeyboardInsetsViewShadowNode::ConcreteState::Data &oldData) -> KeyboardInsetsViewShadowNode::ConcreteState::SharedData {
			auto newData = oldData;
			newData.translationY = static_cast<double>(translationY);
			return std::make_shared<KeyboardInsetsViewShadowNode::ConcreteState::Data>(newData);
		});
}

- (const KeyboardInsetsViewEventEmitter &)eventEmitter {
	return static_cast<const KeyboardInsetsViewEventEmitter &>(*_eventEmitter);
}

- (void)dispatchKeyboardStatus:(KeyboardStatus)status {
	RCTSendStatusForNativeAnimations_DEPRECATED(self.tag, status.shown, status.transitioning, status.height);
	[self eventEmitter].onStatusChanged({
		.height = static_cast<Float>(status.height),
		.shown = static_cast<bool>(status.shown),
		.transitioning = static_cast<bool>(status.transitioning)
	});
}

- (void)dispatchKeyboardPosition:(CGFloat)position {
	RCTSendPositionForNativeAnimations_DEPRECATED(self.tag, position);
	[self eventEmitter].onPositionChanged({
		.position = static_cast<Float>(position)
	});
}

- (RNKeyboardAutoHandler *)autoHandler {
    if (!_autoHandler) {
        _autoHandler = [[RNKeyboardAutoHandler alloc] initWithKeyboardInsetsView:self];
    }
    return _autoHandler;
}

- (RNKeyboardManualHandler *)manualHandler {
    if (!_manualHandler) {
        _manualHandler = [[RNKeyboardManualHandler alloc] initWithKeyboardInsetsView:self];
    }
    return _manualHandler;
}

- (void)willMoveToWindow:(UIWindow *)newWindow {
    [super willMoveToWindow:newWindow];
    if (self.window && self.window != newWindow) {
        _ignoringInteractivePopHide = NO;
        [[NSNotificationCenter defaultCenter] removeObserver:self name:UIKeyboardWillShowNotification object:nil];
        [[NSNotificationCenter defaultCenter] removeObserver:self name:UIKeyboardDidShowNotification object:nil];
        [[NSNotificationCenter defaultCenter] removeObserver:self name:UIKeyboardWillHideNotification object:nil];
        [[NSNotificationCenter defaultCenter] removeObserver:self name:UIKeyboardDidHideNotification object:nil];
        [[NSNotificationCenter defaultCenter] removeObserver:self name:SDCXKeyboardCoordinationDidChangeNotification object:nil];
        [self stopWatchKeyboardTransition];
        [self removeKeyboardPositionTracker];
        [_manualHandler stopObservingFocusView];
    }
}

- (void)didMoveToWindow {
    [super didMoveToWindow];
    if (self.window) {
        [self updateKeyboardPositionTracker];
        [[NSNotificationCenter defaultCenter] addObserver:self
                                                     selector:@selector(keyboardWillShow:)
                                                         name:UIKeyboardWillShowNotification
                                                       object:nil];

        [[NSNotificationCenter defaultCenter] addObserver:self
                                                     selector:@selector(keyboardDidShow:)
                                                         name:UIKeyboardDidShowNotification
                                                       object:nil];

        [[NSNotificationCenter defaultCenter] addObserver:self
                                                     selector:@selector(keyboardWillHide:)
                                                         name:UIKeyboardWillHideNotification
                                                       object:nil];

        [[NSNotificationCenter defaultCenter] addObserver:self
                                                     selector:@selector(keyboardDidHide:)
                                                         name:UIKeyboardDidHideNotification
                                                       object:nil];

        [[NSNotificationCenter defaultCenter] addObserver:self
                                                     selector:@selector(keyboardCoordinationDidChange:)
                                                         name:SDCXKeyboardCoordinationDidChangeNotification
                                                       object:nil];
    }
}

- (void)keyboardCoordinationDidChange:(NSNotification *)notification {
    if (![self isAutoMode] || self.window == nil || _keyboardHeight <= 0.0) {
        return;
    }
    if (![[self autoHandler] isKeyboardShown]) {
        return;
    }
    UIView *changedHost = notification.object;
    if (![changedHost isKindOfClass:[UIView class]] || ![changedHost isDescendantOfView:self]) {
        return;
    }
    UIView *focusView = _focusView;
    if (focusView == nil || focusView.window == nil) {
        focusView = [RNKeyboardInsetsView findFocusView:self];
    }
    if (![self shouldHandleKeyboardTransition:focusView]) {
        return;
    }
    _focusView = focusView;
    [[self autoHandler] reapplyKeyboardAvoidanceForFocusView:focusView keyboardHeight:_keyboardHeight];
}

- (void)keyboardWillShow:(NSNotification *)notification {
    _ignoringInteractivePopHide = NO;
    UIView *focusView = [RNKeyboardInsetsView findFocusView:self];

    if (![self shouldHandleKeyboardTransition:focusView]) {
        return;
    }

    _focusView = focusView;

    NSDictionary *userInfo = [notification userInfo];
    CGRect keyboardRect = [[userInfo objectForKey:UIKeyboardFrameEndUserInfoKey] CGRectValue];
    CGFloat keyboardHeight = keyboardRect.size.height;

    _keyboardHeight = keyboardHeight;

    if ([self isAutoMode]) {
        [[self autoHandler] keyboardWillShow:focusView keyboardHeight:keyboardHeight];
    } else {
        [[self manualHandler] keyboardWillShow:focusView keyboardHeight:keyboardHeight];
    }

    RCTLogInfo(@"[KeyboardInsetsView] keyboardWillShow startWatchKeyboardTransition");
    [self startWatchKeyboardTransition];
}

- (void)keyboardDidShow:(NSNotification *)notification {
    if (![self shouldHandleKeyboardTransition:_focusView]) {
        return;
    }

    RCTLogInfo(@"[KeyboardInsetsView] keyboardDidShow stopWatchKeyboardTransition");
    [self stopWatchKeyboardTransition];

    if ([self isAutoMode]) {
        UIView *focusView = [RNKeyboardInsetsView findFocusView:self];
        if (focusView && focusView != _focusView) {
            RNKeyboardInsetsView *insetsView = [RNKeyboardInsetsView findClosetKeyboardInsetsView:focusView];
            if (insetsView != self) {
                focusView = nil;
            }
        }
        _focusView = focusView;
        [[self autoHandler] keyboardDidShow:focusView keyboardHeight:_keyboardHeight];
    } else {
        [[self manualHandler] keyboardDidShow:_focusView keyboardHeight:_keyboardHeight];
    }
}

- (void)keyboardWillHide:(NSNotification *)notification {
    BOOL handleActiveAvoidance = [self isAutoMode] && [[self autoHandler] hasActiveKeyboardAvoidance];
    if (![self shouldHandleKeyboardTransition:_focusView] && !handleActiveAvoidance) {
        return;
    }

    UIViewController *vc = [self reactViewController];
    id<UIViewControllerTransitionCoordinator> transitionCoordinator = vc.navigationController.transitionCoordinator;
    if (transitionCoordinator) {
        UIViewController *fromVC = [transitionCoordinator viewControllerForKey:UITransitionContextFromViewControllerKey];
        BOOL isInteractivePop = (transitionCoordinator.initiallyInteractive || transitionCoordinator.isInteractive) &&
            fromVC != nil &&
            ![vc.navigationController.viewControllers containsObject:fromVC];
        if (isInteractivePop) {
            _ignoringInteractivePopHide = YES;
        } else {
            // 防止回弹时键盘闪烁
            [_focusView reactBlur];
        }
        return;
    }
    _ignoringInteractivePopHide = NO;

    if ([self isAutoMode]) {
        [[self autoHandler] keyboardWillHide:_focusView keyboardHeight:_keyboardHeight];
    } else {
        [[self manualHandler] keyboardWillHide:_focusView keyboardHeight:_keyboardHeight];
    }

    RCTLogInfo(@"[KeyboardInsetsView] keyboardWillHide startWatchKeyboardTransition");
    [self startWatchKeyboardTransition];
}


- (void)keyboardDidHide:(NSNotification *)notification {
    if (_ignoringInteractivePopHide) {
        _ignoringInteractivePopHide = NO;
        UIWindow *window = self.window;
        if (window) {
            CGRect endFrame = [[notification.userInfo objectForKey:UIKeyboardFrameEndUserInfoKey] CGRectValue];
            if (!CGRectIsEmpty(endFrame)) {
                CGRect endFrameInWindow = [window convertRect:endFrame fromWindow:nil];
                CGRect intersection = CGRectIntersection(endFrameInWindow, window.bounds);
                if (!CGRectIsNull(intersection) && intersection.size.height > 1.0) {
                    return;
                }
            }
        }
    }

    UIView *focusView = _focusView;
    _focusView = nil;

    BOOL handleActiveAvoidance = [self isAutoMode] && [[self autoHandler] hasActiveKeyboardAvoidance];
    if (![self shouldHandleKeyboardTransition:focusView] && !handleActiveAvoidance) {
        return;
    }

    RCTLogInfo(@"[KeyboardInsetsView] keyboardDidHide stopWatchKeyboardTransition");
    [self stopWatchKeyboardTransition];

    if ([self isAutoMode]) {
        [[self autoHandler] keyboardDidHide:focusView keyboardHeight:_keyboardHeight];
    } else {
        [[self manualHandler] keyboardDidHide:focusView keyboardHeight:_keyboardHeight];
    }
}

- (BOOL)shouldHandleKeyboardTransition:(UIView *)focusView {
    if (focusView) {
        RNKeyboardInsetsView *closet = [RNKeyboardInsetsView findClosetKeyboardInsetsView:focusView];
            return closet == self;
    }
    return NO;
}


- (BOOL)needsKeyboardPositionUpdates {
    return ![self isAutoMode] || self.explicitly;
}

- (void)updateKeyboardPositionTracker {
    if (![self needsKeyboardPositionUpdates]) {
        [self stopWatchKeyboardTransition];
        [self removeKeyboardPositionTracker];
        return;
    }

    if (@available(iOS 17.0, *)) {
        UIWindow *window = self.window;
        if (!window || _keyboardLayoutHost) {
            return;
        }

        // Use a stationary view in the same window so the measurement is
        // independent of this component's keyboard avoidance transform.
        UIView *host = [[UIView alloc] initWithFrame:window.bounds];
        host.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        host.userInteractionEnabled = NO;
        UIKeyboardLayoutGuide *guide = host.keyboardLayoutGuide;
        guide.usesBottomSafeArea = NO;
        guide.followsUndockedKeyboard = YES;

        UIView *marker = [[UIView alloc] init];
        marker.translatesAutoresizingMaskIntoConstraints = NO;
        [host addSubview:marker];
        [NSLayoutConstraint activateConstraints:@[
            [marker.topAnchor constraintEqualToAnchor:guide.topAnchor],
            [marker.leadingAnchor constraintEqualToAnchor:host.leadingAnchor],
            [marker.widthAnchor constraintEqualToConstant:0],
            [marker.heightAnchor constraintEqualToConstant:0],
        ]];

        _keyboardLayoutHost = host;
        _keyboardPositionMarker = marker;
        [window addSubview:host];
    }
}

- (void)removeKeyboardPositionTracker {
    [_keyboardLayoutHost removeFromSuperview];
    _keyboardLayoutHost = nil;
    _keyboardPositionMarker = nil;
}

- (void)startWatchKeyboardTransition {
    [self stopWatchKeyboardTransition];
    if (![self needsKeyboardPositionUpdates]) {
        return;
    }

    if (@available(iOS 17.0, *)) {
        if (!_keyboardPositionMarker) {
            return;
        }
    } else {
        // Before iOS 17 the guide can't track all the way to the window bottom.
        _legacyKeyboardView = [RNKeyboardInsetsView findLegacyKeyboardView];
        if (!_legacyKeyboardView) {
            return;
        }
    }

    _displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(watchKeyboardTransition)];
    _displayLink.preferredFramesPerSecond = 120;
    [_displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
}

- (void)stopWatchKeyboardTransition {
    [_displayLink invalidate];
    _displayLink = nil;
    _legacyKeyboardView = nil;
}

- (void)watchKeyboardTransition {
    UIView *marker = _keyboardPositionMarker ?: _legacyKeyboardView;
    CALayer *presentationLayer = marker.layer.presentationLayer;
    if (!presentationLayer) {
        return;
    }

    CGFloat bottom = _keyboardPositionMarker ? CGRectGetMaxY(_keyboardLayoutHost.bounds)
                                              : _legacyKeyboardView.window.bounds.size.height;
    [self handleKeyboardTransition:MAX(bottom - CGRectGetMinY(presentationLayer.frame), 0)];
}

- (void)handleKeyboardTransition:(CGFloat)position {
    if ([self isAutoMode]) {
        if (_focusView) {
            [[self autoHandler] handleKeyboardTransition:position];
        }
    } else {
        [[self manualHandler] handleKeyboardTransition:position];
    }
}

- (BOOL)isAutoMode {
	return self.mode == KeyboardInsetsViewMode::Auto;
}

BOOL hasAnyPrefix(NSArray<NSString *> *names, NSString *desc) {
	for (NSString *name : names) {
		if ([desc hasPrefix:name]) {
			return YES;
		}
	}
	return NO;
}

+ (UIView *)findLegacyKeyboardView {
    NSArray<UIWindow *> *windows = UIApplication.sharedApplication.windows;
    for (UIWindow *window in windows) {
        if (hasAnyPrefix(@[@"<UITextEffectsWindow"], window.description)) {
            for (UIView *subview in window.subviews) {
                if (hasAnyPrefix(@[@"<UITrackingWindowView", @"<UIInputSetContainerView"], subview.description)) {
                    for (UIView *hostView in subview.subviews) {
                        if (hasAnyPrefix(@[@"<UIKeyboardItemContainerView", @"<UIInputSetHostVie"], hostView.description)) {
                            return hostView;
                        }
                    }
                    break;
                }
            }
            break;
        }
    }
    return nil;
}

+ (UIView *)findFocusView:(UIView *)view {
    if ([view isFirstResponder]) {
        return view;
    }

    for (UIView *child in view.subviews) {
        UIView *focus = [self findFocusView:child];
        if (focus) {
            return focus;
        }
    }

    return nil;
}

+ (RNKeyboardInsetsView *)findClosetKeyboardInsetsView:(UIView *)view {
    if ([view isKindOfClass:[RNKeyboardInsetsView class]]) {
        return (RNKeyboardInsetsView *)view;
    }

    if (view.superview) {
        return [self findClosetKeyboardInsetsView:view.superview];
    }

    return nil;
}

@end
