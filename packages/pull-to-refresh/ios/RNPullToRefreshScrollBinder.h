#import <UIKit/UIKit.h>

@class RNPullToRefreshScrollBinder;

NS_ASSUME_NONNULL_BEGIN

@protocol RNPullToRefreshScrollBinderDelegate <NSObject>
- (BOOL)scrollBinderIsPanDragging:(RNPullToRefreshScrollBinder *)binder;
- (CGFloat)scrollBinderCurrentSpinnerY:(RNPullToRefreshScrollBinder *)binder;
- (BOOL)scrollBinderShouldClampTopBounce:(RNPullToRefreshScrollBinder *)binder;
- (BOOL)scrollBinderShouldClampBottomBounce:(RNPullToRefreshScrollBinder *)binder;
- (BOOL)scrollBinderShouldTriggerAutoLoadMore:(RNPullToRefreshScrollBinder *)binder;
- (void)scrollBinderDidTriggerAutoLoadMore:(RNPullToRefreshScrollBinder *)binder;
@end

@interface RNPullToRefreshScrollBinder : NSObject

@property (nonatomic, weak, nullable) id<RNPullToRefreshScrollBinderDelegate> delegate;
@property (nonatomic, assign, readonly) BOOL hasTrackedScrolls;

- (void)rebuildForHost:(UIView *)host
               gesture:(UIGestureRecognizer *)gesture
        ancestorScroll:(nullable UIScrollView *)ancestorScroll
          activeScroll:(nullable UIScrollView *)activeScroll
         excludedViews:(NSArray<UIView *> *)excludedViews;

- (void)clear;
- (void)setPinning:(BOOL)pinning clampEdge:(NSInteger)clampEdge;
- (void)enforcePinned;
- (void)stopResidualMomentumOnPinned;
- (void)beginWatchingAutoLoadMoreFlingWithGeneration:(NSUInteger)generation
                                  currentGeneration:(NSUInteger (^)(void))currentGeneration;
- (void)stopWatchingAutoLoadMoreFling;

@end

NS_ASSUME_NONNULL_END
