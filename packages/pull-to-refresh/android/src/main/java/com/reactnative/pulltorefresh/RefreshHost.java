package com.reactnative.pulltorefresh;

interface RefreshHost {
	void onHeaderRefreshingRequested(boolean refreshing);

	void onHeaderProgressViewOffsetChanged(float offsetDp);

	void onHeaderHeightChanged(int heightPx);

	boolean isHeaderInteractive();

	void onFooterRefreshingRequested(boolean refreshing);

	void onFooterNoMoreDataChanged(boolean noMoreData);

	void onFooterManualChanged(boolean manual);

	void onFooterHeightChanged(int heightPx);

	boolean isFooterInteractive();
}
