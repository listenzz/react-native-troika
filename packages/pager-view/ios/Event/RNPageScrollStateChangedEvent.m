#import "RNPageScrollStateChangedEvent.h"
#import <React/UIView+React.h>

@implementation RNPageScrollStateChangedEvent {
	NSString *_state;
}

@synthesize viewTag = _viewTag;

+ (NSString *)moduleDotMethod {
	return @"RCTEventEmitter.receiveEvent";
}

RCT_NOT_IMPLEMENTED(- (instancetype)init)

- (instancetype)initWithViewTag:(NSNumber *)viewTag state:(NSString *)state {
	if (self = [super init]) {
		_viewTag = viewTag;
		_state = [state copy];
	}
	return self;
}

- (NSString *)eventName {
	return @"onPageScrollStateChanged";
}

- (BOOL)canCoalesce {
	return NO;
}

- (uint16_t)coalescingKey {
	return 0;
}

- (NSArray *)arguments {
	return @[
		self.viewTag,
		RCTNormalizeInputEventName(self.eventName),
		@{
			@"pageScrollState": _state ?: @"idle",
		},
	];
}

- (id<RCTEvent>)coalesceWithEvent:(id<RCTEvent>)newEvent {
	return newEvent;
}

@end
