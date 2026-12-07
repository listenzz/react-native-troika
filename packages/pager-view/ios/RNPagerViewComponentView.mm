#import "RNPagerViewComponentView.h"
#import "RNPagerScrollView.h"
#import "Event/RNPageScrollEvent.h"
#import "Event/RNPageSelectedEvent.h"
#import "Event/RNPageScrollStateChangedEvent.h"

#import <SDCXCoordination/SDCXScrollCoordination.h>

#import <react/renderer/components/sdcxpagerview/ComponentDescriptors.h>
#import <react/renderer/components/sdcxpagerview/EventEmitters.h>
#import <react/renderer/components/sdcxpagerview/Props.h>
#import <react/renderer/components/sdcxpagerview/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>

#include <cmath>

using namespace facebook::react;

typedef NS_ENUM(NSInteger, RNPagerScrollState) {
	RNPagerScrollStateIdle = 0,
	RNPagerScrollStateDragging = 1,
	RNPagerScrollStateSettling = 2,
};

typedef NS_ENUM(NSInteger, RNPagerOverScrollMode) {
	RNPagerOverScrollModeAuto = 0,
	RNPagerOverScrollModeAlways = 1,
	RNPagerOverScrollModeNever = 2,
};

static void RNSendPageScrollForNativeAnimations_DEPRECATED(NSInteger tag, NSInteger position, CGFloat offset) {
	RNPageScrollEvent *event = [[RNPageScrollEvent alloc] initWithViewTag:@(tag) position:position offset:offset];
	NSDictionary *userInfo = @{@"event": event};
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
	                                                    object:nil
	                                                  userInfo:userInfo];
}

static void RNSendPageSelectedForNativeAnimations_DEPRECATED(NSInteger tag, NSInteger position) {
	RNPageSelectedEvent *event = [[RNPageSelectedEvent alloc] initWithViewTag:@(tag) position:position];
	NSDictionary *userInfo = @{@"event": event};
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
	                                                    object:nil
	                                                  userInfo:userInfo];
}

static void RNSendPageScrollStateForNativeAnimations_DEPRECATED(NSInteger tag, NSString *state) {
	RNPageScrollStateChangedEvent *event = [[RNPageScrollStateChangedEvent alloc] initWithViewTag:@(tag) state:state];
	NSDictionary *userInfo = @{@"event": event};
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
	                                                    object:nil
	                                                  userInfo:userInfo];
}

static NSString *RNPagerScrollStateName(RNPagerScrollState state) {
	switch (state) {
		case RNPagerScrollStateDragging:
			return @"dragging";
		case RNPagerScrollStateSettling:
			return @"settling";
		case RNPagerScrollStateIdle:
		default:
			return @"idle";
	}
}

@interface RNPagerViewComponentView () <
	UIScrollViewDelegate,
	RCTPagerViewViewProtocol,
	SDCXScrollableComposite,
	SDCXGestureClaimParticipant
>
@end

@implementation RNPagerViewComponentView {
	RNPagerScrollView *_scrollView;
	NSMutableArray<UIView *> *_slotViews;
	__weak UIView *_reactRootView;

	// Props state
	BOOL _hasInitializedProps;
	BOOL _scrollEnabled;
	BOOL _isHorizontal;
	BOOL _isRTL;
	BOOL _overdrag;
	RNPagerOverScrollMode _overScrollMode;
	CGFloat _pageMargin;
	NSInteger _initialPage;

	// Lifecycle & selection state
	NSInteger _currentPage;
	NSInteger _pendingInitialPage;
	NSInteger _pendingCommandPage;
	BOOL _pendingCommandAnimated;
	NSInteger _programmaticTargetPage;
	NSInteger _lastEmittedSelectedPage;
	RNPagerScrollState _scrollState;
	BOOL _isAdjustingLayout;
	CGSize _lastBoundsSize;
}

+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<PagerViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const PagerViewProps>();
		_props = defaultProps;

		self.clipsToBounds = YES;

		_slotViews = [NSMutableArray array];
		_hasInitializedProps = NO;
		_scrollEnabled = YES;
		_isHorizontal = YES;
		_isRTL = NO;
		_overdrag = NO;
		_overScrollMode = RNPagerOverScrollModeAuto;
		_pageMargin = 0.0;
		_initialPage = 0;

		_currentPage = -1;
		_pendingInitialPage = 0;
		_pendingCommandPage = -1;
		_pendingCommandAnimated = NO;
		_programmaticTargetPage = -1;
		_lastEmittedSelectedPage = -1;
		_scrollState = RNPagerScrollStateIdle;
		_isAdjustingLayout = NO;
		_lastBoundsSize = CGSizeZero;

		_scrollView = [[RNPagerScrollView alloc] initWithFrame:self.bounds];
		_scrollView.delegate = self;
		[self addSubview:_scrollView];
	}
	return self;
}

- (void)dealloc {
	_scrollView.delegate = nil;
}

#pragma mark - Fabric Child Mounting

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	UIView *slotView = [[UIView alloc] initWithFrame:CGRectZero];
	slotView.clipsToBounds = NO;
	[slotView addSubview:childComponentView];

	NSInteger clampedIndex = MAX(0, MIN(index, (NSInteger)_slotViews.count));
	[_slotViews insertObject:slotView atIndex:clampedIndex];
	[_scrollView addSubview:slotView];

	[self reconcileSelectionAfterPagesChanged];
	[self setNeedsLayout];
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	NSInteger slotIndex = NSNotFound;
	if (index >= 0 && index < (NSInteger)_slotViews.count && childComponentView.superview == _slotViews[index]) {
		slotIndex = index;
	} else {
		for (NSInteger i = 0; i < (NSInteger)_slotViews.count; i++) {
			if (childComponentView.superview == _slotViews[i]) {
				slotIndex = i;
				break;
			}
		}
	}

	[childComponentView removeFromSuperview];
	if (slotIndex != NSNotFound) {
		UIView *slotView = _slotViews[slotIndex];
		[slotView removeFromSuperview];
		[_slotViews removeObjectAtIndex:slotIndex];
	}

	NSInteger count = (NSInteger)_slotViews.count;
	if (count == 0) {
		_currentPage = -1;
		_lastEmittedSelectedPage = -1;
		_programmaticTargetPage = -1;
		_pendingCommandPage = -1;
		BOOL previousGuard = _isAdjustingLayout;
		_isAdjustingLayout = YES;
		_scrollView.contentSize = CGSizeZero;
		[_scrollView setContentOffset:CGPointZero animated:NO];
		_isAdjustingLayout = previousGuard;
		[self setScrollState:RNPagerScrollStateIdle];
		[self setNeedsLayout];
		return;
	}

	BOOL wasMoving = (_scrollState != RNPagerScrollStateIdle || _programmaticTargetPage >= 0 || _scrollView.isDecelerating);
	BOOL activeTargetRemoved = (_programmaticTargetPage >= count || _currentPage >= count);
	[self reconcileSelectionAfterPagesChanged];
	if (wasMoving && activeTargetRemoved) {
		NSInteger target = _programmaticTargetPage >= 0 ? _programmaticTargetPage : _currentPage;
		[self layoutSlotFramesForSize:self.bounds.size];
		[self settleImmediatelyToPage:target emitEvents:YES];
	}
	[self setNeedsLayout];
}

#pragma mark - Fabric Props & Commands

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps {
	const auto &oldViewProps = *std::static_pointer_cast<const PagerViewProps>(_props);
	const auto &newViewProps = *std::static_pointer_cast<const PagerViewProps>(props);

	BOOL needsRelayout = NO;
	BOOL forceRealign = NO;
	BOOL wasOverscrolled = NO;

	if (!_hasInitializedProps) {
		_hasInitializedProps = YES;
		_initialPage = MAX(0, (NSInteger)newViewProps.initialPage);
		_pendingInitialPage = _initialPage;
		_scrollEnabled = newViewProps.scrollEnabled;
		_isHorizontal = (newViewProps.orientation != PagerViewOrientation::Vertical);
		_isRTL = (newViewProps.layoutDirection == PagerViewLayoutDirection::Rtl);
		_overdrag = newViewProps.overdrag;
		_overScrollMode = [self overScrollModeFromProp:newViewProps.overScrollMode];
		_pageMargin = fmax(0.0, (CGFloat)newViewProps.pageMargin);

		[self applyScrollViewConfigurationWithKeyboardMode:newViewProps.keyboardDismissMode];
		[self reconcileSelectionAfterPagesChanged];
		needsRelayout = YES;
	} else {
		if (oldViewProps.scrollEnabled != newViewProps.scrollEnabled) {
			[self applyScrollEnabled:newViewProps.scrollEnabled];
		}

		BOOL nextHorizontal = (newViewProps.orientation != PagerViewOrientation::Vertical);
		if (nextHorizontal != _isHorizontal) {
			_isHorizontal = nextHorizontal;
			needsRelayout = YES;
			forceRealign = YES;
		}

		BOOL nextRTL = (newViewProps.layoutDirection == PagerViewLayoutDirection::Rtl);
		if (nextRTL != _isRTL) {
			_isRTL = nextRTL;
			needsRelayout = YES;
			forceRealign = YES;
		}

		CGFloat nextMargin = fmax(0.0, (CGFloat)newViewProps.pageMargin);
		if (fabs(nextMargin - _pageMargin) > 0.01) {
			_pageMargin = nextMargin;
			needsRelayout = YES;
			forceRealign = YES;
		}

		RNPagerOverScrollMode nextOverScrollMode = [self overScrollModeFromProp:newViewProps.overScrollMode];
		if (oldViewProps.overdrag != newViewProps.overdrag || nextOverScrollMode != _overScrollMode || needsRelayout) {
			_overdrag = newViewProps.overdrag;
			_overScrollMode = nextOverScrollMode;
			[self applyScrollViewConfigurationWithKeyboardMode:newViewProps.keyboardDismissMode];
			if (![self isEffectiveOverdragEnabled] && _slotViews.count > 0 && self.bounds.size.width > 0.0 && self.bounds.size.height > 0.0) {
				CGFloat maxOffset = _isHorizontal
					? fmax(0.0, _scrollView.contentSize.width - _scrollView.bounds.size.width)
					: fmax(0.0, _scrollView.contentSize.height - _scrollView.bounds.size.height);
				CGFloat currentOffset = _isHorizontal ? _scrollView.contentOffset.x : _scrollView.contentOffset.y;
				if (currentOffset < -0.5 || currentOffset > maxOffset + 0.5) {
					wasOverscrolled = YES;
					forceRealign = YES;
					needsRelayout = YES;
				}
			}
		} else if (oldViewProps.keyboardDismissMode != newViewProps.keyboardDismissMode) {
			[self applyScrollViewConfigurationWithKeyboardMode:newViewProps.keyboardDismissMode];
		}
	}

	[super updateProps:props oldProps:oldProps];

	if (needsRelayout) {
		if (forceRealign && self.bounds.size.width > 0.0 && self.bounds.size.height > 0.0) {
			BOOL wasMoving = wasOverscrolled
				|| _scrollState != RNPagerScrollStateIdle
				|| _programmaticTargetPage >= 0
				|| _scrollView.isDragging
				|| _scrollView.isDecelerating;
			NSInteger target = _programmaticTargetPage >= 0 ? _programmaticTargetPage : _currentPage;
			[self layoutSlotFramesForSize:self.bounds.size];
			[self settleImmediatelyToPage:target emitEvents:wasMoving];
			[self flushPendingCommandIfReady];
		} else {
			[self setNeedsLayout];
		}
	}
}

- (RNPagerOverScrollMode)overScrollModeFromProp:(PagerViewOverScrollMode)prop {
	switch (prop) {
		case PagerViewOverScrollMode::Always:
			return RNPagerOverScrollModeAlways;
		case PagerViewOverScrollMode::Never:
			return RNPagerOverScrollModeNever;
		case PagerViewOverScrollMode::Auto:
		default:
			return RNPagerOverScrollModeAuto;
	}
}

- (BOOL)isEffectiveOverdragEnabled {
	return _overdrag && (_overScrollMode != RNPagerOverScrollModeNever);
}

- (void)applyScrollViewConfigurationWithKeyboardMode:(PagerViewKeyboardDismissMode)keyboardMode {
	BOOL effectiveOverdrag = [self isEffectiveOverdragEnabled];
	_scrollView.scrollEnabled = _scrollEnabled;
	_scrollView.horizontal = _isHorizontal;
	_scrollView.overdragEnabled = effectiveOverdrag;
	_scrollView.bounces = effectiveOverdrag;
	_scrollView.alwaysBounceHorizontal = effectiveOverdrag && _isHorizontal && (_overScrollMode == RNPagerOverScrollModeAlways);
	_scrollView.alwaysBounceVertical = effectiveOverdrag && !_isHorizontal && (_overScrollMode == RNPagerOverScrollModeAlways);
	_scrollView.keyboardDismissMode = (keyboardMode == PagerViewKeyboardDismissMode::OnDrag)
		? UIScrollViewKeyboardDismissModeOnDrag
		: UIScrollViewKeyboardDismissModeNone;
}

- (void)applyScrollEnabled:(BOOL)enabled {
	_scrollEnabled = enabled;
	BOOL wasDragging = _scrollView.isDragging || _scrollState == RNPagerScrollStateDragging;
	_scrollView.scrollEnabled = enabled;
	if (!enabled && wasDragging && _scrollState == RNPagerScrollStateDragging) {
		NSInteger nearest = [self nearestLogicalPageFromOffset:_scrollView.contentOffset];
		if (nearest >= 0) {
			[self navigateToPage:nearest animated:YES];
		} else {
			[self setScrollState:RNPagerScrollStateIdle];
		}
	}
}

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	RCTPagerViewHandleCommand(self, commandName, args);
}

- (void)setPage:(NSInteger)selectedPage {
	[self navigateToPage:selectedPage animated:YES];
}

- (void)setPageWithoutAnimation:(NSInteger)selectedPage {
	[self navigateToPage:selectedPage animated:NO];
}

- (void)setScrollEnabledImperatively:(BOOL)scrollEnabled {
	[self applyScrollEnabled:scrollEnabled];
}

#pragma mark - Window & Layout Lifecycle

- (void)willMoveToWindow:(UIWindow *)newWindow {
	[super willMoveToWindow:newWindow];
	if (newWindow == nil) {
		_reactRootView = nil;
		if (_scrollState != RNPagerScrollStateIdle || _programmaticTargetPage >= 0 || _scrollView.isDragging || _scrollView.isDecelerating) {
			NSInteger target = _programmaticTargetPage >= 0
				? _programmaticTargetPage
				: [self nearestLogicalPageFromOffset:_scrollView.contentOffset];
			[self settleImmediatelyToPage:target emitEvents:YES];
		}
	}
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	if (self.window != nil) {
		_reactRootView = SDCXFindReactSurfaceView(self);
		[self setNeedsLayout];
	}
}

- (void)layoutSubviews {
	[super layoutSubviews];

	CGSize size = self.bounds.size;
	if (size.width <= 0.0 || size.height <= 0.0) {
		return;
	}

	BOOL boundsChanged = (_lastBoundsSize.width > 0.0 && _lastBoundsSize.height > 0.0)
		&& (fabs(_lastBoundsSize.width - size.width) > 0.5 || fabs(_lastBoundsSize.height - size.height) > 0.5);
	_lastBoundsSize = size;

	[self layoutSlotFramesForSize:size];

	NSInteger count = (NSInteger)_slotViews.count;
	if (boundsChanged && count > 0) {
		BOOL wasMoving = (_scrollState != RNPagerScrollStateIdle
			|| _programmaticTargetPage >= 0
			|| _scrollView.isDragging
			|| _scrollView.isDecelerating);
		NSInteger target = _programmaticTargetPage >= 0
			? _programmaticTargetPage
			: (wasMoving ? [self nearestLogicalPageFromOffset:_scrollView.contentOffset] : _currentPage);
		[self settleImmediatelyToPage:target emitEvents:wasMoving];
	} else if (count > 0 && _currentPage >= 0) {
		BOOL shouldSnap = (!_scrollView.isDragging && !_scrollView.isDecelerating && _programmaticTargetPage < 0);
		if (shouldSnap) {
			CGPoint targetOffset = [self contentOffsetForLogicalPage:_currentPage size:size count:count];
			if (fabs(_scrollView.contentOffset.x - targetOffset.x) > 0.5 || fabs(_scrollView.contentOffset.y - targetOffset.y) > 0.5) {
				BOOL previousGuard = _isAdjustingLayout;
				_isAdjustingLayout = YES;
				[_scrollView setContentOffset:targetOffset animated:NO];
				_isAdjustingLayout = previousGuard;
			}
		}
	}

	[self flushPendingCommandIfReady];

	// Single selection emission sink after all children in the current mount batch are laid out and idle.
	if (count > 0 && _currentPage >= 0 && _scrollState == RNPagerScrollStateIdle
		&& _pendingCommandPage < 0 && _currentPage != _lastEmittedSelectedPage) {
		[self emitPageScrollForPosition:_currentPage offset:0.0];
		[self emitPageSelectedIfNeeded:_currentPage];
	}
}

#pragma mark - Geometry & Page Alignment

- (CGFloat)pageStrideForSize:(CGSize)size {
	CGFloat primary = _isHorizontal ? size.width : size.height;
	return primary + _pageMargin;
}

- (NSInteger)visualIndexForLogicalIndex:(NSInteger)logicalIndex count:(NSInteger)count {
	if (_isHorizontal && _isRTL && count > 0) {
		return (count - 1) - logicalIndex;
	}
	return logicalIndex;
}

- (CGPoint)contentOffsetForLogicalPage:(NSInteger)page size:(CGSize)size count:(NSInteger)count {
	if (count <= 0 || page < 0) {
		return CGPointZero;
	}
	NSInteger clamped = MAX(0, MIN(page, count - 1));
	NSInteger visualIndex = [self visualIndexForLogicalIndex:clamped count:count];
	CGFloat stride = [self pageStrideForSize:size];
	return _isHorizontal
		? CGPointMake((CGFloat)visualIndex * stride, 0.0)
		: CGPointMake(0.0, (CGFloat)visualIndex * stride);
}

- (CGFloat)logicalPageFloatFromOffset:(CGPoint)contentOffset {
	NSInteger count = (NSInteger)_slotViews.count;
	if (count <= 0) {
		return 0.0;
	}
	CGFloat stride = [self pageStrideForSize:self.bounds.size];
	if (stride <= 0.0) {
		return (CGFloat)MAX(0, _currentPage);
	}
	CGFloat rawOffset = _isHorizontal ? contentOffset.x : contentOffset.y;
	CGFloat rawPage = rawOffset / stride;
	if (_isHorizontal && _isRTL) {
		return (CGFloat)(count - 1) - rawPage;
	}
	return rawPage;
}

- (NSInteger)nearestLogicalPageFromOffset:(CGPoint)contentOffset {
	NSInteger count = (NSInteger)_slotViews.count;
	if (count <= 0) {
		return -1;
	}
	CGFloat pageFloat = [self logicalPageFloatFromOffset:contentOffset];
	NSInteger rounded = (NSInteger)llround(pageFloat);
	return MAX(0, MIN(rounded, count - 1));
}

- (void)reconcileSelectionAfterPagesChanged {
	NSInteger count = (NSInteger)_slotViews.count;
	if (count == 0) {
		_currentPage = -1;
		_programmaticTargetPage = -1;
		return;
	}

	if (_pendingInitialPage >= 0) {
		if (_pendingInitialPage < count) {
			_currentPage = _pendingInitialPage;
			_pendingInitialPage = -1;
		} else {
			_currentPage = count - 1;
		}
	} else if (_currentPage < 0) {
		_currentPage = 0;
	} else if (_currentPage >= count) {
		_currentPage = count - 1;
	}
}

- (void)layoutSlotFramesForSize:(CGSize)size {
	if (size.width <= 0.0 || size.height <= 0.0) {
		return;
	}

	NSInteger count = (NSInteger)_slotViews.count;
	CGFloat halfMargin = _pageMargin * 0.5;
	CGFloat stride = [self pageStrideForSize:size];

	CGRect scrollFrame = _isHorizontal
		? CGRectMake(-halfMargin, 0.0, size.width + _pageMargin, size.height)
		: CGRectMake(0.0, -halfMargin, size.width, size.height + _pageMargin);
	CGSize contentSize = _isHorizontal
		? CGSizeMake((CGFloat)count * stride, size.height)
		: CGSizeMake(size.width, (CGFloat)count * stride);

	BOOL previousGuard = _isAdjustingLayout;
	_isAdjustingLayout = YES;

	if (!CGRectEqualToRect(_scrollView.frame, scrollFrame)) {
		_scrollView.frame = scrollFrame;
	}
	if (!CGSizeEqualToSize(_scrollView.contentSize, contentSize)) {
		_scrollView.contentSize = contentSize;
	}

	for (NSInteger i = 0; i < count; i++) {
		UIView *slotView = _slotViews[i];
		NSInteger visualIndex = [self visualIndexForLogicalIndex:i count:count];
		CGRect slotFrame = _isHorizontal
			? CGRectMake((CGFloat)visualIndex * stride + halfMargin, 0.0, size.width, size.height)
			: CGRectMake(0.0, (CGFloat)visualIndex * stride + halfMargin, size.width, size.height);
		if (!CGRectEqualToRect(slotView.frame, slotFrame)) {
			slotView.frame = slotFrame;
		}
	}

	_isAdjustingLayout = previousGuard;
}

#pragma mark - Programmatic Navigation

- (void)navigateToPage:(NSInteger)requestedPage animated:(BOOL)animated {
	_pendingInitialPage = -1;

	NSInteger count = (NSInteger)_slotViews.count;
	CGSize size = self.bounds.size;
	if (count == 0 || size.width <= 0.0 || size.height <= 0.0) {
		_pendingCommandPage = MAX(0, requestedPage);
		_pendingCommandAnimated = animated;
		return;
	}

	_pendingCommandPage = -1;
	[self layoutSlotFramesForSize:size];
	NSInteger target = MAX(0, MIN(requestedPage, count - 1));
	CGPoint targetOffset = [self contentOffsetForLogicalPage:target size:size count:count];
	CGFloat dist = _isHorizontal
		? fabs(_scrollView.contentOffset.x - targetOffset.x)
		: fabs(_scrollView.contentOffset.y - targetOffset.y);

	if (!animated || dist < 0.5) {
		[self settleImmediatelyToPage:target emitEvents:YES];
		return;
	}

	_programmaticTargetPage = target;
	[self setScrollState:RNPagerScrollStateSettling];
	[_scrollView setContentOffset:targetOffset animated:YES];
}

- (void)flushPendingCommandIfReady {
	if (_pendingCommandPage < 0) {
		return;
	}
	if (_slotViews.count == 0 || self.bounds.size.width <= 0.0 || self.bounds.size.height <= 0.0) {
		return;
	}
	NSInteger target = _pendingCommandPage;
	BOOL animated = _pendingCommandAnimated;
	_pendingCommandPage = -1;
	[self navigateToPage:target animated:animated];
}

#pragma mark - UIScrollViewDelegate

- (void)scrollViewWillBeginDragging:(UIScrollView *)scrollView {
	_pendingInitialPage = -1;
	_pendingCommandPage = -1;
	_programmaticTargetPage = -1;

	if (_reactRootView == nil) {
		_reactRootView = SDCXFindReactSurfaceView(self);
	}
	SDCXCancelReactSurfaceTouches(_reactRootView);

	[self setScrollState:RNPagerScrollStateDragging];
}

- (void)scrollViewDidScroll:(UIScrollView *)scrollView {
	if (_isAdjustingLayout || _slotViews.count == 0) {
		return;
	}
	[self emitPageScrollFromCurrentOffset];
}

- (void)scrollViewDidEndDragging:(UIScrollView *)scrollView willDecelerate:(BOOL)decelerate {
	if (self.window == nil) {
		return;
	}
	if (decelerate) {
		[self setScrollState:RNPagerScrollStateSettling];
	} else {
		[self settleImmediatelyToPage:[self nearestLogicalPageFromOffset:scrollView.contentOffset] emitEvents:YES];
	}
}

- (void)scrollViewDidEndDecelerating:(UIScrollView *)scrollView {
	[self settleImmediatelyToPage:[self nearestLogicalPageFromOffset:scrollView.contentOffset] emitEvents:YES];
}

- (void)scrollViewDidEndScrollingAnimation:(UIScrollView *)scrollView {
	NSInteger count = (NSInteger)_slotViews.count;
	NSInteger target = _programmaticTargetPage >= 0 && count > 0
		? MAX(0, MIN(_programmaticTargetPage, count - 1))
		: [self nearestLogicalPageFromOffset:scrollView.contentOffset];
	[self settleImmediatelyToPage:target emitEvents:YES];
}

- (void)settleImmediatelyToPage:(NSInteger)targetPage emitEvents:(BOOL)emitEvents {
	BOOL hadProgrammaticTarget = (_programmaticTargetPage >= 0);
	_programmaticTargetPage = -1;
	NSInteger count = (NSInteger)_slotViews.count;
	if (count == 0 || targetPage < 0) {
		_currentPage = -1;
		[self setScrollState:RNPagerScrollStateIdle];
		return;
	}

	NSInteger clamped = MAX(0, MIN(targetPage, count - 1));
	_currentPage = clamped;

	CGSize size = self.bounds.size;
	if (size.width > 0.0 && size.height > 0.0) {
		CGPoint exactOffset = [self contentOffsetForLogicalPage:clamped size:size count:count];
		BOOL needsOffsetReset = hadProgrammaticTarget
			|| _scrollView.isDecelerating
			|| fabs(_scrollView.contentOffset.x - exactOffset.x) > 0.01
			|| fabs(_scrollView.contentOffset.y - exactOffset.y) > 0.01;
		if (needsOffsetReset) {
			BOOL previousGuard = _isAdjustingLayout;
			_isAdjustingLayout = YES;
			[_scrollView setContentOffset:exactOffset animated:NO];
			_isAdjustingLayout = previousGuard;
		}
	}

	if (emitEvents) {
		[self emitPageScrollForPosition:clamped offset:0.0];
	}
	[self setScrollState:RNPagerScrollStateIdle];
	if (emitEvents) {
		[self emitPageSelectedIfNeeded:clamped];
	}
}

#pragma mark - Event Emission

- (std::shared_ptr<const PagerViewEventEmitter>)pagerEventEmitter {
	if (!_eventEmitter) {
		return nullptr;
	}
	return std::static_pointer_cast<const PagerViewEventEmitter>(_eventEmitter);
}

- (void)emitPageScrollFromCurrentOffset {
	NSInteger count = (NSInteger)_slotViews.count;
	if (count == 0) {
		return;
	}
	CGFloat pageFloat = [self logicalPageFloatFromOffset:_scrollView.contentOffset];
	if (!std::isfinite(pageFloat)) {
		return;
	}

	NSInteger lastIndex = count - 1;
	NSInteger position = 0;
	CGFloat offset = 0.0;
	if (pageFloat < 0.0) {
		position = 0;
		offset = pageFloat;
	} else if (pageFloat >= (CGFloat)lastIndex) {
		position = lastIndex;
		offset = pageFloat - (CGFloat)lastIndex;
	} else {
		CGFloat floored = floor(pageFloat);
		position = (NSInteger)floored;
		offset = pageFloat - floored;
		if (offset < 1e-4) {
			offset = 0.0;
		} else if (1.0 - offset < 1e-4) {
			position = MIN(lastIndex, position + 1);
			offset = 0.0;
		}
	}

	[self emitPageScrollForPosition:position offset:offset];
}

- (void)emitPageScrollForPosition:(NSInteger)position offset:(CGFloat)offset {
	if (!std::isfinite(offset)) {
		offset = 0.0;
	}
	auto emitter = [self pagerEventEmitter];
	if (emitter) {
		emitter->onPageScroll(PagerViewEventEmitter::OnPageScroll{
			.position = static_cast<double>(position),
			.offset = static_cast<double>(offset),
		});
	}
	RNSendPageScrollForNativeAnimations_DEPRECATED(self.tag, position, offset);
}

- (void)emitPageSelectedIfNeeded:(NSInteger)position {
	if (position < 0 || position == _lastEmittedSelectedPage) {
		return;
	}
	_lastEmittedSelectedPage = position;
	auto emitter = [self pagerEventEmitter];
	if (emitter) {
		emitter->onPageSelected(PagerViewEventEmitter::OnPageSelected{
			.position = static_cast<double>(position),
		});
	}
	RNSendPageSelectedForNativeAnimations_DEPRECATED(self.tag, position);
}

- (void)setScrollState:(RNPagerScrollState)nextState {
	if (_scrollState == nextState) {
		return;
	}
	_scrollState = nextState;

	auto emitter = [self pagerEventEmitter];
	if (emitter) {
		PagerViewEventEmitter::OnPageScrollStateChangedPageScrollState fabricState;
		switch (nextState) {
			case RNPagerScrollStateDragging:
				fabricState = PagerViewEventEmitter::OnPageScrollStateChangedPageScrollState::Dragging;
				break;
			case RNPagerScrollStateSettling:
				fabricState = PagerViewEventEmitter::OnPageScrollStateChangedPageScrollState::Settling;
				break;
			case RNPagerScrollStateIdle:
			default:
				fabricState = PagerViewEventEmitter::OnPageScrollStateChangedPageScrollState::Idle;
				break;
		}
		emitter->onPageScrollStateChanged(PagerViewEventEmitter::OnPageScrollStateChanged{
			.pageScrollState = fabricState,
		});
	}
	RNSendPageScrollStateForNativeAnimations_DEPRECATED(self.tag, RNPagerScrollStateName(nextState));
}

#pragma mark - SDCXGestureClaimParticipant

- (SDCXGestureClaimPolicy)sdcx_gestureClaimPolicy {
	return _isHorizontal ? SDCXGestureClaimPolicyHorizontalPreferred : SDCXGestureClaimPolicyDefault;
}

#pragma mark - SDCXScrollableComposite

- (nullable UIView *)activeSlotView {
	if (_currentPage < 0 || _currentPage >= (NSInteger)_slotViews.count) {
		return nil;
	}
	return _slotViews[_currentPage];
}

- (nullable UIView *)findPrimaryCompositeInView:(nullable UIView *)root {
	if (root == nil || root.hidden || root.alpha < 0.01) {
		return nil;
	}
	if (SDCXViewGestureClaimPolicy(root) == SDCXGestureClaimPolicyExclusiveVertical) {
		return nil;
	}
	if (root != self && [root conformsToProtocol:@protocol(SDCXScrollableComposite)]) {
		return root;
	}
	if ([root isKindOfClass:[UIScrollView class]]) {
		UIScrollView *scrollView = (UIScrollView *)root;
		if (!SDCXScrollViewIsHorizontalOnly(scrollView)) {
			return nil;
		}
	}
	for (UIView *subview in [root.subviews reverseObjectEnumerator]) {
		UIView *found = [self findPrimaryCompositeInView:subview];
		if (found != nil) {
			return found;
		}
	}
	return nil;
}

- (nullable UIScrollView *)activeInnerScrollView {
	UIView *activeSlot = [self activeSlotView];
	if (activeSlot == nil) {
		return nil;
	}
	return SDCXFindVisibleVerticalScrollView(self, activeSlot);
}

- (BOOL)canSelfScrollVertically:(NSInteger)direction {
	if (_isHorizontal || !_scrollEnabled || _slotViews.count <= 1) {
		return NO;
	}
	if (direction < 0) {
		return _scrollView.contentOffset.y > 0.5;
	}
	if (direction > 0) {
		CGFloat maxY = fmax(0.0, _scrollView.contentSize.height - _scrollView.bounds.size.height);
		return _scrollView.contentOffset.y < maxY - 0.5;
	}
	return NO;
}

- (nullable UIScrollView *)sdcx_activeScrollView {
	UIScrollView *inner = [self activeInnerScrollView];
	if (inner != nil) {
		return inner;
	}
	return !_isHorizontal ? _scrollView : nil;
}

- (BOOL)sdcx_canScrollVertically:(NSInteger)direction {
	UIView *activeSlot = [self activeSlotView];
	if (activeSlot != nil) {
		BOOL compositeHandled = NO;
		UIView *composite = [self findPrimaryCompositeInView:activeSlot];
		if (composite != nil && SDCXViewCanScrollVertically(composite, direction, &compositeHandled)) {
			return YES;
		}
		if (!compositeHandled) {
			UIScrollView *activeScroll = [self activeInnerScrollView];
			if (activeScroll != nil) {
				if (direction < 0 && activeScroll.contentOffset.y > SDCXScrollViewMinOffsetY(activeScroll) + 0.01) {
					return YES;
				}
				if (direction > 0 && activeScroll.contentOffset.y < SDCXScrollViewMaxOffsetY(activeScroll) - 0.01) {
					return YES;
				}
			}
		}
	}
	return [self canSelfScrollVertically:direction];
}

- (BOOL)sdcx_isContentFillViewport {
	UIView *activeSlot = [self activeSlotView];
	if (activeSlot != nil) {
		BOOL compositeHandled = NO;
		UIView *composite = [self findPrimaryCompositeInView:activeSlot];
		if (composite != nil && SDCXViewIsContentFillViewport(composite, &compositeHandled)) {
			return YES;
		}
		if (!compositeHandled) {
			UIScrollView *activeScroll = [self activeInnerScrollView];
			if (activeScroll != nil) {
				UIEdgeInsets insets = SDCXScrollViewEffectiveInset(activeScroll);
				CGFloat totalHeight = insets.top + activeScroll.contentSize.height + insets.bottom;
				if (totalHeight >= activeScroll.bounds.size.height - 0.01) {
					return YES;
				}
			}
		}
	}
	return !_isHorizontal && _slotViews.count > 1;
}

- (void)sdcx_scrollToTopAnimated:(BOOL)animated {
	UIView *activeSlot = [self activeSlotView];
	if (activeSlot != nil) {
		UIView *composite = [self findPrimaryCompositeInView:activeSlot];
		if (composite == nil || !SDCXViewScrollToTop(composite, animated)) {
			UIScrollView *activeScroll = [self activeInnerScrollView];
			if (activeScroll != nil) {
				CGFloat topY = SDCXScrollViewMinOffsetY(activeScroll);
				[activeScroll setContentOffset:CGPointMake(activeScroll.contentOffset.x, topY) animated:animated];
			}
		}
	}
	if (!_isHorizontal && _slotViews.count > 0 && (_currentPage > 0 || _scrollView.contentOffset.y > 0.5)) {
		[self navigateToPage:0 animated:animated];
	}
}

- (CGFloat)sdcx_ensureViewVisible:(UIView *)targetView extraBottom:(CGFloat)extraBottom animated:(BOOL)animated {
	if (targetView == nil || ![targetView isDescendantOfView:self]) {
		return 0.0;
	}
	return SDCXEnsureViewVisibleInContainer(self, targetView, extraBottom, animated);
}

@end
