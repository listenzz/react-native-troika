#import "RNPageSelectedEvent.h"
#import <React/UIView+React.h>

@implementation RNPageSelectedEvent {
	NSInteger _position;
}

@synthesize viewTag = _viewTag;

+ (NSString *)moduleDotMethod {
	return @"RCTEventEmitter.receiveEvent";
}

RCT_NOT_IMPLEMENTED(- (instancetype)init)

- (instancetype)initWithViewTag:(NSNumber *)viewTag position:(NSInteger)position {
	if (self = [super init]) {
		_viewTag = viewTag;
		_position = position;
	}
	return self;
}

- (NSString *)eventName {
	return @"onPageSelected";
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
			@"position": @(_position),
		},
	];
}

- (id<RCTEvent>)coalesceWithEvent:(id<RCTEvent>)newEvent {
	return newEvent;
}

@end
