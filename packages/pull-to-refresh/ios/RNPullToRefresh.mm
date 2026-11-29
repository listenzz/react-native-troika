#import "RNPullToRefresh.h"
#import "RNPullToRefreshHeader.h"
#import "RNPullToRefreshFooter.h"
#import "RNPullToRefreshHost.h"
#import "RNPullToRefreshMotionDriver.h"
#import "RNPullToRefreshScrollBinder.h"
#import "RNPullToRefreshStateMachine.h"
#import <SDCXCoordination/SDCXScrollCoordination.h>

#import <react/renderer/components/pulltorefresh/PullToRefreshComponentDescriptor.h>
#import <react/renderer/components/pulltorefresh/EventEmitters.h>
#import <react/renderer/components/pulltorefresh/Props.h>
#import <react/renderer/components/pulltorefresh/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>
#import <React/RCTLog.h>
#import <QuartzCore/QuartzCore.h>
#import <math.h>

using namespace facebook::react;

static const CGFloat kRNFloatEpsilon = 0.5;
static const CGFloat kRNSpinnerZeroThreshold = 0.01;
static const CGFloat kRNDefaultFallbackTriggerHeight = 56.0;

@interface RNPullToRefreshBodyTranslation : NSObject
@property(nonatomic, assign) CGFloat applied;
@property(nonatomic, assign) CGFloat lastTotal;
@end

@implementation RNPullToRefreshBodyTranslation
@end

@interface RNPullToRefresh () <
	SDCXScrollableComposite,
	SDCXOverscrollOwner,
	RNPullToRefreshHost,
	RNPullToRefreshScrollBinderDelegate,
	UIGestureRecognizerDelegate
>

@property(nonatomic, weak) RNPullToRefreshHeader *header;
@property(nonatomic, weak) RNPullToRefreshFooter *footer;
@property(nonatomic, weak) UIView *bodyView;

@end

@implementation RNPullToRefresh {
	PullToRefreshShadowNode::ConcreteState::Shared _shadowState;
	UIPanGestureRecognizer *_panGesture;
	RNPullToRefreshStateMachine *_stateMachine;
	RNPullToRefreshMotionDriver *_motionDriver;
	RNPullToRefreshScrollBinder *_scrollBinder;
	NSMapTable<UIView *, RNPullToRefreshBodyTranslation *> *_appliedBodyTranslations;
	CALayer *_headerClipMask;
	__weak UIView *_reactRootView;

	CGFloat _spinnerY;
	CGFloat _rawDrag;
	double _lastSyncedSpinnerY;

	BOOL _isPanDragging;
	BOOL _didCancelTouchesForCurrentDrag;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<PullToRefreshComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const PullToRefreshProps>();
		_props = defaultProps;
		_stateMachine = [[RNPullToRefreshStateMachine alloc] init];
		_motionDriver = [[RNPullToRefreshMotionDriver alloc] init];
		_scrollBinder = [[RNPullToRefreshScrollBinder alloc] init];
		_scrollBinder.delegate = self;
		_lastSyncedSpinnerY = NAN;
		_appliedBodyTranslations = [NSMapTable weakToStrongObjectsMapTable];
		self.clipsToBounds = YES;

		_panGesture = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(handlePanGesture:)];
		_panGesture.delegate = self;
		_panGesture.cancelsTouchesInView = NO;
		_panGesture.delaysTouchesBegan = NO;
		_panGesture.delaysTouchesEnded = NO;
		[self addGestureRecognizer:_panGesture];
	}
	return self;
}

- (void)dealloc {
	[_motionDriver cancel];
	[_scrollBinder clear];
}

- (void)prepareForRecycle {
	[super prepareForRecycle];
	[_motionDriver cancel];
	[_scrollBinder clear];
	if (self.header != nil) {
		self.header.layer.zPosition = 0.0;
	}
	[_appliedBodyTranslations removeAllObjects];
	_shadowState.reset();
	_header = nil;
	_footer = nil;
	_bodyView = nil;
	_reactRootView = nil;
	[_stateMachine reset];
	_spinnerY = 0.0;
	_rawDrag = 0.0;
	_lastSyncedSpinnerY = NAN;
	_isPanDragging = NO;
	_didCancelTouchesForCurrentDrag = NO;
}

- (void)updateState:(const facebook::react::State::Shared &)state oldState:(const facebook::react::State::Shared &)oldState {
	[super updateState:state oldState:oldState];
	BOOL firstAttach = (_shadowState == nullptr || oldState == nullptr);
	_shadowState = std::static_pointer_cast<PullToRefreshShadowNode::ConcreteState const>(state);
	if (firstAttach) {
		_lastSyncedSpinnerY = NAN;
		[self syncFabricSpinnerState:_spinnerY];
	}
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	[super updateProps:props oldProps:oldProps];
	self.clipsToBounds = YES;
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	[super mountChildComponentView:childComponentView index:index];

	if ([childComponentView isKindOfClass:[RNPullToRefreshHeader class]]) {
		if (self.header != nil && self.header != childComponentView) {
			[self.header detachHost:self];
		}
		RNPullToRefreshHeader *headerView = (RNPullToRefreshHeader *)childComponentView;
		self.header = headerView;
		[headerView attachHost:self];
		[_stateMachine setHeaderState:RNRefreshStateIdle header:nil];
		[self applySpinnerTranslation];
		[self applyPendingProgrammaticStateIfReady];
		[self notifyContentOverscrollOwnershipChanged];
	} else if ([childComponentView isKindOfClass:[RNPullToRefreshFooter class]]) {
		if (self.footer != nil && self.footer != childComponentView) {
			[self.footer detachHost:self];
		}
		RNPullToRefreshFooter *footerView = (RNPullToRefreshFooter *)childComponentView;
		self.footer = footerView;
		[footerView attachHost:self];
		[_stateMachine setFooterState:RNRefreshStateIdle footer:nil];
		if (self.bounds.size.height > 0.0) {
			[footerView updateContainerHeight:self.bounds.size.height];
		}
		[self applySpinnerTranslation];
		[self applyPendingProgrammaticStateIfReady];
		[self notifyContentOverscrollOwnershipChanged];
	} else {
		self.bodyView = childComponentView;
		[_scrollBinder clear];
		[self applySpinnerTranslation];
		[self notifyContentOverscrollOwnershipChanged];
	}
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index {
	BOOL unmountedHeader = (childComponentView == self.header);
	BOOL unmountedFooter = (childComponentView == self.footer);
	BOOL unmountedBody = (childComponentView == self.bodyView);

	if (unmountedHeader) {
		childComponentView.transform = CGAffineTransformIdentity;
		self.header.layer.mask = nil;
		self.header.layer.zPosition = 0.0;
		[self.header detachHost:self];
		[self.header resetTransientState];
		self.header = nil;
		[_stateMachine setHeaderState:RNRefreshStateIdle header:nil];
	} else if (unmountedFooter) {
		childComponentView.transform = CGAffineTransformIdentity;
		[self.footer detachHost:self];
		[self.footer resetTransientState];
		self.footer = nil;
		[_stateMachine setFooterState:RNRefreshStateIdle footer:nil];
	} else {
		RNPullToRefreshBodyTranslation *record = [_appliedBodyTranslations objectForKey:childComponentView];
		if (record != nil) {
			CGFloat currentM42 = childComponentView.layer.transform.m42;
			if (fabs(record.applied) > 0.001 && fabs(currentM42 - record.lastTotal) <= 0.01) {
				CATransform3D layerTransform = childComponentView.layer.transform;
				layerTransform.m42 -= record.applied;
				childComponentView.layer.transform = layerTransform;
			}
			[_appliedBodyTranslations removeObjectForKey:childComponentView];
		}
		if (unmountedBody) {
			[_scrollBinder clear];
			self.bodyView = [self findRemainingBodyViewExcluding:childComponentView];
		}
	}

	[super unmountChildComponentView:childComponentView index:index];

	if (unmountedHeader) {
		if (_spinnerY > 0.0) {
			[self animateSpinnerTo:0.0];
		}
		[self notifyContentOverscrollOwnershipChanged];
	} else if (unmountedFooter) {
		if (_spinnerY < 0.0) {
			[self animateSpinnerTo:0.0];
		}
		[self notifyContentOverscrollOwnershipChanged];
	} else if (unmountedBody) {
		[self applySpinnerTranslation];
		[self notifyContentOverscrollOwnershipChanged];
	}
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	if (!self.userInteractionEnabled || self.hidden || self.alpha < 0.01) {
		return nil;
	}
	if (self.clipsToBounds && ![self pointInside:point withEvent:event]) {
		return nil;
	}
	if (self.header != nil
		&& self.header.superview == self
		&& !self.header.hidden
		&& self.header.progressViewOffset > 0.0
		&& _spinnerY > 0.0
		&& point.y >= self.header.progressViewOffset) {
		CGPoint headerPoint = [self.header convertPoint:point fromView:self];
		UIView *headerHit = [self.header hitTest:headerPoint withEvent:event];
		if (headerHit != nil) {
			return headerHit;
		}
	}
	return [super hitTest:point withEvent:event];
}

- (nullable UIView *)findRemainingBodyViewExcluding:(UIView *)excluded {
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview != excluded && subview != self.header && subview != self.footer) {
			return subview;
		}
	}
	return nil;
}

- (void)notifyContentOverscrollOwnershipChanged {
	for (UIView *subview in self.subviews) {
		if (subview != self.header && subview != self.footer) {
			SDCXNotifyDescendantOverscrollOwnershipChanged(subview);
		}
	}
}

- (void)layoutSubviews {
	[super layoutSubviews];
	if (self.footer != nil && self.bounds.size.height > 0.0) {
		[self.footer updateContainerHeight:self.bounds.size.height];
	}
	[self applySpinnerTranslation];
	[self applyPendingProgrammaticStateIfReady];
}

- (void)willMoveToWindow:(UIWindow *)newWindow {
	[super willMoveToWindow:newWindow];
	if (newWindow == nil) {
		[_motionDriver cancel];
		[_scrollBinder clear];
		_isPanDragging = NO;
		_reactRootView = nil;
	}
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	if (self.window != nil) {
		[self cacheRootView];
		SDCXNotifyDescendantOverscrollOwnershipChanged(self.bodyView);
	}
}

#pragma mark - RNPullToRefreshHost

- (void)headerDidRequestRefreshing:(BOOL)refreshing {
	if (self.header == nil) {
		return;
	}
	if (refreshing) {
		if (_stateMachine.headerState == RNRefreshStateRefreshing) {
			return;
		}
		if ([self headerTriggerHeight] <= 0.0) {
			return;
		}
		[self beginHeaderRefreshingWithSource:RNRefreshTriggerSourceProgrammatic];
	} else {
		[self endHeaderRefreshing];
	}
}

- (void)headerDidChangeProgressViewOffset:(CGFloat)offset {
	[self applySpinnerTranslation];
}

- (void)headerDidChangeHeight:(CGFloat)height {
	[self applySpinnerTranslation];
	if (_stateMachine.headerState == RNRefreshStateRefreshing && !_isPanDragging && !_motionDriver.isAnimating && _spinnerY > 0.0 && height > 0.0) {
		[self setSpinnerY:height];
		[self syncRawDragFromSpinner];
		[self syncFabricSpinnerState:height];
	} else {
		[self applyPendingProgrammaticStateIfReady];
	}
}

- (BOOL)isHeaderInteractive {
	return [_stateMachine isHeaderInteractiveForSpinnerY:_spinnerY];
}

- (void)footerDidRequestRefreshing:(BOOL)refreshing {
	if (self.footer == nil) {
		return;
	}
	if (refreshing) {
		if (_stateMachine.footerState == RNRefreshStateRefreshing || self.footer.noMoreData) {
			return;
		}
		if ([self footerTriggerHeight] <= 0.0) {
			return;
		}
		[self beginFooterRefreshingWithSource:RNRefreshTriggerSourceProgrammatic];
	} else {
		[self endFooterRefreshing];
	}
}

- (void)footerDidChangeNoMoreData:(BOOL)noMoreData {
	if (noMoreData && _stateMachine.footerState == RNRefreshStateComing) {
		[self setFooterState:RNRefreshStateIdle];
	}
}

- (void)footerDidChangeManual:(BOOL)manual {
	if (!manual && _stateMachine.footerState == RNRefreshStateComing) {
		[self setFooterState:RNRefreshStateIdle];
	}
}

- (void)footerDidChangeHeight:(CGFloat)height {
	[self applySpinnerTranslation];
	if (_stateMachine.footerState == RNRefreshStateRefreshing && !_isPanDragging && !_motionDriver.isAnimating && _spinnerY < 0.0 && height > 0.0) {
		[self setSpinnerY:-height];
		[self syncRawDragFromSpinner];
		[self syncFabricSpinnerState:-height];
	} else {
		[self applyPendingProgrammaticStateIfReady];
	}
}

- (BOOL)isFooterInteractive {
	return [_stateMachine isFooterInteractiveForSpinnerY:_spinnerY];
}

#pragma mark - State machine & animation

- (void)applyPendingProgrammaticStateIfReady {
	if (self.header != nil
		&& self.header.refreshingRequested
		&& _stateMachine.headerState != RNRefreshStateRefreshing
		&& _stateMachine.footerState != RNRefreshStateRefreshing
		&& [self headerTriggerHeight] > 0.0) {
		[self beginHeaderRefreshingWithSource:RNRefreshTriggerSourceProgrammatic];
	} else if (self.footer != nil
		&& self.footer.refreshingRequested
		&& !self.footer.noMoreData
		&& _stateMachine.footerState != RNRefreshStateRefreshing
		&& _stateMachine.headerState != RNRefreshStateRefreshing
		&& [self footerTriggerHeight] > 0.0) {
		[self beginFooterRefreshingWithSource:RNRefreshTriggerSourceProgrammatic];
	}
}

- (void)beginHeaderRefreshingWithSource:(RNRefreshTriggerSource)source {
	if (self.header == nil || _stateMachine.footerState == RNRefreshStateRefreshing) {
		return;
	}
	CGFloat targetHeight = [self effectiveHeaderTriggerHeight];
	if (source == RNRefreshTriggerSourceProgrammatic) {
		[self sdcx_scrollToTopAnimated:YES];
	}
	[self setHeaderState:RNRefreshStateRefreshing];
	[self animateSpinnerTo:targetHeight];
	if (source == RNRefreshTriggerSourceGesture) {
		[self.header dispatchRefresh];
	}
}

- (void)endHeaderRefreshing {
	if (_stateMachine.headerState == RNRefreshStateRefreshing || _stateMachine.headerState == RNRefreshStateComing) {
		[self setHeaderState:RNRefreshStateIdle];
	}
	if (_motionDriver.isAnimating && _motionDriver.targetY > 0.0) {
		[_motionDriver cancel];
	}
	if (_spinnerY > 0.0 && !_isPanDragging) {
		[self animateSpinnerTo:0.0];
	} else if (_spinnerY == 0.0) {
		[self syncFabricSpinnerState:0.0];
	}
}

- (void)beginFooterRefreshingWithSource:(RNRefreshTriggerSource)source {
	if (self.footer == nil || self.footer.noMoreData || _stateMachine.headerState == RNRefreshStateRefreshing) {
		return;
	}
	CGFloat targetHeight = [self effectiveFooterTriggerHeight];
	[self setFooterState:RNRefreshStateRefreshing];
	[self animateSpinnerTo:-targetHeight];
	if (source == RNRefreshTriggerSourceGesture || source == RNRefreshTriggerSourceAutoLoadMore) {
		[self.footer dispatchRefresh];
	}
}

- (void)endFooterRefreshing {
	if (_stateMachine.footerState == RNRefreshStateRefreshing || _stateMachine.footerState == RNRefreshStateComing) {
		[self setFooterState:RNRefreshStateIdle];
	}
	if (_motionDriver.isAnimating && _motionDriver.targetY < 0.0) {
		[_motionDriver cancel];
	}
	if (_spinnerY < 0.0 && !_isPanDragging) {
		[self animateSpinnerTo:0.0];
	} else if (_spinnerY == 0.0) {
		[self syncFabricSpinnerState:0.0];
	}
}

- (void)setHeaderState:(RNRefreshState)nextState {
	[_stateMachine setHeaderState:nextState header:self.header];
}

- (void)setFooterState:(RNRefreshState)nextState {
	[_stateMachine setFooterState:nextState footer:self.footer];
}

- (BOOL)canPullHeader {
	return [_stateMachine canPullHeader:self.header];
}

- (BOOL)canPullFooter {
	return [_stateMachine canPullFooter:self.footer];
}

- (BOOL)allowFooterDrag {
	return [_stateMachine allowFooterDrag:self.footer contentFillViewport:[self sdcx_isContentFillViewport]];
}

- (BOOL)shouldAutoLoadMore {
	return [_stateMachine shouldAutoLoadMore:self.footer contentFillViewport:[self sdcx_isContentFillViewport]];
}

- (CGFloat)headerTriggerHeight {
	return self.header != nil ? self.header.bounds.size.height : 0.0;
}

- (CGFloat)footerTriggerHeight {
	return self.footer != nil ? self.footer.bounds.size.height : 0.0;
}

- (CGFloat)effectiveHeaderTriggerHeight {
	CGFloat height = [self headerTriggerHeight];
	return height > 0.0 ? height : kRNDefaultFallbackTriggerHeight;
}

- (CGFloat)effectiveFooterTriggerHeight {
	CGFloat height = [self footerTriggerHeight];
	return height > 0.0 ? height : kRNDefaultFallbackTriggerHeight;
}

- (CGFloat)headerMaxDrag {
	return RNRefreshComputeMaxDrag(self.bounds.size.height, [self effectiveHeaderTriggerHeight]);
}

- (CGFloat)footerMaxDrag {
	return RNRefreshComputeMaxDrag(self.bounds.size.height, [self effectiveFooterTriggerHeight]);
}

- (void)setSpinnerY:(CGFloat)nextSpinnerY {
	if (fabs(nextSpinnerY) < kRNSpinnerZeroThreshold) {
		nextSpinnerY = 0.0;
	}
	CGFloat previousSpinnerY = _spinnerY;
	_spinnerY = nextSpinnerY;
	[self applySpinnerTranslation];

	if (self.header != nil && (previousSpinnerY > 0.0 || nextSpinnerY > 0.0)) {
		[self.header dispatchOffsetChanged:nextSpinnerY > 0.0 ? nextSpinnerY : 0.0];
	}
	if (self.footer != nil && (previousSpinnerY < 0.0 || nextSpinnerY < 0.0)) {
		[self.footer dispatchOffsetChanged:nextSpinnerY < 0.0 ? -nextSpinnerY : 0.0];
	}
}

- (void)applySpinnerTranslation {
	for (UIView *subview in self.subviews) {
		if (subview != self.header && subview != self.footer) {
			RNPullToRefreshBodyTranslation *record = [_appliedBodyTranslations objectForKey:subview];
			CGFloat currentM42 = subview.layer.transform.m42;
			CGFloat baseM42 = (record != nil && fabs(currentM42 - record.lastTotal) <= 0.01)
				? (currentM42 - record.applied)
				: currentM42;
			CGFloat nextTotal = baseM42 + _spinnerY;
			if (fabs(nextTotal - currentM42) > 0.001) {
				CATransform3D layerTransform = subview.layer.transform;
				layerTransform.m42 = nextTotal;
				subview.layer.transform = layerTransform;
			}
			if (fabs(_spinnerY) > 0.001) {
				if (record == nil) {
					record = [[RNPullToRefreshBodyTranslation alloc] init];
					[_appliedBodyTranslations setObject:record forKey:subview];
				}
				record.applied = _spinnerY;
				record.lastTotal = nextTotal;
			} else if (record != nil) {
				[_appliedBodyTranslations removeObjectForKey:subview];
			}
		}
	}

	if (self.header != nil && self.header.superview == self) {
		CGFloat headerHeight = self.header.bounds.size.height;
		CGFloat offsetTop = self.header.progressViewOffset;
		CGFloat intendedTop = -headerHeight + offsetTop;
		CGFloat layoutTop = self.header.center.y - headerHeight * self.header.layer.anchorPoint.y;
		CGFloat correction = intendedTop - layoutTop;
		self.header.transform = CGAffineTransformMakeTranslation(0.0, _spinnerY + correction);

		BOOL shouldHide = (_spinnerY <= 0.0);
		if (self.header.hidden != shouldHide) {
			self.header.hidden = shouldHide;
		}

		if (offsetTop > 0.0 && _spinnerY > 0.0) {
			if (self.header.layer.zPosition != 1.0) {
				self.header.layer.zPosition = 1.0;
			}
			if (_headerClipMask == nil) {
				_headerClipMask = [CALayer layer];
				_headerClipMask.backgroundColor = [UIColor blackColor].CGColor;
			}
			CGFloat visibleTop = fmax(0.0, headerHeight - _spinnerY);
			CGFloat visibleHeight = fmax(0.0, headerHeight - visibleTop);
			[CATransaction begin];
			[CATransaction setDisableActions:YES];
			_headerClipMask.frame = CGRectMake(0.0, visibleTop, self.header.bounds.size.width, visibleHeight);
			if (self.header.layer.mask != _headerClipMask) {
				self.header.layer.mask = _headerClipMask;
			}
			[CATransaction commit];
		} else {
			if (self.header.layer.zPosition != 0.0) {
				self.header.layer.zPosition = 0.0;
			}
			if (self.header.layer.mask != nil) {
				self.header.layer.mask = nil;
			}
		}
	}

	if (self.footer != nil && self.footer.superview == self) {
		CGFloat footerHeight = self.footer.bounds.size.height;
		CGFloat intendedTop = self.bounds.size.height;
		CGFloat layoutTop = self.footer.center.y - footerHeight * self.footer.layer.anchorPoint.y;
		CGFloat correction = intendedTop - layoutTop;
		self.footer.transform = CGAffineTransformMakeTranslation(0.0, _spinnerY + correction);

		BOOL shouldHide = (_spinnerY >= 0.0);
		if (self.footer.hidden != shouldHide) {
			self.footer.hidden = shouldHide;
		}
	}
}

- (void)syncRawDragFromSpinner {
	if (_spinnerY > 0.0) {
		_rawDrag = RNRefreshInverseDamp(_spinnerY, [self headerMaxDrag]);
	} else if (_spinnerY < 0.0) {
		_rawDrag = -RNRefreshInverseDamp(-_spinnerY, [self footerMaxDrag]);
	} else {
		_rawDrag = 0.0;
	}
}

- (void)animateSpinnerTo:(CGFloat)targetY {
	__weak RNPullToRefresh *weakSelf = self;
	[_motionDriver animateFrom:_spinnerY
	                        to:targetY
	                   onFrame:^(CGFloat spinnerY) {
		                   RNPullToRefresh *strongSelf = weakSelf;
		                   if (strongSelf == nil) return;
		                   [strongSelf setSpinnerY:spinnerY];
	                   }
	                onComplete:^(CGFloat finalY) {
		                RNPullToRefresh *strongSelf = weakSelf;
		                if (strongSelf == nil) return;
		                [strongSelf setSpinnerY:finalY];
		                [strongSelf syncRawDragFromSpinner];
		                [strongSelf syncFabricSpinnerState:finalY];
	                }];
}

- (void)settleOnTouchRelease {
	[self settleOnTouchReleaseCancelled:NO];
}

- (void)settleOnTouchReleaseCancelled:(BOOL)cancelled {
	if (_spinnerY > 0.0) {
		if (!cancelled && _stateMachine.headerState == RNRefreshStateComing && self.header != nil) {
			[self beginHeaderRefreshingWithSource:RNRefreshTriggerSourceGesture];
		} else if (_stateMachine.headerState == RNRefreshStateRefreshing && self.header != nil) {
			CGFloat triggerHeight = [self effectiveHeaderTriggerHeight];
			[self animateSpinnerTo:_spinnerY >= triggerHeight * 0.5 ? triggerHeight : 0.0];
		} else {
			[self setHeaderState:RNRefreshStateIdle];
			[self animateSpinnerTo:0.0];
		}
		return;
	}
	if (_spinnerY < 0.0) {
		if (!cancelled && _stateMachine.footerState == RNRefreshStateComing && self.footer != nil && !self.footer.noMoreData) {
			[self beginFooterRefreshingWithSource:RNRefreshTriggerSourceGesture];
		} else if (_stateMachine.footerState == RNRefreshStateRefreshing && self.footer != nil) {
			CGFloat triggerHeight = [self effectiveFooterTriggerHeight];
			[self animateSpinnerTo:-_spinnerY >= triggerHeight * 0.5 ? -triggerHeight : 0.0];
		} else {
			[self setFooterState:RNRefreshStateIdle];
			[self animateSpinnerTo:0.0];
		}
		return;
	}
	if (_stateMachine.headerState == RNRefreshStateComing) {
		[self setHeaderState:RNRefreshStateIdle];
	}
	if (_stateMachine.footerState == RNRefreshStateComing) {
		[self setFooterState:RNRefreshStateIdle];
	}
	[self syncFabricSpinnerState:0.0];
}

- (void)syncFabricSpinnerState:(CGFloat)spinnerY {
	if (!_shadowState) {
		return;
	}
	double targetSpinnerY = fabs(spinnerY) < kRNFloatEpsilon ? 0.0 : static_cast<double>(spinnerY);
	if (!isnan(_lastSyncedSpinnerY) && fabs(_lastSyncedSpinnerY - targetSpinnerY) < 0.1) {
		return;
	}
	_lastSyncedSpinnerY = targetSpinnerY;
	_shadowState->updateState(
		[targetSpinnerY](PullToRefreshShadowNode::ConcreteState::Data const &oldData)
			-> PullToRefreshShadowNode::ConcreteState::SharedData {
			if (fabs(oldData.spinnerY - targetSpinnerY) < 0.1) {
				return nullptr;
			}
			auto newData = oldData;
			newData.spinnerY = targetSpinnerY;
			return std::make_shared<PullToRefreshShadowNode::ConcreteState::Data const>(newData);
		});
}

#pragma mark - Unified Delta pipeline & Pan Gesture

- (CGFloat)consumePreScrollDeltaY:(CGFloat)deltaY {
	if (deltaY > 0.0 && _spinnerY > 0.0) {
		CGFloat retract = fmin(deltaY, _spinnerY);
		CGFloat nextSpinner = fmax(0.0, _spinnerY - retract);
		[self setSpinnerY:nextSpinner];
		_rawDrag = nextSpinner > 0.0 ? RNRefreshInverseDamp(nextSpinner, [self headerMaxDrag]) : 0.0;
		if (_stateMachine.headerState == RNRefreshStateComing) {
			CGFloat triggerHeight = [self headerTriggerHeight];
			if (triggerHeight <= 0.0 || nextSpinner < triggerHeight) {
				[self setHeaderState:RNRefreshStateIdle];
			}
		}
		return retract;
	}
	if (deltaY < 0.0 && _spinnerY < 0.0) {
		CGFloat available = -_spinnerY;
		CGFloat retract = fmin(-deltaY, available);
		CGFloat nextSpinner = fmin(0.0, _spinnerY + retract);
		[self setSpinnerY:nextSpinner];
		_rawDrag = nextSpinner < 0.0 ? -RNRefreshInverseDamp(-nextSpinner, [self footerMaxDrag]) : 0.0;
		if (_stateMachine.footerState == RNRefreshStateComing) {
			CGFloat triggerHeight = [self footerTriggerHeight];
			if (triggerHeight <= 0.0 || -nextSpinner < triggerHeight) {
				[self setFooterState:RNRefreshStateIdle];
			}
		}
		return -retract;
	}
	return 0.0;
}

- (CGFloat)consumePostScrollDeltaY:(CGFloat)deltaY {
	if (deltaY < 0.0) {
		if (![self canPullHeader]) {
			return 0.0;
		}
		if (_motionDriver.isAnimating) {
			[_motionDriver cancel];
			[self syncRawDragFromSpinner];
		}
		CGFloat maxDrag = [self headerMaxDrag];
		if (_rawDrag < 0.0) {
			_rawDrag = 0.0;
		}
		_rawDrag += -deltaY;
		CGFloat nextSpinner = RNRefreshDamp(_rawDrag, maxDrag);
		[self setSpinnerY:nextSpinner];
		if (_stateMachine.headerState != RNRefreshStateRefreshing) {
			CGFloat triggerHeight = [self headerTriggerHeight];
			if (triggerHeight > 0.0 && nextSpinner >= triggerHeight) {
				[self setHeaderState:RNRefreshStateComing];
			} else {
				[self setHeaderState:RNRefreshStateIdle];
			}
		}
		return deltaY;
	}
	if (deltaY > 0.0) {
		if (![self canPullFooter]) {
			return 0.0;
		}
		if ([self shouldAutoLoadMore]) {
			[self beginFooterRefreshingWithSource:RNRefreshTriggerSourceAutoLoadMore];
			return deltaY;
		}
		if (![self allowFooterDrag]) {
			return 0.0;
		}
		if (_motionDriver.isAnimating) {
			[_motionDriver cancel];
			[self syncRawDragFromSpinner];
		}
		CGFloat maxDrag = [self footerMaxDrag];
		if (_rawDrag > 0.0) {
			_rawDrag = 0.0;
		}
		_rawDrag -= deltaY;
		CGFloat nextSpinner = -RNRefreshDamp(-_rawDrag, maxDrag);
		[self setSpinnerY:nextSpinner];
		if (_stateMachine.footerState != RNRefreshStateRefreshing && !self.footer.noMoreData && self.footer.manual) {
			CGFloat triggerHeight = [self footerTriggerHeight];
			if (triggerHeight > 0.0 && -nextSpinner >= triggerHeight) {
				[self setFooterState:RNRefreshStateComing];
			} else {
				[self setFooterState:RNRefreshStateIdle];
			}
		}
		return deltaY;
	}
	return 0.0;
}

- (void)handlePanGesture:(UIPanGestureRecognizer *)gesture {
	UIView *coordinateView = self.window ?: self;
	switch (gesture.state) {
		case UIGestureRecognizerStateBegan: {
			[_scrollBinder stopWatchingAutoLoadMoreFling];
			_isPanDragging = YES;
			_didCancelTouchesForCurrentDrag = NO;
			[_motionDriver cancel];
			[self syncRawDragFromSpinner];
			NSMutableArray<UIView *> *excluded = [NSMutableArray arrayWithCapacity:2];
			if (self.header != nil) [excluded addObject:self.header];
			if (self.footer != nil) [excluded addObject:self.footer];
			[_scrollBinder rebuildForHost:self
			                      gesture:gesture
			               ancestorScroll:[self findNearestAncestorVerticalScrollView]
			                 activeScroll:[self sdcx_activeScrollView]
			                excludedViews:excluded];
			if (_spinnerY != 0.0) {
				[_scrollBinder setPinning:YES clampEdge:0];
			}
			[gesture setTranslation:CGPointZero inView:coordinateView];
			break;
		}
		case UIGestureRecognizerStateChanged: {
			CGPoint translation = [gesture translationInView:coordinateView];
			[gesture setTranslation:CGPointZero inView:coordinateView];
			CGFloat scrollDy = -translation.y;
			if (fabs(scrollDy) < 0.001) {
				break;
			}

			CGFloat preConsumed = [self consumePreScrollDeltaY:scrollDy];
			CGFloat remaining = scrollDy - preConsumed;

			if (_spinnerY != 0.0) {
				if (!_didCancelTouchesForCurrentDrag) {
					_didCancelTouchesForCurrentDrag = YES;
					[self cancelRootViewTouches];
				}
				if (fabs(remaining) > 0.001) {
					[self consumePostScrollDeltaY:remaining];
				}
				[_scrollBinder enforcePinned];
				break;
			}

			[_scrollBinder setPinning:NO clampEdge:0];

			if (remaining < 0.0) {
				if (![self canContentScrollVertically:-1] && ![self canAncestorScrollVertically:-1] && [self canPullHeader]) {
					[_scrollBinder setPinning:YES clampEdge:-1];
					[self consumePostScrollDeltaY:remaining];
					if (_spinnerY > 0.0) {
						if (!_didCancelTouchesForCurrentDrag) {
							_didCancelTouchesForCurrentDrag = YES;
							[self cancelRootViewTouches];
						}
						[_scrollBinder enforcePinned];
					} else {
						[_scrollBinder setPinning:NO clampEdge:0];
					}
				}
			} else if (remaining > 0.0) {
				if (![self canAncestorScrollVertically:1] && ![self canContentScrollVertically:1] && [self canPullFooter]) {
					if ([self shouldAutoLoadMore] || [self allowFooterDrag]) {
						[_scrollBinder setPinning:YES clampEdge:1];
						[self consumePostScrollDeltaY:remaining];
						if (_spinnerY < 0.0 || _stateMachine.footerState == RNRefreshStateRefreshing) {
							if (!_didCancelTouchesForCurrentDrag) {
								_didCancelTouchesForCurrentDrag = YES;
								[self cancelRootViewTouches];
							}
							[_scrollBinder enforcePinned];
						} else {
							[_scrollBinder setPinning:NO clampEdge:0];
						}
					}
				}
			}
			break;
		}
		case UIGestureRecognizerStateEnded:
		case UIGestureRecognizerStateCancelled:
		case UIGestureRecognizerStateFailed: {
			BOOL cancelled = (gesture.state == UIGestureRecognizerStateCancelled
				|| gesture.state == UIGestureRecognizerStateFailed);
			_isPanDragging = NO;
			_didCancelTouchesForCurrentDrag = NO;
			if (_spinnerY != 0.0) {
				[_scrollBinder stopResidualMomentumOnPinned];
				[_scrollBinder clear];
				[self settleOnTouchReleaseCancelled:cancelled];
			} else if (gesture.state == UIGestureRecognizerStateEnded && [self shouldAutoLoadMore] && _scrollBinder.hasTrackedScrolls) {
				__weak RNPullToRefresh *weakSelf = self;
				[_scrollBinder beginWatchingAutoLoadMoreFlingWithGeneration:_motionDriver.generation
				                                          currentGeneration:^NSUInteger{
					                                          RNPullToRefresh *strongSelf = weakSelf;
					                                          return strongSelf != nil ? strongSelf->_motionDriver.generation : NSUIntegerMax;
				                                          }];
			} else {
				[_scrollBinder clear];
				[self settleOnTouchReleaseCancelled:cancelled];
			}
			break;
		}
		default:
			break;
	}
}

#pragma mark - UIGestureRecognizerDelegate

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gestureRecognizer {
	if (gestureRecognizer != _panGesture) {
		return YES;
	}
	if (self.header == nil && self.footer == nil && fabs(_spinnerY) < kRNFloatEpsilon) {
		return NO;
	}
	CGPoint velocity = [_panGesture velocityInView:self.window ?: self];
	if (fabs(velocity.y) < 0.01 || fabs(velocity.x) > fabs(velocity.y)) {
		return NO;
	}
	if ([self isTouchInsideExclusiveVerticalChild:_panGesture]) {
		return NO;
	}
	return YES;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	if (gestureRecognizer != _panGesture) {
		return NO;
	}
	if ([otherGestureRecognizer isKindOfClass:[UIScreenEdgePanGestureRecognizer class]]) {
		return NO;
	}
	UIView *otherView = otherGestureRecognizer.view;
	if (otherView == nil) {
		return NO;
	}
	BOOL related = [otherView isDescendantOfView:self] || [self isDescendantOfView:otherView];
	if (!related) {
		return NO;
	}
	if ([otherView isKindOfClass:[UIScrollView class]]) {
		UIScrollView *scrollView = (UIScrollView *)otherView;
		if ([self isHorizontalOnlyScrollView:scrollView]) {
			return NO;
		}
		return YES;
	}
	if ([otherGestureRecognizer isKindOfClass:[UITapGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UILongPressGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UISwipeGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UIPinchGestureRecognizer class]]
		|| [otherGestureRecognizer isKindOfClass:[UIRotationGestureRecognizer class]]) {
		return NO;
	}
	return YES;
}

#pragma mark - RNPullToRefreshScrollBinderDelegate

- (BOOL)scrollBinderIsPanDragging:(RNPullToRefreshScrollBinder *)binder {
	return _isPanDragging;
}

- (CGFloat)scrollBinderCurrentSpinnerY:(RNPullToRefreshScrollBinder *)binder {
	return _spinnerY;
}

- (BOOL)scrollBinderShouldClampTopBounce:(RNPullToRefreshScrollBinder *)binder {
	return [self canPullHeader] && ![self canAncestorScrollVertically:-1];
}

- (BOOL)scrollBinderShouldClampBottomBounce:(RNPullToRefreshScrollBinder *)binder {
	return [self canPullFooter] && [self allowFooterDrag] && ![self canAncestorScrollVertically:1];
}

- (BOOL)scrollBinderShouldTriggerAutoLoadMore:(RNPullToRefreshScrollBinder *)binder {
	return [self shouldAutoLoadMore] && ![self canContentScrollVertically:1] && ![self canAncestorScrollVertically:1];
}

- (void)scrollBinderDidTriggerAutoLoadMore:(RNPullToRefreshScrollBinder *)binder {
	[self beginFooterRefreshingWithSource:RNRefreshTriggerSourceAutoLoadMore];
}

#pragma mark - Target resolution & ancestor queries

- (nullable UIScrollView *)findNearestAncestorVerticalScrollView {
	UIView *cursor = self.superview;
	while (cursor != nil) {
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (![self isHorizontalOnlyScrollView:scrollView]) {
				return scrollView;
			}
		}
		cursor = cursor.superview;
	}
	return nil;
}

- (BOOL)canAncestorScrollVertically:(NSInteger)direction {
	if (SDCXCanAncestorContainerDrag(self, direction)) {
		return YES;
	}
	UIScrollView *ancestorScroll = [self findNearestAncestorVerticalScrollView];
	if (ancestorScroll == nil) {
		return NO;
	}
	if (direction < 0) {
		return ancestorScroll.contentOffset.y > SDCXScrollViewMinOffsetY(ancestorScroll) + 0.01;
	}
	if (direction > 0) {
		return ancestorScroll.contentOffset.y < SDCXScrollViewMaxOffsetY(ancestorScroll) - 0.01;
	}
	return NO;
}

- (BOOL)canContentScrollVertically:(NSInteger)direction {
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		BOOL protocolHandled = NO;
		BOOL protocolResult = SDCXViewCanScrollVertically(subview, direction, &protocolHandled);
		if (protocolHandled) {
			return protocolResult;
		}
	}
	UIScrollView *activeScroll = [self sdcx_activeScrollView];
	if (activeScroll == nil) {
		return NO;
	}
	if (direction < 0) {
		return activeScroll.contentOffset.y > SDCXScrollViewMinOffsetY(activeScroll) + 0.01;
	}
	if (direction > 0) {
		return activeScroll.contentOffset.y < SDCXScrollViewMaxOffsetY(activeScroll) - 0.01;
	}
	return NO;
}

- (BOOL)isHorizontalOnlyScrollView:(UIScrollView *)scrollView {
	return SDCXScrollViewIsHorizontalOnly(scrollView);
}

- (BOOL)isTouchInsideExclusiveVerticalChild:(UIGestureRecognizer *)gesture {
	CGPoint touchPoint = [gesture locationInView:self];
	UIView *hitView = nil;
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		CGPoint localPoint = [self convertPoint:touchPoint toView:subview];
		hitView = [subview hitTest:localPoint withEvent:nil];
		if (hitView != nil) {
			break;
		}
	}
	return SDCXIsTouchInsideExclusiveVertical(self, hitView);
}

- (void)cacheRootView {
	if (_reactRootView == nil) {
		_reactRootView = SDCXFindReactSurfaceView(self);
	}
}

- (void)cancelRootViewTouches {
	[self cacheRootView];
	SDCXCancelReactSurfaceTouches(_reactRootView);
}

#pragma mark - SDCXScrollableComposite & SDCXOverscrollOwner

- (SDCXOverscrollOwnership)sdcx_overscrollOwnership {
	SDCXOverscrollOwnership ownership = SDCXOverscrollOwnershipNone;
	if (self.header != nil) {
		ownership |= SDCXOverscrollOwnershipTop;
	}
	if (self.footer != nil) {
		ownership |= SDCXOverscrollOwnershipBottom;
	}
	return ownership;
}

- (BOOL)sdcx_overscrollHandledExternally {
	return YES;
}

- (nullable UIScrollView *)sdcx_activeScrollView {
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		UIScrollView *active = SDCXViewActiveScrollView(subview);
		if (active != nil) {
			return active;
		}
	}
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		UIScrollView *found = SDCXFindVisibleVerticalScrollView(self, subview);
		if (found != nil) {
			return found;
		}
	}
	return nil;
}

- (BOOL)sdcx_canScrollVertically:(NSInteger)direction {
	return [self canContentScrollVertically:direction];
}

- (BOOL)sdcx_isContentFillViewport {
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		BOOL protocolHandled = NO;
		BOOL protocolResult = SDCXViewIsContentFillViewport(subview, &protocolHandled);
		if (protocolHandled) {
			return protocolResult;
		}
	}
	UIScrollView *activeScroll = [self sdcx_activeScrollView];
	if (activeScroll == nil) {
		return NO;
	}
	UIEdgeInsets inset = SDCXScrollViewEffectiveInset(activeScroll);
	CGFloat totalHeight = inset.top + activeScroll.contentSize.height + inset.bottom;
	return totalHeight >= activeScroll.bounds.size.height - 0.01;
}

- (void)sdcx_scrollToTopAnimated:(BOOL)animated {
	for (UIView *subview in [self.subviews reverseObjectEnumerator]) {
		if (subview == self.header || subview == self.footer) {
			continue;
		}
		if (SDCXViewScrollToTop(subview, animated)) {
			return;
		}
	}
	UIScrollView *activeScroll = [self sdcx_activeScrollView];
	if (activeScroll != nil) {
		CGPoint topOffset = CGPointMake(activeScroll.contentOffset.x, SDCXScrollViewMinOffsetY(activeScroll));
		[activeScroll setContentOffset:topOffset animated:animated];
	}
}

- (CGFloat)sdcx_ensureViewVisible:(UIView *)targetView extraBottom:(CGFloat)extraBottom animated:(BOOL)animated {
	return SDCXEnsureViewVisibleInContainer(self, targetView, extraBottom, animated);
}

@end
