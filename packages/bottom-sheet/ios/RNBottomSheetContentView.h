#import <React/RCTViewComponentView.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNBottomSheetContentView : RCTViewComponentView

- (void)updateContentOffset:(CGFloat)contentOffset;
- (void)updateContentOffset:(CGFloat)contentOffset force:(BOOL)force;

@end

NS_ASSUME_NONNULL_END
