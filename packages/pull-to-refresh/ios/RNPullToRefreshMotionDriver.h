#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNPullToRefreshMotionDriver : NSObject

@property (nonatomic, assign, readonly) BOOL isAnimating;
@property (nonatomic, assign, readonly) CGFloat targetY;
@property (nonatomic, assign, readonly) NSUInteger generation;

- (void)animateFrom:(CGFloat)startY
                 to:(CGFloat)targetY
            onFrame:(void (^)(CGFloat spinnerY))onFrame
         onComplete:(void (^)(CGFloat targetY))onComplete;

- (void)cancel;

@end

NS_ASSUME_NONNULL_END
