#import "RNKeyboardInsetsView.h"

NS_ASSUME_NONNULL_BEGIN

@interface RNKeyboardAutoHandler : NSObject <RNKeyboardHandler>

- (instancetype)initWithKeyboardInsetsView:(RNKeyboardInsetsView *)view;
- (BOOL)hasActiveKeyboardAvoidance;
- (BOOL)isKeyboardShown;
- (void)reapplyKeyboardAvoidanceForFocusView:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight;

@end

NS_ASSUME_NONNULL_END
