#import <React/RCTViewComponentView.h>
#import <UIKit/UIKit.h>
#import <React/RCTCustomPullToRefreshViewProtocol.h>
#import "RNPullToRefreshHost.h"

NS_ASSUME_NONNULL_BEGIN

@interface RNPullToRefreshFooter : RCTViewComponentView <RCTCustomPullToRefreshViewProtocol>

@property(nonatomic, readonly, getter=isRefreshing) BOOL refreshing;
@property(nonatomic, readonly) BOOL refreshingRequested;
@property(nonatomic, readonly) BOOL noMoreData;
@property(nonatomic, readonly) BOOL manual;
@property(nonatomic, readonly) RNRefreshState footerState;

- (void)attachHost:(id<RNPullToRefreshHost>)host;
- (void)detachHost:(id<RNPullToRefreshHost>)host;
- (void)updateContainerHeight:(CGFloat)containerHeight;
- (void)dispatchStateChanged:(RNRefreshState)nextState;
- (void)dispatchRefresh;
- (void)dispatchOffsetChanged:(CGFloat)offset;
- (void)resetTransientState;

@end

NS_ASSUME_NONNULL_END
