#import "RNPageScrollEvent.h"
#import <React/UIView+React.h>

@implementation RNPageScrollEvent {
	NSInteger _position;
	CGFloat _offset;
}

@synthesize viewTag = _viewTag;

+ (NSString *)moduleDotMethod {
	return @"RCTEventEmitter.receiveEvent";
}

RCT_NOT_IMPLEMENTED(- (instancetype)init)

- (instancetype)initWithViewTag:(NSNumber *)viewTag
                       position:(NSInteger)position
                         offset:(CGFloat)offset {
	if (self = [super init]) {
		_viewTag = viewTag;
		_position = position;
		_offset = offset;
	}
	return self;
}

- (NSString *)eventName {
	return @"onPageScroll";
}

- (BOOL)canCoalesce {
	return YES;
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
			@"offset": @(_offset),
		},
	];
}

- (id<RCTEvent>)coalesceWithEvent:(id<RCTEvent>)newEvent {
	return newEvent;
}

@end
