#import <React/RCTEventDispatcherProtocol.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNPageScrollEvent : NSObject <RCTEvent>

- (instancetype)initWithViewTag:(NSNumber *)viewTag
                       position:(NSInteger)position
                         offset:(CGFloat)offset;

@end

NS_ASSUME_NONNULL_END
