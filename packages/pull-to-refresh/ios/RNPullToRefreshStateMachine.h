#import <Foundation/Foundation.h>
#import "RNRefreshState.h"

@class RNPullToRefreshHeader;
@class RNPullToRefreshFooter;

NS_ASSUME_NONNULL_BEGIN

@interface RNPullToRefreshStateMachine : NSObject

@property (nonatomic, assign, readonly) RNRefreshState headerState;
@property (nonatomic, assign, readonly) RNRefreshState footerState;

- (void)reset;
- (void)setHeaderState:(RNRefreshState)nextState header:(nullable RNPullToRefreshHeader *)header;
- (void)setFooterState:(RNRefreshState)nextState footer:(nullable RNPullToRefreshFooter *)footer;

- (BOOL)canPullHeader:(nullable RNPullToRefreshHeader *)header;
- (BOOL)canPullFooter:(nullable RNPullToRefreshFooter *)footer;
- (BOOL)allowFooterDrag:(nullable RNPullToRefreshFooter *)footer contentFillViewport:(BOOL)contentFillViewport;
- (BOOL)shouldAutoLoadMore:(nullable RNPullToRefreshFooter *)footer contentFillViewport:(BOOL)contentFillViewport;

- (BOOL)isHeaderInteractiveForSpinnerY:(CGFloat)spinnerY;
- (BOOL)isFooterInteractiveForSpinnerY:(CGFloat)spinnerY;

@end

NS_ASSUME_NONNULL_END
