#import "RNPullToRefreshHeader.h"
#import "RNPullToRefresh.h"
#import "RNPullToRefreshScrollAdapter.h"
#import "RNRefreshState.h"
#import "RNRefreshOffsetChangedEvent.h"
#import <SDCXCoordination/SDCXScrollCoordination.h>

#import <react/renderer/components/pulltorefresh/PullToRefreshHeaderComponentDescriptor.h>
#import <react/renderer/components/pulltorefresh/EventEmitters.h>
#import <react/renderer/components/pulltorefresh/Props.h>
#import <react/renderer/components/pulltorefresh/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>
#import <React/RCTLog.h>

static void
RCTSendOffsetEventForNativeAnimations_DEPRECATED(NSInteger tag, CGFloat offset) {
	RNRefreshOffsetChangedEvent *event = [[RNRefreshOffsetChangedEvent alloc] initWithViewTag:@(tag) offset:offset];
	NSDictionary *userInfo = [NSDictionary dictionaryWithObjectsAndKeys:event, @"event", nil];
	[[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
													  object:nil
													userInfo:userInfo];
}

using namespace facebook::react;

@interface RNPullToRefreshHeader () <SDCXOverscrollOwner>
@end

@implementation RNPullToRefreshHeader {
	PullToRefreshHeaderShadowNode::ConcreteState::Shared _shadowState;
	__weak id<RNPullToRefreshHost> _host;
	RNPullToRefreshScrollAdapter *_scrollAdapter;
	BOOL _refreshingRequested;
	CGFloat _progressViewOffset;
	RNRefreshState _headerState;
	CGFloat _lastReportedOffset;
	CGFloat _reportedHeaderHeight;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<PullToRefreshHeaderComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const PullToRefreshHeaderProps>();
		_props = defaultProps;
		_headerState = RNRefreshStateIdle;
		_lastReportedOffset = -1.0;
		_reportedHeaderHeight = -1.0;
		self.hidden = YES;
	}
	return self;
}

- (void)prepareForRecycle {
	[super prepareForRecycle];
	[_scrollAdapter detach];
	_scrollAdapter = nil;
	_host = nil;
	_shadowState.reset();
	_refreshingRequested = NO;
	_progressViewOffset = 0.0;
	_headerState = RNRefreshStateIdle;
	_lastReportedOffset = -1.0;
	_reportedHeaderHeight = -1.0;
	self.hidden = YES;
	self.layer.mask = nil;
}

- (void)dealloc {
	[_scrollAdapter detach];
	_scrollAdapter = nil;
}

- (void)updateState:(const facebook::react::State::Shared &)state oldState:(const facebook::react::State::Shared &)oldState {
	[super updateState:state oldState:oldState];
	_shadowState = std::static_pointer_cast<PullToRefreshHeaderShadowNode::ConcreteState const>(state);
	[self syncHeaderHeightState:self.bounds.size.height];
}

- (void)updateLayoutMetrics:(const facebook::react::LayoutMetrics &)layoutMetrics oldLayoutMetrics:(const facebook::react::LayoutMetrics &)oldLayoutMetrics {
	[super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];
	CGFloat nextHeight = layoutMetrics.frame.size.height;
	if (fabs(nextHeight - oldLayoutMetrics.frame.size.height) > 0.01 || nextHeight != _reportedHeaderHeight) {
		[self syncHeaderHeightState:nextHeight];
		[_host headerDidChangeHeight:nextHeight];
	}
	if (_scrollAdapter != nil) {
		[_scrollAdapter handleHeaderLayoutChanged];
	}
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	const auto &oldViewProps = static_cast<const PullToRefreshHeaderProps &>(*_props);
	const auto &newViewProps = static_cast<const PullToRefreshHeaderProps &>(*props);

	if (newViewProps.refreshing != oldViewProps.refreshing) {
		[self setRefreshingRequestedValue:newViewProps.refreshing];
	}

	if (newViewProps.progressViewOffset != oldViewProps.progressViewOffset) {
		_progressViewOffset = newViewProps.progressViewOffset;
		[_host headerDidChangeProgressViewOffset:_progressViewOffset];
		[_scrollAdapter setProgressViewOffset:_progressViewOffset];
	}

	[super updateProps:props oldProps:oldProps];
}

- (void)layoutSubviews {
	[super layoutSubviews];

	if (self.backgroundColor == nil) {
		self.backgroundColor = [UIColor clearColor];
	}

	CGFloat height = self.bounds.size.height;
	if (height > 0.0) {
		[self syncHeaderHeightState:height];
		[_host headerDidChangeHeight:height];
	}

	[self ensureStandaloneAdapterIfNeeded];
	if (_scrollAdapter != nil) {
		[_scrollAdapter handleHeaderLayoutChanged];
	}
}

- (void)willMoveToWindow:(UIWindow *)newWindow {
	[super willMoveToWindow:newWindow];
	if (newWindow) {
		[self ensureStandaloneAdapterIfNeeded];
	}
	[_scrollAdapter handleWillMoveToWindow:newWindow];
}

- (BOOL)pointInside:(CGPoint)point withEvent:(UIEvent *)event {
	if (_host != nil) {
		if (![_host isHeaderInteractive]) {
			return NO;
		}
		return [super pointInside:point withEvent:event];
	}
	if (_headerState == RNRefreshStateIdle && self.hidden) {
		return NO;
	}
	return [super pointInside:point withEvent:event];
}

#pragma mark - Host lifecycle

- (void)attachHost:(id<RNPullToRefreshHost>)host {
	if (_scrollAdapter != nil) {
		[_scrollAdapter detach];
		_scrollAdapter = nil;
	}
	_host = host;
}

- (void)detachHost:(id<RNPullToRefreshHost>)host {
	if (_host == host) {
		_host = nil;
	}
}

- (BOOL)isRefreshing {
	return _headerState == RNRefreshStateRefreshing;
}

- (BOOL)refreshingRequested {
	return _refreshingRequested;
}

- (CGFloat)progressViewOffset {
	return _progressViewOffset;
}

- (RNRefreshState)headerState {
	return _headerState;
}

- (void)dispatchStateChanged:(RNRefreshState)nextState {
	if (_headerState == nextState) {
		return;
	}
	_headerState = nextState;
	if (_eventEmitter) {
		static_cast<const PullToRefreshHeaderEventEmitter &>(*_eventEmitter).onStateChanged({
			.state = static_cast<int>(nextState),
		});
	}
}

- (void)dispatchRefresh {
	if (_eventEmitter) {
		static_cast<const PullToRefreshHeaderEventEmitter &>(*_eventEmitter).onRefresh({});
	}
}

- (void)dispatchOffsetChanged:(CGFloat)offset {
	CGFloat clamped = fmax(0.0, offset);
	if (fabs(clamped - _lastReportedOffset) < 0.01) {
		return;
	}
	_lastReportedOffset = clamped;
	RCTSendOffsetEventForNativeAnimations_DEPRECATED(self.tag, clamped);
	if (_eventEmitter) {
		static_cast<const PullToRefreshHeaderEventEmitter &>(*_eventEmitter).onOffsetChanged({
			.offset = static_cast<float>(clamped),
		});
	}
}

- (void)resetTransientState {
	_lastReportedOffset = -1.0;
	[self dispatchStateChanged:RNRefreshStateIdle];
}

- (void)syncHeaderHeightState:(CGFloat)height {
	if (!_shadowState || height <= 0.0 || fabs(height - _reportedHeaderHeight) < 0.1) {
		return;
	}
	_reportedHeaderHeight = height;
	auto capturedHeight = static_cast<double>(height);
	_shadowState->updateState(
		[capturedHeight](PullToRefreshHeaderShadowNode::ConcreteState::Data const &oldData)
			-> PullToRefreshHeaderShadowNode::ConcreteState::SharedData {
			if (fabs(oldData.headerHeight - capturedHeight) < 0.1) {
				return nullptr;
			}
			auto newData = oldData;
			newData.headerHeight = capturedHeight;
			return std::make_shared<PullToRefreshHeaderShadowNode::ConcreteState::Data const>(newData);
		});
}

- (void)ensureStandaloneAdapterIfNeeded {
	if (_host != nil || _scrollAdapter != nil || self.superview == nil) {
		return;
	}
	UIView *cursor = self.superview;
	BOOL insideScrollViewWithoutContainer = NO;
	while (cursor != nil) {
		if ([cursor isKindOfClass:[RNPullToRefresh class]]) {
			return;
		}
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			insideScrollViewWithoutContainer = YES;
			break;
		}
		cursor = cursor.superview;
	}
	if (!insideScrollViewWithoutContainer) {
		return;
	}
	_scrollAdapter = [[RNPullToRefreshScrollAdapter alloc] initWithHeader:self];
	[_scrollAdapter setProgressViewOffset:_progressViewOffset];
	[_scrollAdapter attachToNearestScrollViewIfNeeded];
	if (_refreshingRequested) {
		[_scrollAdapter setRefreshingRequested:YES];
	}
}

#pragma mark - Native commands

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	if ([commandName isEqualToString:@"setNativeRefreshing"]) {
		if (args.count < 1 || ![args[0] isKindOfClass:[NSNumber class]]) {
#if RCT_DEBUG
			RCTLogError(
				@"%@ command %@ received invalid arguments, expected [boolean].",
				@"PullToRefreshHeader",
				commandName);
#endif
			return;
		}

		BOOL refreshing = [(NSNumber *)args[0] boolValue];
		[self setRefreshingRequestedValue:refreshing];
		return;
	}

#if RCT_DEBUG
	RCTLogError(@"%@ received command %@, which is not a supported command.", @"PullToRefreshHeader", commandName);
#endif
}

- (void)setRefreshingRequestedValue:(BOOL)refreshing {
	_refreshingRequested = refreshing;
	if (_host != nil) {
		[_host headerDidRequestRefreshing:refreshing];
	} else if (_scrollAdapter != nil) {
		[_scrollAdapter setRefreshingRequested:refreshing];
	}
}

#pragma mark - SDCXOverscrollOwner

- (SDCXOverscrollOwnership)sdcx_overscrollOwnership {
	return _scrollAdapter != nil ? SDCXOverscrollOwnershipTop : SDCXOverscrollOwnershipNone;
}

- (BOOL)sdcx_overscrollHandledExternally {
	return NO;
}

@end
