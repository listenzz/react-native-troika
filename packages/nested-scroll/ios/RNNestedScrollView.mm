#import "RNNestedScrollView.h"
#import "RNNestedScrollViewHeader.h"
#import <SDCXCoordination/SDCXScrollCoordination.h>

#import <react/renderer/components/nestedscrollview/NestedScrollViewComponentDescriptor.h>
#import <react/renderer/components/nestedscrollview/EventEmitters.h>
#import <react/renderer/components/nestedscrollview/Props.h>
#import <react/renderer/components/nestedscrollview/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>
#import <React/RCTLog.h>
#import <React/RCTSurfaceView.h>

#define FLOAT_EPSILON 0.01

BOOL eq(float a, float b) {
	return fabs(a - b) < FLOAT_EPSILON;
}

BOOL gt(float a, float b) {
	return (a - b) > FLOAT_EPSILON;
}

BOOL lt(float a, float b) {
	return (b - a) > FLOAT_EPSILON;
}

#pragma mark - RNMainScrollView

using namespace facebook::react;

static void *const kTargetContentOffsetContext = (void *)&kTargetContentOffsetContext;

@interface UIScrollView (RNMainScrollSuperGestureDelegate) <UIGestureRecognizerDelegate>
@end

@class RNMainScrollView;

@protocol RNMainScrollViewDelegate <UIScrollViewDelegate>
- (void)mainScrollView:(RNMainScrollView *)mainScrollView
				target:(UIScrollView *)target
didChangeContentOffset:(CGPoint)newOffset
			fromOffset:(CGPoint)oldOffset;
@end

@interface RNMainScrollView : UIScrollView <UIGestureRecognizerDelegate>

@property(nonatomic, strong, nullable) UIView *scrollingChild;
@property(nonatomic, weak, nullable) UIView *scrollingHeader;

- (nullable UIScrollView *)activeTargetScrollView;
- (void)bindTargetScrollView:(nullable UIScrollView *)scrollView;
- (void)recordScrollEventHitView:(nullable UIView *)hitView;

@end

@implementation RNMainScrollView {
	UIScrollView *_target;
	__weak UIView *_reactRootView;
	__weak UIView *_scrollEventHitView;
	BOOL _targetBouncesOverridden;
	BOOL _targetOriginalBounces;
	BOOL _targetTransfersVerticalScrollingToParent;
}

- (void)dealloc {
	[self bindTargetScrollView:nil];
}

- (nullable UIScrollView *)activeTargetScrollView {
	if (_target != nil && (_target.window == nil || self.scrollingChild == nil || ![_target isDescendantOfView:self.scrollingChild])) {
		[self bindTargetScrollView:nil];
	}
	return _target;
}

- (void)syncTargetBounces:(UIScrollView *)target {
	if (self.bounces) {
		if (!_targetBouncesOverridden) {
			_targetOriginalBounces = target.bounces;
			_targetBouncesOverridden = YES;
		} else if (target.bounces) {
			_targetOriginalBounces = YES;
		}
		target.bounces = NO;
	} else if (_targetBouncesOverridden) {
		target.bounces = _targetOriginalBounces;
		_targetBouncesOverridden = NO;
	}
}

- (void)setBounces:(BOOL)bounces {
	[super setBounces:bounces];
	UIScrollView *target = [self activeTargetScrollView];
	if (target) {
		[self syncTargetBounces:target];
	}
}

- (void)bindTargetScrollView:(nullable UIScrollView *)scrollView {
	if (_target == scrollView) {
		if (scrollView) {
			[self syncTargetBounces:scrollView];
		}
		return;
	}
	if (_target) {
		[_target removeObserver:self forKeyPath:@"contentOffset" context:kTargetContentOffsetContext];
		BOOL canRestoreTargetProperties = _target.window == nil
			|| (self.scrollingChild != nil && [_target isDescendantOfView:self.scrollingChild]);
		if (canRestoreTargetProperties) {
			if (_targetBouncesOverridden) {
				_target.bounces = _targetOriginalBounces;
			}
			if (@available(iOS 17.4, *)) {
				_target.transfersVerticalScrollingToParent = _targetTransfersVerticalScrollingToParent;
			}
		}
		_targetBouncesOverridden = NO;
	}
	_target = scrollView;
	if (_target) {
		[self syncTargetBounces:_target];
		if (@available(iOS 17.4, *)) {
			_targetTransfersVerticalScrollingToParent = _target.transfersVerticalScrollingToParent;
			// This coordinator already hands offsets between the two scroll views.
			// UIKit's additional boundary transfer would bypass the inner top bounce
			// and send a fresh pull-down to the non-bouncing outer scroll view.
			_target.transfersVerticalScrollingToParent = NO;
		}
		[_target addObserver:self
		          forKeyPath:@"contentOffset"
		             options:NSKeyValueObservingOptionNew | NSKeyValueObservingOptionOld
		             context:kTargetContentOffsetContext];
	}
}

- (void)recordScrollEventHitView:(nullable UIView *)hitView {
	_scrollEventHitView = hitView;
}

- (void)observeValueForKeyPath:(NSString *)keyPath
                      ofObject:(id)object
                        change:(NSDictionary<NSKeyValueChangeKey, id> *)change
                       context:(void *)context {
	if (context != kTargetContentOffsetContext) {
		[super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
		return;
	}
	if (object != [self activeTargetScrollView]) {
		return;
	}
	id<RNMainScrollViewDelegate> delegate = (id<RNMainScrollViewDelegate>)self.delegate;
	if ([delegate respondsToSelector:@selector(mainScrollView:target:didChangeContentOffset:fromOffset:)]) {
		CGPoint newOffset = [change[NSKeyValueChangeNewKey] CGPointValue];
		CGPoint oldOffset = [change[NSKeyValueChangeOldKey] CGPointValue];
		[delegate mainScrollView:self target:(UIScrollView *)object didChangeContentOffset:newOffset fromOffset:oldOffset];
	}
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	if (gestureRecognizer == self.panGestureRecognizer) {
		UIScrollView *target = [self activeTargetScrollView];
		if (otherGestureRecognizer == target.panGestureRecognizer) {
			return YES;
		}
		UIView *otherView = otherGestureRecognizer.view;
		if (target != nil
			&& otherView != nil
			&& self.scrollingChild != nil
			&& [otherView isDescendantOfView:self.scrollingChild]
			&& ([target isDescendantOfView:otherView] || [otherView isDescendantOfView:target])
			&& ![otherGestureRecognizer isKindOfClass:[UIScreenEdgePanGestureRecognizer class]]
			&& ![otherGestureRecognizer isKindOfClass:[UITapGestureRecognizer class]]
			&& ![otherGestureRecognizer isKindOfClass:[UILongPressGestureRecognizer class]]
			&& ![otherGestureRecognizer isKindOfClass:[UISwipeGestureRecognizer class]]
			&& ![otherGestureRecognizer isKindOfClass:[UIPinchGestureRecognizer class]]
			&& ![otherGestureRecognizer isKindOfClass:[UIRotationGestureRecognizer class]]) {
			if ([otherView isKindOfClass:[UIScrollView class]] && [self isHorizontal:(UIScrollView *)otherView]) {
				return NO;
			}
			if (SDCXViewGestureClaimPolicy(otherView) == SDCXGestureClaimPolicyExclusiveVertical) {
				return NO;
			}
			return YES;
		}
	}
	return NO;
}

- (BOOL)touchesShouldCancelInContentView:(UIView *)view {
	// Header buttons (including horizontal carousels) must also yield to an
	// outer vertical drag. Taps still follow their normal control behavior.
	UIScrollView *target = [self activeTargetScrollView];
	BOOL inHeader = self.scrollingHeader && [view isDescendantOfView:self.scrollingHeader];
	BOOL inList = target && [view isDescendantOfView:target];
	if (inHeader || inList) {
		return YES;
	}
	return [super touchesShouldCancelInContentView:view];
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gestureRecognizer {
	if (gestureRecognizer == self.panGestureRecognizer) {
		if ([super gestureRecognizerShouldBegin:gestureRecognizer]) {
			[self cacheRootView];
			[self cancelRootViewTouches];
			return YES;
		}
		return NO;
	}
	return [super gestureRecognizerShouldBegin:gestureRecognizer];
}

- (nullable UIScrollView *)verticalScrollViewForView:(nullable UIView *)view {
	UIView *cursor = view;
	while (cursor != nil && [cursor isDescendantOfView:self.scrollingChild]) {
		if (SDCXViewGestureClaimPolicy(cursor) == SDCXGestureClaimPolicyExclusiveVertical) {
			return nil;
		}
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (![self isHorizontal:scrollView]) {
				return scrollView;
			}
		}
		cursor = cursor.superview;
	}
	return nil;
}

- (BOOL)preparePanGestureForHitView:(nullable UIView *)hitView shouldBind:(BOOL)shouldBind {
	if (hitView == nil) {
		return YES;
	}
	UIView *container = self.superview ?: self;
	if (![hitView isDescendantOfView:container]) {
		return YES;
	}
	if ([hitView isDescendantOfView:self] && SDCXIsTouchInsideExclusiveVertical(self, hitView)) {
		return NO;
	}
	if (shouldBind) {
		[self bindTargetScrollView:[self verticalScrollViewForView:hitView]];
	}
	return YES;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceiveEvent:(UIEvent *)event API_AVAILABLE(ios(13.4)) {
	BOOL shouldReceive = YES;
	if ([[UIScrollView class] instancesRespondToSelector:_cmd]) {
		shouldReceive = [super gestureRecognizer:gestureRecognizer shouldReceiveEvent:event];
	}
	if (!shouldReceive || gestureRecognizer != self.panGestureRecognizer || event.type != UIEventTypeScroll) {
		return shouldReceive;
	}
	BOOL shouldBind = gestureRecognizer.state == UIGestureRecognizerStatePossible;
	return [self preparePanGestureForHitView:_scrollEventHitView shouldBind:shouldBind];
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceiveTouch:(UITouch *)touch {
	if (gestureRecognizer != self.panGestureRecognizer) {
		return YES;
	}

	_scrollEventHitView = nil;
	return [self preparePanGestureForHitView:touch.view shouldBind:YES];
}

- (void)willMoveToSuperview:(UIView *)superview {
	[super willMoveToSuperview:superview];
	if (superview == nil) {
		_scrollEventHitView = nil;
		[self bindTargetScrollView:nil];
	}
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	if (self.window) {
		[self cacheRootView];
	} else {
		_reactRootView = nil;
		_scrollEventHitView = nil;
		[self bindTargetScrollView:nil];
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

- (BOOL)isHorizontal:(UIScrollView *)scrollView {
	return SDCXScrollViewIsHorizontalOnly(scrollView) || scrollView.contentSize.width > self.frame.size.width;
}

@end

#pragma mark - RNNestedScrollView

@interface RNNestedScrollView () <RNMainScrollViewDelegate, RCTNestedScrollViewViewProtocol, SDCXScrollableComposite, SDCXOverscrollObserver>

@property(nonatomic, strong) RNMainScrollView *main;
@property(nonatomic, strong) RNNestedScrollViewHeader *header;

@property(nonatomic, assign) CGFloat lastOffsetY;
@property(nonatomic, assign) BOOL nextReturn;

@end

@implementation RNNestedScrollView {
	NestedScrollViewShadowNode::ConcreteState::Shared _state;
	CGFloat _contentHeight;
	SDCXOverscrollOwnership _ancestorOverscrollOwnership;
	BOOL _ancestorOverscrollHandledExternally;
	BOOL _scrollingToTop;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<NestedScrollViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const NestedScrollViewProps>();
		_props = defaultProps;
		_main = [[RNMainScrollView alloc] initWithFrame:CGRectZero];
		_main.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
		_main.delegate = self;
		_main.showsVerticalScrollIndicator = NO;
		_main.showsHorizontalScrollIndicator = NO;
		_main.scrollsToTop = NO;
		_main.delaysContentTouches = NO;
		_main.bounces = NO;
		if (@available(iOS 11.0, *)) {
			_main.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
		}
		if (@available(iOS 26.0, *)) {
			_main.topEdgeEffect.hidden = YES;
		}
		[self addSubview:_main];
		_contentHeight = 0;
	}
	return self;
}

- (void)dealloc {
	_main.delegate = nil;
	[_main bindTargetScrollView:nil];
	RCTLogInfo(@"RNNestedScrollView dealloc");
}

- (void)updateState:(const facebook::react::State::Shared &)state oldState:(const facebook::react::State::Shared &)oldState {
	_state = std::static_pointer_cast<NestedScrollViewShadowNode::ConcreteState const>(state);
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	const auto &oldViewProps = static_cast<const NestedScrollViewProps &>(*_props);
	const auto &newViewProps = static_cast<const NestedScrollViewProps &>(*props);
	
	// `bounces`
	if (newViewProps.bounces != oldViewProps.bounces) {
		self.bounces = newViewProps.bounces;
	}
	
	[super updateProps:props oldProps:oldProps];
}

- (void)setBounces:(BOOL)bounces {
	self.main.bounces = bounces;
}

- (void)didMoveToSuperview {
	[super didMoveToSuperview];
	[self refreshAncestorOverscrollOwnership];
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	[self refreshAncestorOverscrollOwnership];
}

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	RCTNestedScrollViewHandleCommand(self, commandName, args);
}

- (void)scrollToTop:(BOOL)animated {
	[self sdcx_scrollToTopAnimated:animated];
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	UIView *hitView = [super hitTest:point withEvent:event];
	if (@available(iOS 13.4, *)) {
		if (event != nil && event.type == UIEventTypeScroll && hitView != nil) {
			[_main recordScrollEventHitView:hitView];
		}
	}
	return hitView;
}

- (UIView *)betterHitTest:(CGPoint)point withEvent:(UIEvent *)event {
	if (!self.userInteractionEnabled || self.hidden || self.alpha < 0.01) {
		return nil;
	}

	BOOL isPointInside = [self pointInside:point withEvent:event];

	BOOL clipsToBounds = _main.clipsToBounds;
	clipsToBounds = clipsToBounds || _layoutMetrics.overflowInset == EdgeInsets{};

	if (clipsToBounds && !isPointInside) {
		return nil;
	}

	for (UIView *subview in [_main.subviews reverseObjectEnumerator]) {
		UIView *hitView = [subview hitTest:[subview convertPoint:point fromView:self] withEvent:event];
		if (hitView) {
			return hitView;
		}
	}

	return isPointInside ? self : nil;
}

- (CGFloat)headerScrollRange {
	return [self.header maxScrollRange];
}

- (void)refreshAncestorOverscrollOwnership {
	BOOL handledExternally = NO;
	_ancestorOverscrollOwnership = SDCXFindAncestorOverscrollOwnership(self, &handledExternally);
	_ancestorOverscrollHandledExternally = handledExternally;

	if (![self allowsMainBottomOverscroll] && gt(self.main.contentOffset.y, [self headerScrollRange])) {
		self.main.contentOffset = CGPointMake(0, [self headerScrollRange]);
		_lastOffsetY = self.main.contentOffset.y;
		[self _updateStateWithContentOffset];
	}
}

- (BOOL)allowsMainTopOverscroll {
	if (_ancestorOverscrollHandledExternally) {
		return NO;
	}
	return self.main.bounces || ((_ancestorOverscrollOwnership & SDCXOverscrollOwnershipTop) != 0);
}

- (BOOL)allowsMainBottomOverscroll {
	if (_ancestorOverscrollHandledExternally) {
		return NO;
	}
	return (_ancestorOverscrollOwnership & SDCXOverscrollOwnershipBottom) != 0;
}

- (void)scrollViewWillBeginDragging:(UIScrollView *)scrollView {
	_scrollingToTop = NO;
	[self refreshAncestorOverscrollOwnership];
}

- (void)scrollViewDidEndScrollingAnimation:(UIScrollView *)scrollView {
	_scrollingToTop = NO;
	_lastOffsetY = scrollView.contentOffset.y;
	[self _updateStateWithContentOffset];
}

// main scrollView
- (void)scrollViewDidScroll:(UIScrollView *)main {
	CGFloat newOffset = main.contentOffset.y;
	if (_scrollingToTop) {
		if (!gt(newOffset, -main.contentInset.top)) {
			_scrollingToTop = NO;
		}
		_lastOffsetY = newOffset;
		[self _updateStateWithContentOffset];
		return;
	}

	CGFloat dy = _lastOffsetY - newOffset;
	BOOL allowsTopOverscroll = [self allowsMainTopOverscroll];
	BOOL allowsBottomOverscroll = [self allowsMainBottomOverscroll];
	
	UIScrollView *target = [self.main activeTargetScrollView];
	if (target == nil) {
		if (dy < 0 && !allowsBottomOverscroll && gt(newOffset, [self headerScrollRange])) {
			main.contentOffset = CGPointMake(0, self.headerScrollRange);
		} else if (dy > 0 && !allowsTopOverscroll && lt(newOffset, 0)) {
			main.contentOffset = CGPointMake(0, 0);
		}
		_lastOffsetY = main.contentOffset.y;
		[self _updateStateWithContentOffset];
		return;
	}

	CGFloat targetMaxY = fmax(0, target.contentSize.height - target.frame.size.height);
	
	// 向下，main 下拉刷新
	if (dy > 0 && target.contentOffset.y < 0) {
		if (!allowsTopOverscroll && lt(newOffset, 0)) {
			main.contentOffset = CGPointMake(0, 0);
		}
		_lastOffsetY = main.contentOffset.y;
		[self _updateStateWithContentOffset];
		return;
	}
	
	// 向下，main 上拉加载释放
	if (dy > 0 && gt(_lastOffsetY, [self headerScrollRange])) {
		main.contentOffset = CGPointMake(0, fmax(newOffset, self.headerScrollRange));
		_lastOffsetY = main.contentOffset.y;
		[self _updateStateWithContentOffset];
		return;
	}
	
	// 向下，target 可向下，main 保持不变
	if (dy > 0 && target.contentOffset.y > 0) {
		main.contentOffset = CGPointMake(0, _lastOffsetY);
		return;
	}

	if (dy > 0 && !allowsTopOverscroll && lt(newOffset, 0)) {
		main.contentOffset = CGPointMake(0, 0);
		_lastOffsetY = main.contentOffset.y;
		[self _updateStateWithContentOffset];
		return;
	}
	
	// 向上，target 优先取消下拉刷新，main 保持不变
	if (dy < 0 && target.contentOffset.y < 0) {
		main.contentOffset = CGPointMake(0, _lastOffsetY);
		return;
	}
	
	// 向上，target 可向上，main 保持 sticky
	if (dy < 0 && gt(newOffset, [self headerScrollRange]) && (!allowsBottomOverscroll || lt(target.contentOffset.y, targetMaxY))) {
		main.contentOffset = CGPointMake(0, self.headerScrollRange);
		_lastOffsetY = main.contentOffset.y;
		[self _updateStateWithContentOffset];
		return;
	}
	
	_lastOffsetY = newOffset;
	[self _updateStateWithContentOffset];
}

- (void)_updateStateWithContentOffset {
	if (!_state) {
		return;
	}

	// 获取当前的滚动偏移量
	auto contentOffset = RCTPointFromCGPoint(_main.contentOffset);

	// 调用 C++ State 的 updateState 方法
	_state -> updateState(
	[contentOffset](const NestedScrollViewShadowNode::ConcreteState::Data &oldData) -> NestedScrollViewShadowNode::ConcreteState::SharedData {
		// 如果偏移量没变，则不更新
		if (oldData.contentOffsetY == contentOffset.y) {
			return nullptr;
		}
		auto newData = oldData;
		newData.contentOffsetY = contentOffset.y;
		return std::make_shared<const NestedScrollViewShadowNode::ConcreteState::Data>(newData);
	});
}

// target scrollView
- (void)mainScrollView:(RNMainScrollView *)mainScrollView
				target:(UIScrollView *)target
didChangeContentOffset:(CGPoint)newOffset
			fromOffset:(CGPoint)oldOffset {
	if (_nextReturn || _scrollingToTop) {
		_nextReturn = false;
		return;
	}
	
	UIScrollView *main = self.main;
	CGFloat newY = newOffset.y;
	CGFloat oldY = oldOffset.y;
	CGFloat dy = oldY - newY;
	CGFloat targetMaxY = fmax(0, target.contentSize.height - target.frame.size.height);
	BOOL allowsTopOverscroll = [self allowsMainTopOverscroll];
	BOOL allowsBottomOverscroll = [self allowsMainBottomOverscroll];
	
	// 向上
	if (dy < 0) {
		// main 可向上，target 归位
		if (lt(main.contentOffset.y, self.headerScrollRange) && target.contentOffset.y > 0) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(0, fmax(0, oldY));
			return;
		}
		
		if (allowsBottomOverscroll && main.bounces && gt(main.contentOffset.y, self.headerScrollRange) && gt(target.contentOffset.y, targetMaxY)) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(0, targetMaxY);
			return;
		}
	}
	
	//向下
	if (dy > 0) {
		// main 可向下，target 归位
		if ((main.contentOffset.y > 0 || allowsTopOverscroll) && target.contentOffset.y < 0) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(0, 0);
			return;
		}
		
		if (allowsBottomOverscroll && main.bounces && gt(main.contentOffset.y, self.headerScrollRange) && gt(oldY, targetMaxY)) {
			_nextReturn = true;
			target.contentOffset = CGPointMake(0, oldY);
		}
	}
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	if ([childComponentView isKindOfClass:[RNNestedScrollViewHeader class]]) {
		self.header = (RNNestedScrollViewHeader *)childComponentView;
		self.main.scrollingHeader = childComponentView;
	} else {
		self.main.scrollingChild = childComponentView;
	}
	
	[self.main addSubview:childComponentView];
	[self updateContentSizeIfNeeded];
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	if (self.header == childComponentView) {
		self.header = nil;
	}
	if (self.main.scrollingHeader == childComponentView) {
		self.main.scrollingHeader = nil;
	}
	if (self.main.scrollingChild == childComponentView) {
		[self.main bindTargetScrollView:nil];
		[self.main recordScrollEventHitView:nil];
		self.main.scrollingChild = nil;
	}
	[childComponentView removeFromSuperview];
}

- (void)setClipsToBounds:(BOOL)clipsToBounds {
	super.clipsToBounds = clipsToBounds;
	_main.clipsToBounds = clipsToBounds;
}

- (void)layoutSubviews {
	[super layoutSubviews];
	[self updateContentSizeIfNeeded];
}

- (void)updateContentSizeIfNeeded {
	CGSize contentSize = CGSizeMake(self.frame.size.width, self.frame.size.height + [self headerScrollRange]);
	if (_CGSizeValid(contentSize) && !CGSizeEqualToSize(_main.contentSize, contentSize)) {
		_main.contentSize = contentSize;
	}
	
	if (!_state) {
		return;
	}
	
	CGFloat contentHeight = self.frame.size.height - (self.header.frame.size.height -  [self headerScrollRange]);
	if (eq(_contentHeight, contentHeight) || contentHeight == 0) {
		return;
	}
	_contentHeight = contentHeight;
	
	_state->updateState(
		  [=](NestedScrollViewShadowNode::ConcreteState::Data const &oldData)
			  -> NestedScrollViewShadowNode::ConcreteState::SharedData {
			auto newData = oldData;
			newData.contentHeight = contentHeight;
			return std::make_shared<NestedScrollViewShadowNode::ConcreteState::Data const>(newData);
		  });
}

static BOOL _CGSizeValid(CGSize size) {
	return size.width > 0 && size.height > 0;
}

#pragma mark - SDCXScrollableComposite & SDCXOverscrollObserver

- (void)sdcx_ancestorOverscrollOwnershipDidChange {
	[self refreshAncestorOverscrollOwnership];
}

- (nullable UIScrollView *)sdcx_activeScrollView {
	UIScrollView *target = [self.main activeTargetScrollView];
	if (SDCXIsViewVisibleInViewport(self, target)) {
		return target;
	}
	return SDCXFindVisibleVerticalScrollView(self, self.main.scrollingChild);
}

- (BOOL)sdcx_canScrollVertically:(NSInteger)direction {
	UIScrollView *active = [self sdcx_activeScrollView];
	if (direction < 0) {
		if (gt(self.main.contentOffset.y, 0)) {
			return YES;
		}
		return active != nil && gt(active.contentOffset.y, SDCXScrollViewMinOffsetY(active));
	}
	if (direction > 0) {
		if (lt(self.main.contentOffset.y, [self headerScrollRange])) {
			return YES;
		}
		if (active == nil) {
			return NO;
		}
		return lt(active.contentOffset.y, SDCXScrollViewMaxOffsetY(active));
	}
	return NO;
}

- (BOOL)sdcx_isContentFillViewport {
	if (gt([self headerScrollRange], 0)) {
		return YES;
	}
	UIScrollView *active = [self sdcx_activeScrollView];
	if (!active) {
		return NO;
	}
	UIEdgeInsets activeInsets = SDCXScrollViewEffectiveInset(active);
	CGFloat totalHeight = activeInsets.top + active.contentSize.height + activeInsets.bottom;
	return !lt(totalHeight, active.bounds.size.height);
}

- (void)sdcx_scrollToTopAnimated:(BOOL)animated {
	UIScrollView *active = [self sdcx_activeScrollView];
	CGFloat mainTopY = SDCXScrollViewMinOffsetY(self.main);
	CGFloat activeTopY = active != nil ? SDCXScrollViewMinOffsetY(active) : 0.0;
	BOOL mainNeedsScroll = gt(self.main.contentOffset.y, mainTopY);

	if (animated) {
		_scrollingToTop = mainNeedsScroll;
		if (active != nil) {
			CGPoint activeTop = CGPointMake(active.contentOffset.x, activeTopY);
			[active setContentOffset:activeTop animated:YES];
		}
		if (mainNeedsScroll) {
			[self.main setContentOffset:CGPointMake(0, mainTopY) animated:YES];
		}
		return;
	}

	_scrollingToTop = YES;
	if (active != nil) {
		CGPoint activeTop = CGPointMake(active.contentOffset.x, activeTopY);
		[active setContentOffset:activeTop animated:NO];
	}
	[self.main setContentOffset:CGPointMake(0, mainTopY) animated:NO];
	_scrollingToTop = NO;
	_lastOffsetY = self.main.contentOffset.y;
	[self _updateStateWithContentOffset];
}

- (CGFloat)sdcx_ensureViewVisible:(UIView *)targetView extraBottom:(CGFloat)extraBottom animated:(BOOL)animated {
	if (targetView == nil || ![targetView isDescendantOfView:self]) {
		return 0.0;
	}
	CGRect targetInSelf = [targetView convertRect:targetView.bounds toView:self];
	CGFloat needed = CGRectGetMaxY(targetInSelf) + extraBottom - CGRectGetHeight(self.bounds);
	if (needed <= 0.5) {
		return 0.0;
	}

	CGFloat totalMoved = 0.0;
	CGFloat headerRange = [self headerScrollRange];
	CGFloat availableMain = fmax(0.0, headerRange - self.main.contentOffset.y);
	CGFloat mainDelta = fmin(needed, availableMain);
	if (mainDelta > 0.5) {
		_scrollingToTop = YES;
		CGPoint nextMainOffset = CGPointMake(self.main.contentOffset.x, self.main.contentOffset.y + mainDelta);
		[self.main setContentOffset:nextMainOffset animated:animated];
		if (!animated) {
			_scrollingToTop = NO;
			_lastOffsetY = self.main.contentOffset.y;
			[self _updateStateWithContentOffset];
		}
		totalMoved += mainDelta;
	}

	CGFloat remaining = needed - totalMoved;
	if (remaining > 0.5 && self.main.scrollingChild != nil) {
		UIView *coordinator = SDCXFindOutermostEnsureVisibleAncestor(targetView, self);
		if (coordinator != nil) {
			BOOL childHandled = NO;
			CGFloat childMoved = SDCXViewEnsureVisible(coordinator, targetView, extraBottom, animated, &childHandled);
			if (childHandled) {
				totalMoved += childMoved;
				return totalMoved;
			}
		}
		UIScrollView *scrollView = SDCXFindVerticalScrollViewAncestor(targetView, self.main);
		if (scrollView != nil) {
			CGFloat availableInner = fmax(0.0, SDCXScrollViewMaxOffsetY(scrollView) - scrollView.contentOffset.y);
			CGFloat innerDelta = fmin(remaining, availableInner);
			if (innerDelta > 0.5) {
				CGPoint nextInnerOffset = CGPointMake(scrollView.contentOffset.x, scrollView.contentOffset.y + innerDelta);
				[scrollView setContentOffset:nextInnerOffset animated:animated];
				totalMoved += innerDelta;
			}
		}
	}
	return totalMoved;
}

@end
