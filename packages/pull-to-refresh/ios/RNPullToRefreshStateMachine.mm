#import "RNPullToRefreshStateMachine.h"
#import "RNPullToRefreshHeader.h"
#import "RNPullToRefreshFooter.h"

@implementation RNPullToRefreshStateMachine

- (instancetype)init {
	if (self = [super init]) {
		_headerState = RNRefreshStateIdle;
		_footerState = RNRefreshStateIdle;
	}
	return self;
}

- (void)reset {
	_headerState = RNRefreshStateIdle;
	_footerState = RNRefreshStateIdle;
}

- (void)setHeaderState:(RNRefreshState)nextState header:(nullable RNPullToRefreshHeader *)header {
	if (_headerState == nextState) {
		return;
	}
	_headerState = nextState;
	[header dispatchStateChanged:nextState];
}

- (void)setFooterState:(RNRefreshState)nextState footer:(nullable RNPullToRefreshFooter *)footer {
	if (_footerState == nextState) {
		return;
	}
	_footerState = nextState;
	[footer dispatchStateChanged:nextState];
}

- (BOOL)canPullHeader:(nullable RNPullToRefreshHeader *)header {
	return header != nil && _footerState != RNRefreshStateRefreshing;
}

- (BOOL)canPullFooter:(nullable RNPullToRefreshFooter *)footer {
	return footer != nil && _headerState != RNRefreshStateRefreshing;
}

- (BOOL)allowFooterDrag:(nullable RNPullToRefreshFooter *)footer contentFillViewport:(BOOL)contentFillViewport {
	if (footer == nil) {
		return NO;
	}
	return footer.manual
		|| footer.noMoreData
		|| _footerState == RNRefreshStateRefreshing
		|| contentFillViewport;
}

- (BOOL)shouldAutoLoadMore:(nullable RNPullToRefreshFooter *)footer contentFillViewport:(BOOL)contentFillViewport {
	return footer != nil
		&& !footer.manual
		&& !footer.noMoreData
		&& _footerState == RNRefreshStateIdle
		&& _headerState != RNRefreshStateRefreshing
		&& contentFillViewport;
}

- (BOOL)isHeaderInteractiveForSpinnerY:(CGFloat)spinnerY {
	return spinnerY > 0.0 || _headerState == RNRefreshStateRefreshing;
}

- (BOOL)isFooterInteractiveForSpinnerY:(CGFloat)spinnerY {
	return spinnerY < 0.0 || _footerState == RNRefreshStateRefreshing;
}

@end
