#import "RNKeyboardInsetsView.h"

NS_ASSUME_NONNULL_BEGIN

@interface RNKeyboardManualHandler : NSObject <RNKeyboardHandler>

- (instancetype)initWithKeyboardInsetsView:(RNKeyboardInsetsView *)view;
- (void)stopObservingFocusView;

@end

NS_ASSUME_NONNULL_END
