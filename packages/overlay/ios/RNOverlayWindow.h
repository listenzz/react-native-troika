#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNOverlayMetricsBlock)(CGRect frame, UIEdgeInsets insets);

@interface RNOverlayWindow : UIWindow

@property (nonatomic, copy, nullable) RNOverlayMetricsBlock onMetricsChange;

+ (nullable UIWindowScene *)activeWindowScene;
+ (nullable UIWindow *)primaryWindowInScene:(nullable UIWindowScene *)scene excludingWindow:(nullable UIWindow *)excluded;

- (instancetype)initWithWindowScene:(UIWindowScene *)windowScene;

@property (nonatomic, strong, readonly) UIView *containerView;

- (void)syncWithPrimaryWindow;
- (void)emitCurrentMetricsIfNeeded;

@end

NS_ASSUME_NONNULL_END
