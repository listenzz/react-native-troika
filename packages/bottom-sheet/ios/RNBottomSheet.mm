#import "RNBottomSheet.h"
#import "RNBottomSheetStateChangedEvent.h"
#import "RNBottomSheetOffsetChangedEvent.h"

#import "RNBottomSheetContentView.h"
#import "RNBottomSheetKeyboardInsetManager.h"
#import "RNBottomSheetMotionController.h"
#import <SDCXCoordination/SDCXCoordination.h>

#import <react/renderer/components/bottomsheet/ComponentDescriptors.h>
#import <react/renderer/components/bottomsheet/EventEmitters.h>
#import <react/renderer/components/bottomsheet/Props.h>
#import <react/renderer/components/bottomsheet/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>
#import <React/RCTLog.h>


static void
RCTSendOffsetForNativeAnimations_DEPRECATED(NSInteger tag,
											CGFloat progress,
											CGFloat offset,
											CGFloat minY,
											CGFloat maxY) {
	RNBottomSheetOffsetChangedEvent *event =[[RNBottomSheetOffsetChangedEvent alloc] initWithViewTag:@(tag) progress:progress offset:offset minY:minY maxY:maxY];
	NSDictionary *userInfo = [NSDictionary dictionaryWithObjectsAndKeys:event, @"event", nil];
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
													  object:nil
													userInfo:userInfo];
}

static void
RCTSendStateForNativeAnimations_DEPRECATED(NSInteger tag, NSString *state) {
	RNBottomSheetStateChangedEvent *event =[[RNBottomSheetStateChangedEvent alloc] initWithViewTag:@(tag) state:state];
	NSDictionary *userInfo = [NSDictionary dictionaryWithObjectsAndKeys:event, @"event", nil];
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
													  object:nil
													userInfo:userInfo];
}


using namespace facebook::react;

@interface RNBottomSheet () <
	UIGestureRecognizerDelegate,
	SDCXScrollableComposite,
	SDCXDragPriorityContainer,
	SDCXKeyboardInsetHost
>

@property(nonatomic, assign) BottomSheetStatus status;
@property(nonatomic, assign) BottomSheetStatus finalStatus;
@property(nonatomic, assign) BOOL draggable;
@property(nonatomic, assign) CGFloat peekHeight;
@property(nonatomic, assign) CGFloat minY;
@property(nonatomic, assign) CGFloat maxY;
@property(nonatomic, assign) BOOL nextReturn;

@property(nonatomic, strong) UIView *child;
@property(nonatomic, strong) UIScrollView *target;
@property(nonatomic, strong) UIPanGestureRecognizer *panGestureRecognizer;

- (void)requestStatus:(BottomSheetStatus)status requestId:(int32_t)requestId;
- (void)cancelMotion;
- (void)emitSlide:(CGFloat)top;

@end

@implementation RNBottomSheet {
	__weak UIView *_rootView;
	BOOL _isInitialRender;
	__weak UIView *_reactRootView;
	CGFloat _layoutContentTop;  // 子 View 的布局 origin.y，用于 contentOffset = 实际 top - 布局 top
	CGFloat _lastChildHeight;
	CGFloat _lastParentHeight;
	CGFloat _lastTop;  // 最近一次的实际 top，用于 layout 中断 settling/dragging 时恢复位置
	int32_t _requestId;
	BOOL _requestPending;
	BOOL _initialMotionScheduled;
	BOOL _cancellingGesture;
	BottomSheetEventEmitter::OnStateChangedSource _eventSource;
	NSMutableArray<UIScrollView *> *_trackedScrollViews;
	BOOL _touchInsideTopOverscrollOwner;
	BOOL _sheetDraggedInCurrentGesture;
	BottomSheetKeyboardBehavior _keyboardBehavior;
	CGFloat _keyboardInset;
	CGFloat _keyboardExtraHeight;
	BOOL _keyboardTransitioning;
	__weak UIView *_keyboardFocusView;
	RNBottomSheetKeyboardInsetManager *_keyboardInsetManager;
	RNBottomSheetMotionController *_motionController;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<BottomSheetComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const BottomSheetProps>();
		_props = defaultProps;
		_panGestureRecognizer = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(handlePan:)];
		_panGestureRecognizer.delegate = self;
		_draggable = YES;
		_peekHeight = 200;
		_status = BottomSheetStatus::Collapsed;
		_finalStatus = BottomSheetStatus::Collapsed;
		_isInitialRender = YES;
		_layoutContentTop = NAN;
		_lastChildHeight = NAN;
		_lastParentHeight = NAN;
		_lastTop = NAN;
		_eventSource = BottomSheetEventEmitter::OnStateChangedSource::Layout;
		_trackedScrollViews = [NSMutableArray array];
		_keyboardBehavior = BottomSheetKeyboardBehavior::None;
		_keyboardInset = 0.0;
		_keyboardExtraHeight = 0.0;
		_keyboardTransitioning = NO;
		_keyboardFocusView = nil;
		_keyboardInsetManager = [[RNBottomSheetKeyboardInsetManager alloc] init];
		_motionController = [[RNBottomSheetMotionController alloc] init];
	}
	return self;
}

- (void)dealloc {
	[self clearTrackedScrollViews];
}

- (void)clearTrackedScrollViews {
	for (UIScrollView *scrollView in _trackedScrollViews) {
		@try {
			[scrollView removeObserver:self forKeyPath:@"contentOffset"];
		} @catch (__unused NSException *exception) {
		}
	}
	[_trackedScrollViews removeAllObjects];
	self.target = nil;
}

- (CGFloat)minContentOffsetYForScrollView:(UIScrollView *)scrollView {
	if (@available(iOS 11.0, *)) {
		return -scrollView.adjustedContentInset.top;
	}
	return -scrollView.contentInset.top;
}

- (CGFloat)maxContentOffsetYForScrollView:(UIScrollView *)scrollView {
	UIEdgeInsets insets = UIEdgeInsetsZero;
	if (@available(iOS 11.0, *)) {
		insets = scrollView.adjustedContentInset;
	} else {
		insets = scrollView.contentInset;
	}
	CGFloat minOffsetY = -insets.top;
	return fmax(minOffsetY, scrollView.contentSize.height + insets.bottom - scrollView.bounds.size.height);
}

- (BOOL)canAnyTrackedScrollViewScrollUp {
	for (UIScrollView *scrollView in _trackedScrollViews) {
		CGFloat minOffsetY = [self minContentOffsetYForScrollView:scrollView];
		if (scrollView.contentOffset.y > minOffsetY + 0.5) {
			return YES;
		}
	}
	return NO;
}

- (BOOL)shouldYieldTopOverscrollToDescendant {
	return _touchInsideTopOverscrollOwner
		&& !_sheetDraggedInCurrentGesture
		&& self.child != nil
		&& self.child.frame.origin.y <= self.minY + 0.5;
}

- (void)stopResidualDecelerationOnTrackedScrollViews {
	for (UIScrollView *scrollView in _trackedScrollViews) {
		if (scrollView.isDecelerating || scrollView.isTracking) {
			CGFloat minOffsetY = [self minContentOffsetYForScrollView:scrollView];
			CGFloat maxOffsetY = [self maxContentOffsetYForScrollView:scrollView];
			CGFloat clampedY = fmin(fmax(scrollView.contentOffset.y, minOffsetY), maxOffsetY);
			_nextReturn = YES;
			[scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, clampedY) animated:NO];
			_nextReturn = NO;
		}
	}
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	UIView *hitView = [super hitTest:point withEvent:event];
	if (hitView == self) {
		return nil;
	}
	return hitView;
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	[super mountChildComponentView:childComponentView index:index];
	if ([childComponentView isKindOfClass:[UIView class]] && index == 0) {
		self.child = (UIView *)childComponentView;
		[self.child addGestureRecognizer:_panGestureRecognizer];
	}
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	if (self.child == childComponentView) {
		_keyboardFocusView = nil;
		_keyboardExtraHeight = 0.0;
		[_keyboardInsetManager resetWithClampOffset:YES];
		[self cancelMotion];
		[self clearTrackedScrollViews];
		[self.child removeGestureRecognizer:_panGestureRecognizer];
		self.child = nil;
		_requestPending = NO;
	}
	[super unmountChildComponentView:childComponentView index:index];
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	const auto &oldViewProps = static_cast<const BottomSheetProps &>(*_props);
	const auto &newViewProps = static_cast<const BottomSheetProps &>(*props);

	// `draggable`
	if (newViewProps.draggable != oldViewProps.draggable) {
		self.draggable = newViewProps.draggable;
	}

	// `peekHeight`
	if (newViewProps.peekHeight != oldViewProps.peekHeight) {
		self.peekHeight = newViewProps.peekHeight;
	}

	// `status`
	if (newViewProps.status != oldViewProps.status || newViewProps.requestId != oldViewProps.requestId) {
		[self requestStatus:newViewProps.status requestId:newViewProps.requestId];
	}

	if (newViewProps.keyboardBehavior != oldViewProps.keyboardBehavior) {
		[self applyKeyboardBehavior:newViewProps.keyboardBehavior];
	}

	[super updateProps:props oldProps:oldProps];
}

- (void)applyKeyboardBehavior:(BottomSheetKeyboardBehavior)behavior {
	if (_keyboardBehavior == behavior) {
		return;
	}
	_keyboardBehavior = behavior;
	if (behavior != BottomSheetKeyboardBehavior::Lift && _keyboardInset > 0.0) {
		_keyboardInset = 0.0;
		_keyboardExtraHeight = 0.0;
		_keyboardTransitioning = NO;
		_keyboardFocusView = nil;
		[_keyboardInsetManager resetWithClampOffset:YES];
		if (self.child != nil && !_isInitialRender) {
			[self layoutChild];
		}
	}
	if (self.window != nil) {
		[[NSNotificationCenter defaultCenter] postNotificationName:SDCXKeyboardCoordinationDidChangeNotification
		                                                    object:self];
	}
}

- (const BottomSheetEventEmitter &)eventEmitter {
	return static_cast<const BottomSheetEventEmitter &>(*_eventEmitter);
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	if (gestureRecognizer != self.panGestureRecognizer) {
		return NO;
	}
	for (UIScrollView *scrollView in _trackedScrollViews) {
		if (otherGestureRecognizer == scrollView.panGestureRecognizer) {
			return YES;
		}
	}
	UIView *otherView = otherGestureRecognizer.view;
	if (otherView == nil || self.child == nil || ![otherView isDescendantOfView:self.child]) {
		return NO;
	}
	if ([otherGestureRecognizer isKindOfClass:[UIScreenEdgePanGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UITapGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UILongPressGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UISwipeGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UIPinchGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UIRotationGestureRecognizer class]]) {
		return NO;
	}
	if (SDCXViewGestureClaimPolicy(otherView) == SDCXGestureClaimPolicyExclusiveVertical) {
		return NO;
	}
	if ([otherView isKindOfClass:[UIScrollView class]] && [self isHorizontal:(UIScrollView *)otherView]) {
		return NO;
	}
	if (SDCXViewIsScrollCoordinator(otherView)) {
		return YES;
	}
	if (![otherGestureRecognizer isKindOfClass:[UIPanGestureRecognizer class]] && _trackedScrollViews.count > 0) {
		for (UIScrollView *scrollView in _trackedScrollViews) {
			if ([scrollView isDescendantOfView:otherView] || [otherView isDescendantOfView:scrollView]) {
				return YES;
			}
		}
	}
	return NO;
}

- (BOOL)isHorizontalContentPan:(UIGestureRecognizer *)recognizer {
	UIView *view = recognizer.view;
	if (SDCXViewIsHorizontalPreferred(view)) {
		return YES;
	}
	return [view isKindOfClass:[RCTViewComponentView class]] &&
		[((RCTViewComponentView *)view).nativeId hasPrefix:@"sdcx-pan-axis:horizontal:"];
}

- (BOOL)canCoordinateContentPan:(UIGestureRecognizer *)recognizer withSheetPan:(UIGestureRecognizer *)sheetPan {
	UIView *view = recognizer.view;
	if (SDCXViewIsScrollCoordinator(view)) {
		return NO;
	}
	return sheetPan == self.panGestureRecognizer && recognizer != sheetPan &&
		self.draggable && self.status != BottomSheetStatus::Settling && recognizer.enabled &&
		[recognizer isKindOfClass:[UIPanGestureRecognizer class]] &&
		view != self.child && [view isDescendantOfView:self.child] &&
		![view isKindOfClass:[UIScrollView class]];
}

// A horizontal collaborator waits for the sheet to accept vertical movement or
// reject horizontal movement. Scroll views retain their existing simultaneous hand-off.
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldBeRequiredToFailByGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	return [self canCoordinateContentPan:otherGestureRecognizer withSheetPan:gestureRecognizer] &&
		[self isHorizontalContentPan:otherGestureRecognizer];
}

// Ordinary content owns its pan without a special wrapper. Waiting, rather than
// rejecting the initial touch, still lets the sheet begin if that content pan fails.
- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRequireFailureOfGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	return [self canCoordinateContentPan:otherGestureRecognizer withSheetPan:gestureRecognizer] &&
		![self isHorizontalContentPan:otherGestureRecognizer];
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gestureRecognizer {
	if (gestureRecognizer == self.panGestureRecognizer) {
		// During settling we should not compete with content touches (e.g. button tap).
		if (!self.draggable || self.status == BottomSheetStatus::Settling) {
			return NO;
		}
		// Only claim vertical drags. A horizontal child pager must be allowed
		// to reach its own activation threshold without this pan cancelling it.
		CGPoint translation = [self.panGestureRecognizer translationInView:self.child];
		if (fabs(translation.x) > fabs(translation.y)) {
			return NO;
		}
		return [super gestureRecognizerShouldBegin:gestureRecognizer];
	}
	return [super gestureRecognizerShouldBegin:gestureRecognizer];
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceiveTouch:(UITouch *)touch {
	if (!self.draggable || self.status == BottomSheetStatus::Settling) {
		return NO;
	}

	if (gestureRecognizer != self.panGestureRecognizer) {
		return YES;
	}

	[self clearTrackedScrollViews];
	_touchInsideTopOverscrollOwner = NO;
	_sheetDraggedInCurrentGesture = NO;

	UIView *touchView = touch.view;
	if (SDCXIsTouchInsideExclusiveVertical(self, touchView)) {
		return NO;
	}

	if (self.child != nil) {
		CGPoint pointInChild = [touch locationInView:self.child];
		SDCXOverscrollOwnership ownership = SDCXFindDescendantOverscrollOwnershipAtPoint(self.child, pointInChild);
		_touchInsideTopOverscrollOwner = (ownership & SDCXOverscrollOwnershipTop) != 0;
	}

	UIView *cursor = touchView;
	while (cursor != nil && [cursor isDescendantOfView:self]) {
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (![self isHorizontal:scrollView]) {
				if (self.target == nil) {
					self.target = scrollView;
				}
				[_trackedScrollViews addObject:scrollView];
				[scrollView addObserver:self forKeyPath:@"contentOffset" options:NSKeyValueObservingOptionNew | NSKeyValueObservingOptionOld context:nil];
			}
		}
		cursor = cursor.superview;
	}

	return YES;
}

- (void)willMoveToSuperview:(UIView *)superview {
	[super willMoveToSuperview:superview];
	if (superview == nil) {
		[_keyboardInsetManager resetWithClampOffset:YES];
		[self cancelMotion];
		[self clearTrackedScrollViews];
	}
}

- (void)willMoveToWindow:(UIWindow *)newWindow {
	[super willMoveToWindow:newWindow];
	if (newWindow == nil) {
		[self cancelMotion];
	}
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	if (self.window) {
		[self cacheRootView];
		if (!_isInitialRender && !_initialMotionScheduled &&
			(_requestPending || self.status == BottomSheetStatus::Settling)) {
			[self settleToStatus:self.finalStatus withFling:YES];
		}
	} else {
		_reactRootView = nil;
	}
}

- (BOOL)isHorizontal:(UIScrollView *)scrollView {
	if (SDCXViewIsHorizontalPreferred(scrollView)) {
		return YES;
	}
	CGFloat boundsWidth = scrollView.bounds.size.width > 0.0 ? scrollView.bounds.size.width : self.frame.size.width;
	BOOL scrollableHorizontally = scrollView.contentSize.width > boundsWidth + 1.0;
	BOOL scrollableVertically = scrollView.contentSize.height > scrollView.bounds.size.height + 1.0;
	return scrollableHorizontally && !scrollableVertically;
}

- (void)layoutSubviews {
	[super layoutSubviews];

	if (!self.child) {
		return;
	}

	[self layoutChild];
}

- (void)layoutChild {
	if (self.child && self.child.bounds.size.width > 0 && self.child.bounds.size.height > 0 &&
		self.bounds.size.width > 0 && self.bounds.size.height > 0) {
		CGFloat previousMinY = self.minY;
		CGFloat previousMaxY = self.maxY;
		[self calculateOffset];
		BOOL offsetsChanged = fabs(previousMinY - self.minY) > 0.5 || fabs(previousMaxY - self.maxY) > 0.5;
		BOOL firstLayout = _isInitialRender;
		CGFloat parentHeight = self.frame.size.height;
		CGFloat childHeight = self.child.frame.size.height;
		BOOL metricsChanged =
			(!isnan(_lastChildHeight) && fabs(_lastChildHeight - childHeight) > 0.5) ||
			(!isnan(_lastParentHeight) && fabs(_lastParentHeight - parentHeight) > 0.5);
		// 首次布局或尺寸变化时重算布局基准，避免 fitToContents 动态高度导致 contentOffset 漂移
		CGFloat baseMinY = fmax(0.0, parentHeight - childHeight);
		if (isnan(_layoutContentTop) || metricsChanged) {
			CGFloat currentY = self.child.frame.origin.y;
			CGFloat targetY = (self.status == BottomSheetStatus::Collapsed) ? self.maxY
				: (self.status == BottomSheetStatus::Expanded) ? self.minY
				: (CGFloat)self.frame.size.height;
			if (fabs(currentY - targetY) > 0.5) {
				_layoutContentTop = currentY;
			} else {
				_layoutContentTop = baseMinY;
			}
		}
		_lastChildHeight = childHeight;
		_lastParentHeight = parentHeight;
		if (firstLayout) {
			_isInitialRender = NO;
			self.child.frame = CGRectOffset(self.child.frame, 0, self.maxY - self.child.frame.origin.y);
			if (_requestPending && !_initialMotionScheduled) {
				_initialMotionScheduled = YES;
				NSUInteger generation = _motionController.generation;
				__weak RNBottomSheet *weakSelf = self;
				dispatch_async(dispatch_get_main_queue(), ^{
					RNBottomSheet *sheet = weakSelf;
					if (!sheet || sheet->_motionController.generation != generation) return;
					sheet->_initialMotionScheduled = NO;
					if (sheet.child && sheet->_requestPending) {
						[sheet settleToStatus:sheet.finalStatus withFling:YES];
					}
				});
			}
		} else if (self.status == BottomSheetStatus::Collapsed) {
			self.child.frame = CGRectOffset(self.child.frame, 0, self.maxY - self.child.frame.origin.y);
		} else if (self.status == BottomSheetStatus::Expanded) {
			self.child.frame = CGRectOffset(self.child.frame, 0, self.minY - self.child.frame.origin.y);
			if (_keyboardBehavior == BottomSheetKeyboardBehavior::Lift && _keyboardInset > 0.0) {
				[self updateKeyboardOverlapForExpandedState];
			}
		} else if (self.status == BottomSheetStatus::Hidden) {
			self.child.frame = CGRectOffset(self.child.frame, 0, self.frame.size.height - self.child.frame.origin.y);
		} else if (self.status == BottomSheetStatus::Settling) {
			CGFloat targetTop = self.finalStatus == BottomSheetStatus::Collapsed ? self.maxY
				: self.finalStatus == BottomSheetStatus::Expanded ? self.minY
				: self.frame.size.height;
			// An unchanged layout must not finish the transition or publish its model endpoint.
			// If Fabric changes the geometry, continue from the last visible position.
			if (metricsChanged || offsetsChanged || fabs(self.child.frame.origin.y - targetTop) > 0.5) {
				CGFloat currentTop = isnan(_lastTop) ? self.child.frame.origin.y : _lastTop;
				[_motionController cancelWithChild:nil fallbackTop:currentTop];
				self.child.frame = CGRectOffset(self.child.frame, 0, currentTop - self.child.frame.origin.y);
				[self settleToStatus:self.finalStatus withFling:YES];
			} else {
				CALayer *presentation = self.child.layer.presentationLayer;
				CGFloat currentTop = presentation ? presentation.frame.origin.y : _lastTop;
				if (!isnan(currentTop)) [self dispatchOnSlide:currentTop syncFabric:NO forceSync:NO];
			}
			return;
		} else if (self.status == BottomSheetStatus::Dragging) {
			// Layout 中断了拖拽，恢复到最近一次的拖拽位置
			if (!isnan(_lastTop)) {
				CGFloat clampedTop = fmin(fmax(_lastTop, self.minY), self.maxY);
				self.child.frame = CGRectOffset(self.child.frame, 0, clampedTop - self.child.frame.origin.y);
			}
			[self dispatchOnSlide:self.child.frame.origin.y syncFabric:NO forceSync:NO];
			return;
		}
		[self dispatchOnSlide:self.child.frame.origin.y syncFabric:YES forceSync:YES];
	}
}

- (void)calculateOffset {
	CGFloat parentHeight = self.frame.size.height;
	CGFloat childHeight = self.child.frame.size.height;
	CGFloat activeLift = (_keyboardBehavior == BottomSheetKeyboardBehavior::Lift && _keyboardInset > 0.0)
		? _keyboardInset
		: 0.0;
	CGFloat effectiveBottom = fmax(0.0, parentHeight - activeLift);
	self.minY = fmax(0.0, effectiveBottom - childHeight);
	if (self.peekHeight > 0.0) {
		self.maxY = fmax(self.minY, effectiveBottom - self.peekHeight);
	} else {
		self.maxY = fmax(self.minY, parentHeight);
	}
}

- (void)handlePan:(UIPanGestureRecognizer *)pan {
	if (_cancellingGesture || !self.draggable || self.status == BottomSheetStatus::Settling) {
		return;
	}

	if (pan.state == UIGestureRecognizerStateBegan) {
		_sheetDraggedInCurrentGesture = NO;
	}

	CGFloat translationY = [pan translationInView:self.child].y;
	[pan setTranslation:CGPointZero inView:self.child];

	CGFloat top = self.child.frame.origin.y;
	BOOL hasTrackedScroll = _trackedScrollViews.count > 0;
	BOOL canScrollUp = [self canAnyTrackedScrollViewScrollUp];
	BOOL yieldTopOverscroll = [self shouldYieldTopOverscrollToDescendant];

	if (translationY > 0 && top < self.maxY && (!hasTrackedScroll || !canScrollUp) && !yieldTopOverscroll) {
		CGFloat nextY = fmin(top + translationY, self.maxY);
		if (fabs(nextY - top) > 0.01) {
			_sheetDraggedInCurrentGesture = YES;
			[self setStateInternal:BottomSheetStatus::Dragging];
			self.child.frame = CGRectOffset(self.child.frame, 0, nextY - top);
			[self dispatchOnSlide:self.child.frame.origin.y syncFabric:NO forceSync:NO];
		}
	}

	if (translationY < 0 && top > self.minY) {
		CGFloat nextY = fmax(top + translationY, self.minY);
		if (fabs(nextY - top) > 0.01) {
			_sheetDraggedInCurrentGesture = YES;
			[self setStateInternal:BottomSheetStatus::Dragging];
			self.child.frame = CGRectOffset(self.child.frame, 0, nextY - top);
			[self dispatchOnSlide:self.child.frame.origin.y syncFabric:NO forceSync:NO];
		}
	}

	if (pan.state == UIGestureRecognizerStateEnded || pan.state == UIGestureRecognizerStateCancelled) {
		BOOL dragged = _sheetDraggedInCurrentGesture;
		_sheetDraggedInCurrentGesture = NO;
		CGFloat currentTop = self.child.frame.origin.y;
		if (!dragged && (fabs(currentTop - self.minY) < 0.5 || fabs(currentTop - self.maxY) < 0.5)) {
			return;
		}
		CGFloat velocity = [pan velocityInView:self.child].y;
		if (velocity > 400) {
			if ((!hasTrackedScroll || !canScrollUp) && !yieldTopOverscroll) {
				[self settleToStatus:BottomSheetStatus::Collapsed withFling:YES];
			} else {
				[self settleToStatus:BottomSheetStatus::Expanded withFling:YES];
			}
		} else if (velocity < -400) {
			[self settleToStatus:BottomSheetStatus::Expanded withFling:YES];
		} else {
			if (fabs(currentTop - self.minY) > fabs(currentTop - self.maxY)) {
				[self settleToStatus:BottomSheetStatus::Collapsed withFling:YES];
			} else {
				[self settleToStatus:BottomSheetStatus::Expanded withFling:YES];
			}
		}
	}
}

- (void)observeValueForKeyPath:(NSString *)keyPath ofObject:(UIScrollView *)target change:(NSDictionary<NSKeyValueChangeKey,id> *)change context:(void *)context{
	if (_nextReturn) {
		_nextReturn = false;
		return;
	}

	if (![keyPath isEqualToString:@"contentOffset"]) {
		return;
	}

	CGFloat newY = [change[@"new"] CGPointValue].y;
	CGFloat oldY = [change[@"old"] CGPointValue].y;

	if (newY == oldY) {
		return;
	}

	CGFloat dy = oldY - newY;
	CGFloat minOffsetY = [self minContentOffsetYForScrollView:target];

	if (dy > 0) {
		if (target.contentOffset.y < minOffsetY && ![self shouldYieldTopOverscrollToDescendant]) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(target.contentOffset.x, minOffsetY);
		}
	}

	if (dy < 0) {
		if (self.child != nil && self.child.frame.origin.y > self.minY + 0.5) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(target.contentOffset.x, fmax(minOffsetY, oldY));
		}
	}
}

- (void)setDraggable:(BOOL)draggable {
	if (_draggable == draggable) return;
	_draggable = draggable;
	_cancellingGesture = YES;
	self.panGestureRecognizer.enabled = draggable;
	_cancellingGesture = NO;
	if (!draggable && self.status == BottomSheetStatus::Dragging) {
		[self settleToStatus:self.finalStatus withFling:YES];
	}
}

- (void)setPeekHeight:(CGFloat)peekHeight {
	_peekHeight = peekHeight;
	if (_isInitialRender) {
		return;
	}
	if (!CGRectEqualToRect(self.child.frame, CGRectZero)) {
		[self layoutChild];
	}
}

- (void)setStatus:(BottomSheetStatus)status {
	[self requestStatus:status requestId:_requestId];
}

- (void)requestStatus:(BottomSheetStatus)status requestId:(int32_t)requestId {
	BOOL sameTarget = self.finalStatus == status;
	if (sameTarget && _requestId == requestId && (_requestPending || self.status == status)) return;
	if (self.status == BottomSheetStatus::Dragging) {
		_cancellingGesture = YES;
		self.panGestureRecognizer.enabled = NO;
		self.panGestureRecognizer.enabled = self.draggable;
		_cancellingGesture = NO;
	}
	_requestId = requestId;
	_requestPending = YES;
	_eventSource = BottomSheetEventEmitter::OnStateChangedSource::Command;
	self.finalStatus = status;
	if (_isInitialRender || _initialMotionScheduled || !self.child) return;
	if (sameTarget && self.status == BottomSheetStatus::Settling) return;
	[self settleToStatus:status withFling:YES];
}

- (void)cancelMotion {
	_initialMotionScheduled = NO;
	_lastTop = [_motionController cancelWithChild:self.child fallbackTop:_lastTop];
}

- (void)settleToStatus:(BottomSheetStatus)status withFling:(BOOL)fling {
	if (!fling) {
		[self setStateInternal:status];
		[self layoutChild];
		return;
	}
	if (status == BottomSheetStatus::Collapsed) {
		[self settleToStatus:status top:self.maxY withFling:fling];
	} else if (status == BottomSheetStatus::Expanded) {
		[self settleToStatus:status top:self.minY withFling:fling];
	} else if (status == BottomSheetStatus::Hidden) {
		[self settleToStatus:status top:self.frame.size.height withFling:fling];
	}
}

- (void)settleToStatus:(BottomSheetStatus)status top:(CGFloat)top withFling:(BOOL)fling {
	self.finalStatus = status;
	__weak RNBottomSheet *weakSelf = self;
	[_motionController animateChild:self.child
	                          toTop:top
	                    onImmediate:^{
		                    RNBottomSheet *strongSelf = weakSelf;
		                    if (strongSelf == nil) return;
		                    [strongSelf dispatchOnSlide:top syncFabric:YES forceSync:YES];
		                    [strongSelf setStateInternal:status];
	                    }
	                        onStart:^{
		                        RNBottomSheet *strongSelf = weakSelf;
		                        if (strongSelf == nil) return;
		                        [strongSelf stopResidualDecelerationOnTrackedScrollViews];
		                        [strongSelf setStateInternal:BottomSheetStatus::Settling];
	                        }
	                        onFrame:^(CGFloat presentationTop) {
		                        RNBottomSheet *strongSelf = weakSelf;
		                        if (strongSelf == nil) return;
		                        [strongSelf dispatchOnSlide:presentationTop syncFabric:NO forceSync:NO];
	                        }
	                     onComplete:^{
		                     RNBottomSheet *strongSelf = weakSelf;
		                     if (strongSelf == nil) return;
		                     [strongSelf setStateInternal:status];
	                     }];
}

- (void)setStateInternal:(BottomSheetStatus)status {
	if (_status == status && !_requestPending) {
		return;
	}
	_status = status;
	if (status == BottomSheetStatus::Dragging) {
		_eventSource = BottomSheetEventEmitter::OnStateChangedSource::Gesture;
		_requestPending = NO;
	}

	if (status == BottomSheetStatus::Expanded) {
		[self dispatchOnSlide:self.minY syncFabric:YES forceSync:YES];
		if (_keyboardBehavior == BottomSheetKeyboardBehavior::Lift && _keyboardInset > 0.0) {
			[self updateKeyboardOverlapForExpandedState];
		} else if (_keyboardBehavior != BottomSheetKeyboardBehavior::Lift && self.window != nil) {
			[[NSNotificationCenter defaultCenter] postNotificationName:SDCXKeyboardCoordinationDidChangeNotification
			                                                    object:self];
		}
	}

	if (status == BottomSheetStatus::Hidden) {
		[_keyboardInsetManager resetWithClampOffset:YES];
		[self dispatchOnSlide:self.frame.size.height syncFabric:YES forceSync:YES];
	}

	if (status == BottomSheetStatus::Collapsed) {
		[self dispatchOnSlide:self.maxY syncFabric:YES forceSync:YES];
	}

	if (status == BottomSheetStatus::Collapsed ||
		status == BottomSheetStatus::Expanded ||
		status == BottomSheetStatus::Hidden) {

		self.finalStatus = status;
		_requestPending = NO;
		[self dispatchOnStateChanged:status];
	}
}

- (void)dispatchOnSlide:(CGFloat)top {
	BOOL shouldSync = self.status != BottomSheetStatus::Settling
		&& self.status != BottomSheetStatus::Dragging
		&& !_keyboardTransitioning;
	[self dispatchOnSlide:top syncFabric:shouldSync forceSync:NO];
}

- (void)dispatchOnSlide:(CGFloat)top syncFabric:(BOOL)syncFabric forceSync:(BOOL)forceSync {
	_lastTop = top;
	if (top < 0 || self.maxY == 0) {
		return;
	}
	if (syncFabric && !isnan(_layoutContentTop) && [self.child respondsToSelector:@selector(updateContentOffset:force:)]) {
		CGFloat offsetY = top - _layoutContentTop;
		[(id)self.child updateContentOffset:offsetY force:forceSync];
	}
	[self emitSlide:top];
}

- (void)emitSlide:(CGFloat)top {
	CGFloat distance = self.maxY - self.minY;
	CGFloat progress = 1;
	if (distance > 0.5) {
		progress = fmax(0, fmin((top - self.minY) * 1.0f / distance, 1));
	}
	BottomSheetEventEmitter::OnSlide payload = BottomSheetEventEmitter::OnSlide{
		.progress = static_cast<Float>(progress),
		.offset = static_cast<Float>(top),
		.expandedOffset = static_cast<Float>(self.minY),
		.collapsedOffset = static_cast<Float>(self.maxY)
	};
	RCTSendOffsetForNativeAnimations_DEPRECATED(self.tag, progress, top, self.minY, self.maxY);
	[self eventEmitter].onSlide(payload);
}

- (void)dispatchOnStateChanged:(BottomSheetStatus)status {
	BottomSheetEventEmitter::OnStateChanged payload = BottomSheetEventEmitter::OnStateChanged{
		.state = [self convertStatus:status],
		.requestId = _requestId,
		.source = _eventSource
	};
	RCTSendStateForNativeAnimations_DEPRECATED(self.tag, [self convertStatusToString:status]);
	[self eventEmitter].onStateChanged(payload);
}

- (BottomSheetEventEmitter::OnStateChangedState)convertStatus:(BottomSheetStatus)status {
	if (status == BottomSheetStatus::Expanded) {
		return BottomSheetEventEmitter::OnStateChangedState::Expanded;
	} else if (status == BottomSheetStatus::Hidden) {
		return BottomSheetEventEmitter::OnStateChangedState::Hidden;
	} else {
		return BottomSheetEventEmitter::OnStateChangedState::Collapsed;
	}
}

- (NSString *)convertStatusToString:(BottomSheetStatus)status {
	if (status == BottomSheetStatus::Expanded) {
		return @"expanded";
	} else if (status == BottomSheetStatus::Hidden) {
		return @"hidden";
	} else {
		return @"collapsed";
	}
}

- (void)cacheRootView {
	if (_reactRootView == nil) {
		_reactRootView = SDCXFindReactSurfaceView(self);
	}
}

- (void)cancelRootViewTouches {
	SDCXCancelReactSurfaceTouches(_reactRootView);
}

#pragma mark - SDCXScrollableComposite & SDCXDragPriorityContainer

- (BOOL)sdcx_canContainerDragInDirection:(NSInteger)direction {
	if (!self.draggable || self.child == nil || self.status == BottomSheetStatus::Hidden || self.status == BottomSheetStatus::Settling) {
		return NO;
	}
	CGFloat top = self.child.frame.origin.y;
	if (direction > 0) {
		return top > self.minY + 0.5;
	}
	if (direction < 0) {
		return top > self.minY + 0.5 && top < self.maxY - 0.5;
	}
	return NO;
}

- (nullable UIScrollView *)sdcx_activeScrollView {
	if (SDCXIsViewVisibleInViewport(self.child, self.target)) {
		return self.target;
	}
	return SDCXFindVisibleVerticalScrollView(self.child, self.child);
}

- (BOOL)sdcx_canScrollVertically:(NSInteger)direction {
	if ([self sdcx_canContainerDragInDirection:direction]) {
		return YES;
	}
	UIScrollView *active = [self sdcx_activeScrollView];
	if (active == nil) {
		return NO;
	}
	if (direction < 0) {
		return active.contentOffset.y > SDCXScrollViewMinOffsetY(active) + 0.5;
	}
	if (direction > 0) {
		return active.contentOffset.y < SDCXScrollViewMaxOffsetY(active) - 0.5;
	}
	return NO;
}

- (void)sdcx_scrollToTopAnimated:(BOOL)animated {
	if (self.child == nil) {
		return;
	}
	for (UIView *subview in self.child.subviews) {
		if (SDCXIsViewVisibleInViewport(self.child, subview) && SDCXViewScrollToTop(subview, animated)) {
			return;
		}
	}
	UIScrollView *active = [self sdcx_activeScrollView];
	if (active != nil) {
		CGPoint topOffset = CGPointMake(active.contentOffset.x, SDCXScrollViewMinOffsetY(active));
		[active setContentOffset:topOffset animated:animated];
	}
}

- (CGFloat)sdcx_ensureViewVisible:(UIView *)targetView extraBottom:(CGFloat)extraBottom animated:(BOOL)animated {
	if (targetView == nil || self.child == nil || ![targetView isDescendantOfView:self.child]) {
		return 0.0;
	}
	return SDCXEnsureViewVisibleInContainer(self, targetView, extraBottom, animated);
}

- (void)updateKeyboardOverlapForExpandedState {
	if (_keyboardBehavior != BottomSheetKeyboardBehavior::Lift
		|| self.status != BottomSheetStatus::Expanded
		|| self.child == nil
		|| self.bounds.size.height <= 0.0
		|| self.child.bounds.size.height <= 0.0) {
		return;
	}
	CGFloat effectiveBottom = fmax(0.0, self.frame.size.height - _keyboardInset);
	CGFloat overlap = fmax(0.0, (self.child.frame.origin.y + self.child.frame.size.height) - effectiveBottom);
	if (_keyboardInset > 0.0 && overlap > 0.5) {
		UIView *focusView = _keyboardFocusView;
		if (focusView != nil && (focusView.window == nil || ![focusView isDescendantOfView:self.child])) {
			focusView = nil;
		}
		UIScrollView *focusScrollView = SDCXFindVerticalScrollViewAncestor(focusView, self);
		UIScrollView *tracked = _keyboardInsetManager.trackedScrollView;
		if (focusScrollView == nil && tracked != nil && [tracked isDescendantOfView:self.child]) {
			focusScrollView = tracked;
		}
		CGFloat desiredInset = overlap + _keyboardExtraHeight;
		[_keyboardInsetManager applyDesiredBottomInset:desiredInset toScrollView:focusScrollView clampOffset:NO];
		if (focusView != nil) {
			[self sdcx_ensureViewVisible:focusView extraBottom:desiredInset animated:NO];
		}
	} else {
		[_keyboardInsetManager resetWithClampOffset:!_keyboardTransitioning];
	}
}

#pragma mark - SDCXKeyboardInsetHost

- (BOOL)sdcx_acceptsKeyboardInset {
	return _keyboardBehavior == BottomSheetKeyboardBehavior::Lift;
}

- (CGFloat)sdcx_settledVerticalOffsetDelta {
	if (self.child == nil || self.bounds.size.height <= 0.0) {
		return 0.0;
	}
	if (self.status != BottomSheetStatus::Settling && !_requestPending) {
		return 0.0;
	}
	CGFloat currentTop = self.child.frame.origin.y;
	CGFloat targetTop = self.finalStatus == BottomSheetStatus::Expanded ? self.minY
		: (self.finalStatus == BottomSheetStatus::Collapsed ? self.maxY : self.frame.size.height);
	return targetTop - currentTop;
}

- (void)sdcx_applyKeyboardInset:(CGFloat)inset
                 keyboardHeight:(CGFloat)keyboardHeight
                    extraHeight:(CGFloat)extraHeight
                      focusView:(nullable UIView *)focusView
                  transitioning:(BOOL)transitioning {
	if (_keyboardBehavior != BottomSheetKeyboardBehavior::Lift) {
		return;
	}
	CGFloat clampedInset = fmax(0.0, inset);
	_keyboardInset = clampedInset;
	_keyboardExtraHeight = fmax(0.0, extraHeight);
	_keyboardTransitioning = transitioning;
	if (focusView != nil) {
		_keyboardFocusView = focusView;
	} else if (clampedInset <= 0.0 && !transitioning) {
		_keyboardFocusView = nil;
		_keyboardExtraHeight = 0.0;
	}
	if (self.child == nil || self.bounds.size.height <= 0.0 || self.child.bounds.size.height <= 0.0) {
		return;
	}
	[self calculateOffset];

	if (self.status == BottomSheetStatus::Expanded) {
		CGFloat targetTop = self.minY;
		if (fabs(self.child.frame.origin.y - targetTop) > 0.01) {
			self.child.frame = CGRectOffset(self.child.frame, 0, targetTop - self.child.frame.origin.y);
		}
		[self dispatchOnSlide:targetTop syncFabric:!transitioning forceSync:!transitioning];
		[self updateKeyboardOverlapForExpandedState];
	} else if (self.status == BottomSheetStatus::Collapsed && self.peekHeight > 0.0) {
		if (clampedInset <= 0.0) {
			[_keyboardInsetManager resetWithClampOffset:!transitioning];
		}
		CGFloat targetTop = self.maxY;
		if (fabs(self.child.frame.origin.y - targetTop) > 0.01) {
			self.child.frame = CGRectOffset(self.child.frame, 0, targetTop - self.child.frame.origin.y);
		}
		[self dispatchOnSlide:targetTop syncFabric:!transitioning forceSync:!transitioning];
	} else if (self.status == BottomSheetStatus::Settling) {
		if (clampedInset <= 0.0) {
			[_keyboardInsetManager resetWithClampOffset:!transitioning];
		}
		if (self.finalStatus == BottomSheetStatus::Expanded
			|| (self.finalStatus == BottomSheetStatus::Collapsed && self.peekHeight > 0.0)) {
			[self settleToStatus:self.finalStatus withFling:YES];
		}
	} else if (clampedInset <= 0.0) {
		[_keyboardInsetManager resetWithClampOffset:!transitioning];
	}
}

@end
