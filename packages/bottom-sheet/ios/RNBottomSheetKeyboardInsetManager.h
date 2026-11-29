#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNBottomSheetKeyboardInsetManager : NSObject

@property (nonatomic, weak, readonly, nullable) UIScrollView *trackedScrollView;

- (void)applyDesiredBottomInset:(CGFloat)desiredInset
                   toScrollView:(nullable UIScrollView *)scrollView
                    clampOffset:(BOOL)clampOffset;

- (void)resetWithClampOffset:(BOOL)clampOffset;

@end

NS_ASSUME_NONNULL_END
