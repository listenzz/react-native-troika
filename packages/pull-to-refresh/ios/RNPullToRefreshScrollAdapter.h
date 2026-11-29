#import <UIKit/UIKit.h>
#import "RNRefreshState.h"

NS_ASSUME_NONNULL_BEGIN

@class RNPullToRefreshHeader;

@interface RNPullToRefreshScrollAdapter : NSObject

@property(nonatomic, weak, readonly, nullable) UIScrollView *scrollView;
@property(nonatomic, readonly) RNRefreshState state;

- (instancetype)initWithHeader:(RNPullToRefreshHeader *)header;
- (void)attachToNearestScrollViewIfNeeded;
- (void)setRefreshingRequested:(BOOL)refreshing;
- (void)setProgressViewOffset:(CGFloat)progressViewOffset;
- (void)handleHeaderLayoutChanged;
- (void)handleWillMoveToWindow:(nullable UIWindow *)newWindow;
- (void)detach;

@end

NS_ASSUME_NONNULL_END
