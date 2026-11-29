#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNBottomSheetMotionController : NSObject

@property (nonatomic, assign, readonly) BOOL isAnimating;
@property (nonatomic, assign, readonly) NSUInteger generation;

- (NSUInteger)advanceGeneration;

- (void)animateChild:(UIView *)child
               toTop:(CGFloat)targetTop
         onImmediate:(void (^)(void))onImmediate
             onStart:(void (^)(void))onStart
             onFrame:(void (^)(CGFloat presentationTop))onFrame
          onComplete:(void (^)(void))onComplete;

/// Stops any active animation and returns the visible presentation top if available (otherwise fallbackTop).
- (CGFloat)cancelWithChild:(nullable UIView *)child fallbackTop:(CGFloat)fallbackTop;

- (void)stopDisplayLink;

@end

NS_ASSUME_NONNULL_END
