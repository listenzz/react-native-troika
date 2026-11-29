package com.reactnative.pulltorefresh;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class PullToRefreshStateMachine {
	private PullToRefreshState mHeaderState = PullToRefreshState.Idle;
	private PullToRefreshState mFooterState = PullToRefreshState.Idle;

	@NonNull
	PullToRefreshState getHeaderState() {
		return mHeaderState;
	}

	@NonNull
	PullToRefreshState getFooterState() {
		return mFooterState;
	}

	void setHeaderState(@NonNull PullToRefreshState nextState, @Nullable PullToRefreshHeader header) {
		if (mHeaderState == nextState) {
			return;
		}
		mHeaderState = nextState;
		if (header != null) {
			header.dispatchStateChanged(nextState);
		}
	}

	void setFooterState(@NonNull PullToRefreshState nextState, @Nullable PullToRefreshFooter footer) {
		if (mFooterState == nextState) {
			return;
		}
		mFooterState = nextState;
		if (footer != null) {
			footer.dispatchStateChanged(nextState);
		}
	}

	boolean canPullHeader(@Nullable PullToRefreshHeader header) {
		return header != null && mFooterState != PullToRefreshState.Refreshing;
	}

	boolean canPullFooter(@Nullable PullToRefreshFooter footer) {
		return footer != null && mHeaderState != PullToRefreshState.Refreshing;
	}

	boolean shouldAutoLoadMore(@Nullable PullToRefreshFooter footer, boolean contentFillViewport) {
		return footer != null
			&& !footer.isManual()
			&& !footer.isNoMoreData()
			&& mFooterState == PullToRefreshState.Idle
			&& mHeaderState != PullToRefreshState.Refreshing
			&& contentFillViewport;
	}

	boolean isHeaderInteractive(float spinnerY) {
		return spinnerY > 0f || mHeaderState == PullToRefreshState.Refreshing;
	}

	boolean isFooterInteractive(float spinnerY) {
		return spinnerY < 0f || mFooterState == PullToRefreshState.Refreshing;
	}
}
