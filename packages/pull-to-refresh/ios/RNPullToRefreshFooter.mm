#import "RNPullToRefreshFooter.h"
#import "RNRefreshState.h"
#import "RNRefreshOffsetChangedEvent.h"

#import <react/renderer/components/pulltorefresh/PullToRefreshFooterComponentDescriptor.h>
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

@implementation RNPullToRefreshFooter {
	PullToRefreshFooterShadowNode::ConcreteState::Shared _shadowState;
	__weak id<RNPullToRefreshHost> _host;
	BOOL _refreshingRequested;
	BOOL _noMoreData;
	BOOL _manual;
	RNRefreshState _footerState;
	CGFloat _lastReportedOffset;
	CGFloat _pendingContainerHeight;
	CGFloat _reportedContainerHeight;
}

// Needed because of this: https://github.com/facebook/react-native/pull/37274
+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<PullToRefreshFooterComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const PullToRefreshFooterProps>();
		_props = defaultProps;
		_footerState = RNRefreshStateIdle;
		_noMoreData = NO;
		_manual = NO;
		_lastReportedOffset = -1.0;
		_pendingContainerHeight = -1.0;
		_reportedContainerHeight = -1.0;
		self.hidden = YES;
	}
	return self;
}

- (void)prepareForRecycle {
	[super prepareForRecycle];
	_host = nil;
	_shadowState.reset();
	_refreshingRequested = NO;
	_noMoreData = NO;
	_manual = NO;
	_footerState = RNRefreshStateIdle;
	_lastReportedOffset = -1.0;
	_pendingContainerHeight = -1.0;
	_reportedContainerHeight = -1.0;
	self.hidden = YES;
}

- (void)updateState:(const facebook::react::State::Shared &)state oldState:(const facebook::react::State::Shared &)oldState {
	[super updateState:state oldState:oldState];
	_shadowState = std::static_pointer_cast<PullToRefreshFooterShadowNode::ConcreteState const>(state);
	_reportedContainerHeight = -1.0;
	if (_pendingContainerHeight > 0.0) {
		[self updateContainerHeight:_pendingContainerHeight];
	}
}

- (void)updateLayoutMetrics:(const facebook::react::LayoutMetrics &)layoutMetrics oldLayoutMetrics:(const facebook::react::LayoutMetrics &)oldLayoutMetrics {
	[super updateLayoutMetrics:layoutMetrics oldLayoutMetrics:oldLayoutMetrics];
	CGFloat nextHeight = layoutMetrics.frame.size.height;
	if (fabs(nextHeight - oldLayoutMetrics.frame.size.height) > 0.01) {
		[_host footerDidChangeHeight:nextHeight];
	}
}

- (void)updateProps:(const facebook::react::Props::Shared &)props oldProps:(const facebook::react::Props::Shared &)oldProps {
	const auto &oldViewProps = static_cast<const PullToRefreshFooterProps &>(*_props);
	const auto &newViewProps = static_cast<const PullToRefreshFooterProps &>(*props);

	if (newViewProps.refreshing != oldViewProps.refreshing) {
		[self setRefreshingRequestedValue:newViewProps.refreshing];
	}

	if (newViewProps.noMoreData != oldViewProps.noMoreData) {
		_noMoreData = newViewProps.noMoreData;
		[_host footerDidChangeNoMoreData:_noMoreData];
	}

	if (newViewProps.manual != oldViewProps.manual) {
		_manual = newViewProps.manual;
		[_host footerDidChangeManual:_manual];
	}

	[super updateProps:props oldProps:oldProps];
}

- (void)layoutSubviews {
	[super layoutSubviews];
	if (self.backgroundColor == nil) {
		self.backgroundColor = [UIColor clearColor];
	}
	if (self.bounds.size.height > 0.0) {
		[_host footerDidChangeHeight:self.bounds.size.height];
	}
}

- (BOOL)pointInside:(CGPoint)point withEvent:(UIEvent *)event {
	if (_host == nil || ![_host isFooterInteractive]) {
		return NO;
	}
	return [super pointInside:point withEvent:event];
}

#pragma mark - Host lifecycle

- (void)attachHost:(id<RNPullToRefreshHost>)host {
	_host = host;
}

- (void)detachHost:(id<RNPullToRefreshHost>)host {
	if (_host == host) {
		_host = nil;
	}
}

- (BOOL)isRefreshing {
	return _footerState == RNRefreshStateRefreshing;
}

- (BOOL)refreshingRequested {
	return _refreshingRequested;
}

- (BOOL)noMoreData {
	return _noMoreData;
}

- (BOOL)manual {
	return _manual;
}

- (RNRefreshState)footerState {
	return _footerState;
}

- (void)updateContainerHeight:(CGFloat)containerHeight {
	if (containerHeight <= 0.0) {
		return;
	}
	_pendingContainerHeight = containerHeight;
	if (!_shadowState || fabs(containerHeight - _reportedContainerHeight) < 0.1) {
		return;
	}
	_reportedContainerHeight = containerHeight;
	auto capturedHeight = static_cast<double>(containerHeight);
	_shadowState->updateState(
		[capturedHeight](PullToRefreshFooterShadowNode::ConcreteState::Data const &oldData)
			-> PullToRefreshFooterShadowNode::ConcreteState::SharedData {
			if (fabs(oldData.contentHeight - capturedHeight) < 0.1) {
				return nullptr;
			}
			auto newData = oldData;
			newData.contentHeight = capturedHeight;
			return std::make_shared<PullToRefreshFooterShadowNode::ConcreteState::Data const>(newData);
		});
}

- (void)dispatchStateChanged:(RNRefreshState)nextState {
	if (_footerState == nextState) {
		return;
	}
	_footerState = nextState;
	if (_eventEmitter) {
		static_cast<const PullToRefreshFooterEventEmitter &>(*_eventEmitter).onStateChanged({
			.state = static_cast<int>(nextState),
		});
	}
}

- (void)dispatchRefresh {
	if (_eventEmitter) {
		static_cast<const PullToRefreshFooterEventEmitter &>(*_eventEmitter).onRefresh({});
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
		static_cast<const PullToRefreshFooterEventEmitter &>(*_eventEmitter).onOffsetChanged({
			.offset = static_cast<float>(clamped),
		});
	}
}

- (void)resetTransientState {
	_lastReportedOffset = -1.0;
	[self dispatchStateChanged:RNRefreshStateIdle];
}

#pragma mark - Native commands

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	if ([commandName isEqualToString:@"setNativeRefreshing"]) {
		if (args.count < 1 || ![args[0] isKindOfClass:[NSNumber class]]) {
#if RCT_DEBUG
			RCTLogError(
				@"%@ command %@ received invalid arguments, expected [boolean].",
				@"PullToRefreshFooter",
				commandName);
#endif
			return;
		}

		BOOL refreshing = [(NSNumber *)args[0] boolValue];
		[self setRefreshingRequestedValue:refreshing];
		return;
	}

#if RCT_DEBUG
	RCTLogError(@"%@ received command %@, which is not a supported command.", @"PullToRefreshFooter", commandName);
#endif
}

- (void)setRefreshingRequestedValue:(BOOL)refreshing {
	_refreshingRequested = refreshing;
	[_host footerDidRequestRefreshing:refreshing];
}

@end
