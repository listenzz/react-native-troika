#import "RNPullToRefreshScrollAdapter.h"
#import "RNPullToRefreshHeader.h"

#import <React/RCTScrollViewComponentView.h>

@implementation RNPullToRefreshScrollAdapter {
	__weak RNPullToRefreshHeader *_header;
	__weak UIScrollView *_scrollView;
	__weak UIView *_reactRootView;
	BOOL _hasObserver;
	BOOL _panCancelled;
	BOOL _refreshingRequested;
	BOOL _hasInitialLayoutSettled;
	CGFloat _appliedTopInsetDelta;
	CGFloat _progressViewOffset;
	RNRefreshState _state;
	NSUInteger _motionGeneration;
}

- (instancetype)initWithHeader:(RNPullToRefreshHeader *)header {
	if (self = [super init]) {
		_header = header;
		_state = RNRefreshStateIdle;
	}
	return self;
}

- (void)dealloc {
	[self detach];
}

- (UIScrollView *)scrollView {
	return _scrollView;
}

- (RNRefreshState)state {
	return _state;
}

- (void)setProgressViewOffset:(CGFloat)progressViewOffset {
	_progressViewOffset = progressViewOffset;
}

- (void)setRefreshingRequested:(BOOL)refreshing {
	_refreshingRequested = refreshing;
	if (refreshing) {
		[self setState:RNRefreshStateRefreshing emitRefreshEvent:NO];
	} else {
		[self setState:RNRefreshStateIdle emitRefreshEvent:NO];
	}
}

- (void)handleHeaderLayoutChanged {
	[self attachToNearestScrollViewIfNeeded];
	if (_scrollView) {
		[self adjustScrollViewContentSize];
	}
	if (!_hasInitialLayoutSettled && _header.bounds.size.height > 0 && _scrollView != nil) {
		_hasInitialLayoutSettled = YES;
		if (_refreshingRequested) {
			if (_state != RNRefreshStateRefreshing) {
				[self setState:RNRefreshStateRefreshing emitRefreshEvent:NO];
			} else {
				[self settleToRefreshingWithEmitEvent:NO];
			}
		}
	}
}

- (void)handleWillMoveToWindow:(nullable UIWindow *)newWindow {
	if (newWindow) {
		[self attachToNearestScrollViewIfNeeded];
		[self addObserver];
		[self cacheRootView];
	} else {
		if (_state == RNRefreshStateRefreshing) {
			[self setState:RNRefreshStateIdle emitRefreshEvent:NO];
		}
		[self removeObserver];
		_reactRootView = nil;
	}
}

- (void)attachToNearestScrollViewIfNeeded {
	if (_scrollView != nil || _header == nil) {
		return;
	}
	UIView *cursor = _header.superview;
	UIScrollView *found = nil;
	while (cursor != nil) {
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			found = (UIScrollView *)cursor;
			break;
		}
		cursor = cursor.superview;
	}
	if (found != nil) {
		_scrollView = found;
		_scrollView.bounces = YES;
		if (_header.superview != _scrollView) {
			[_header removeFromSuperview];
			[_scrollView addSubview:_header];
		}
		[self addObserver];
	}
}

- (void)detach {
	_motionGeneration++;
	if (fabs(_appliedTopInsetDelta) > 0.01 && _scrollView != nil) {
		UIEdgeInsets insets = _scrollView.contentInset;
		_scrollView.contentInset = UIEdgeInsetsMake(insets.top - _appliedTopInsetDelta, insets.left, insets.bottom, insets.right);
	}
	_appliedTopInsetDelta = 0.0;
	_panCancelled = NO;
	[self removeObserver];
	_scrollView = nil;
	_reactRootView = nil;
	_state = RNRefreshStateIdle;
	_hasInitialLayoutSettled = NO;
}

- (void)adjustScrollViewContentSize {
	if (_header == nil) {
		return;
	}
	RCTScrollViewComponentView *componentView = [RCTScrollViewComponentView findScrollViewComponentViewForView:_header];
	CGRect frame = componentView.containerView.frame;
	if (frame.origin.y < 0) {
		componentView.containerView.frame = CGRectMake(
			frame.origin.x,
			0,
			frame.size.width,
			frame.size.height + frame.origin.y
		);
		componentView.scrollView.contentSize = componentView.containerView.frame.size;
	}
}

- (void)addObserver {
	if (!_hasObserver && _scrollView != nil) {
		NSKeyValueObservingOptions options = NSKeyValueObservingOptionInitial | NSKeyValueObservingOptionNew | NSKeyValueObservingOptionOld;
		[_scrollView addObserver:self forKeyPath:@"contentOffset" options:options context:nil];
		[_scrollView addObserver:self forKeyPath:@"contentSize" options:options context:nil];
		[_scrollView.panGestureRecognizer addTarget:self action:@selector(handleScrollViewPanGesture:)];
		_hasObserver = YES;
	}
}

- (void)removeObserver {
	if (_hasObserver && _scrollView != nil) {
		@try {
			[_scrollView removeObserver:self forKeyPath:@"contentOffset" context:nil];
			[_scrollView removeObserver:self forKeyPath:@"contentSize" context:nil];
		} @catch (NSException *exception) {
		}
		[_scrollView.panGestureRecognizer removeTarget:self action:@selector(handleScrollViewPanGesture:)];
	}
	_hasObserver = NO;
}

- (void)handleScrollViewPanGesture:(UIPanGestureRecognizer *)pan {
	if (pan.state == UIGestureRecognizerStateBegan || pan.state == UIGestureRecognizerStateChanged) {
		_panCancelled = NO;
	} else if (pan.state == UIGestureRecognizerStateCancelled || pan.state == UIGestureRecognizerStateFailed) {
		_panCancelled = YES;
		if (_state == RNRefreshStateComing) {
			[self setState:RNRefreshStateIdle emitRefreshEvent:NO];
		}
	}
}

- (void)observeValueForKeyPath:(NSString *)keyPath ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
	UIScrollView *scrollView = _scrollView;
	RNPullToRefreshHeader *header = _header;
	if (scrollView == nil || header == nil) {
		return;
	}

	if ([keyPath isEqualToString:@"contentSize"]) {
		[self adjustScrollViewContentSize];
		return;
	}

	if (![keyPath isEqualToString:@"contentOffset"]) {
		return;
	}

	CGFloat adjustedTop = 0;
	if (@available(iOS 11.0, *)) {
		adjustedTop = scrollView.adjustedContentInset.top;
	} else {
		adjustedTop = scrollView.contentInset.top;
	}

	CGFloat rawOffsetY = scrollView.contentOffset.y;
	CGFloat pullDistance = -(rawOffsetY + adjustedTop);
	BOOL shouldShow = pullDistance > 0.0 || _state == RNRefreshStateRefreshing;
	if (header.hidden == shouldShow) {
		header.hidden = !shouldShow;
	}

	if (_state != RNRefreshStateRefreshing) {
		[header dispatchOffsetChanged:pullDistance > 0.0 ? pullDistance : 0.0];
	}

	if (_progressViewOffset != 0.0) {
		CGRect frame = header.frame;
		CGFloat targetY = fmax(
			-frame.size.height + _progressViewOffset + rawOffsetY + adjustedTop,
			-frame.size.height + _progressViewOffset
		);
		header.frame = CGRectMake(frame.origin.x, targetY, frame.size.width, frame.size.height);
	}

	if (_state == RNRefreshStateRefreshing || pullDistance <= 0.0) {
		return;
	}

	CGFloat threshold = header.bounds.size.height;
	if (threshold <= 0.0) {
		return;
	}

	if (scrollView.isDragging) {
		[self cancelRootViewTouches];
		if (_state == RNRefreshStateIdle && pullDistance >= threshold) {
			[self setState:RNRefreshStateComing emitRefreshEvent:NO];
		} else if (_state == RNRefreshStateComing && pullDistance < threshold) {
			[self setState:RNRefreshStateIdle emitRefreshEvent:NO];
		}
		return;
	}

	if (_state == RNRefreshStateComing) {
		UIGestureRecognizerState panState = scrollView.panGestureRecognizer.state;
		if (_panCancelled
			|| panState == UIGestureRecognizerStateCancelled
			|| panState == UIGestureRecognizerStateFailed) {
			[self setState:RNRefreshStateIdle emitRefreshEvent:NO];
		} else {
			[self setState:RNRefreshStateRefreshing emitRefreshEvent:YES];
		}
	}
}

- (void)setState:(RNRefreshState)nextState emitRefreshEvent:(BOOL)emitRefreshEvent {
	if (_state == nextState) {
		return;
	}
	RNRefreshState oldState = _state;
	_state = nextState;

	RNPullToRefreshHeader *header = _header;
	if (header != nil) {
		[header dispatchStateChanged:nextState];
	}

	if (nextState == RNRefreshStateIdle && oldState == RNRefreshStateRefreshing) {
		[self settleToIdle];
		return;
	}

	if (nextState == RNRefreshStateRefreshing) {
		if (_scrollView != nil && header != nil && header.bounds.size.height > 0.0) {
			[self settleToRefreshingWithEmitEvent:emitRefreshEvent];
		} else if (emitRefreshEvent && header != nil) {
			[header dispatchRefresh];
		}
	}
}

- (void)settleToIdle {
	NSUInteger generation = ++_motionGeneration;
	dispatch_async(dispatch_get_main_queue(), ^{
		if (generation != self->_motionGeneration) {
			return;
		}
		UIScrollView *scrollView = self->_scrollView;
		if (scrollView == nil) {
			return;
		}
		[UIView animateWithDuration:0.25 animations:^{
			if (generation != self->_motionGeneration) {
				return;
			}
			CGFloat delta = self->_appliedTopInsetDelta;
			if (fabs(delta) > 0.01) {
				self->_appliedTopInsetDelta = 0.0;
				UIEdgeInsets insets = scrollView.contentInset;
				scrollView.contentInset = UIEdgeInsetsMake(insets.top - delta, insets.left, insets.bottom, insets.right);
			}
		} completion:^(BOOL finished) {
			if (generation == self->_motionGeneration && self->_state == RNRefreshStateIdle) {
				self->_header.hidden = YES;
			}
		}];
	});
}

- (void)settleToRefreshingWithEmitEvent:(BOOL)emitRefreshEvent {
	NSUInteger generation = ++_motionGeneration;
	dispatch_async(dispatch_get_main_queue(), ^{
		if (generation != self->_motionGeneration) {
			return;
		}
		UIScrollView *scrollView = self->_scrollView;
		RNPullToRefreshHeader *header = self->_header;
		if (scrollView == nil || header == nil) {
			return;
		}
		header.hidden = NO;
		[UIView animateWithDuration:0.25 animations:^{
			if (generation != self->_motionGeneration) {
				return;
			}
			CGFloat targetDelta = header.bounds.size.height;
			CGFloat diff = targetDelta - self->_appliedTopInsetDelta;
			if (fabs(diff) > 0.01) {
				UIEdgeInsets insets = scrollView.contentInset;
				CGFloat newTop = insets.top + diff;
				self->_appliedTopInsetDelta = targetDelta;
				scrollView.contentInset = UIEdgeInsetsMake(newTop, insets.left, insets.bottom, insets.right);
				CGFloat adjustedTop = newTop;
				if (@available(iOS 11.0, *)) {
					adjustedTop = scrollView.adjustedContentInset.top;
				}
				scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, -adjustedTop);
			}
		} completion:^(BOOL finished) {
			if (generation == self->_motionGeneration && emitRefreshEvent) {
				[header dispatchRefresh];
			}
		}];
	});
}

- (void)cacheRootView {
	if (_reactRootView != nil || _header == nil) {
		return;
	}
	UIView *cursor = _header;
	while (cursor != nil) {
		if ([NSStringFromClass([cursor class]) isEqualToString:@"RCTSurfaceView"]) {
			_reactRootView = cursor;
			return;
		}
		cursor = cursor.superview;
	}
}

- (void)cancelRootViewTouches {
	if (_reactRootView == nil) {
		return;
	}
	Class surfaceTouchHandlerClass = NSClassFromString(@"RCTSurfaceTouchHandler");
	if (!surfaceTouchHandlerClass) {
		return;
	}
	for (UIGestureRecognizer *recognizer in _reactRootView.gestureRecognizers) {
		if ([recognizer isKindOfClass:surfaceTouchHandlerClass]) {
			recognizer.enabled = NO;
			recognizer.enabled = YES;
		}
	}
}

@end
