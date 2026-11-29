package com.reactnative.pulltorefresh;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.views.view.ReactViewGroup;

import java.lang.ref.WeakReference;

public class PullToRefreshFooter extends ReactViewGroup {
	@Nullable
	private WeakReference<RefreshHost> mHostRef;
	@Nullable
	private StateWrapper mStateWrapper;
	@Nullable
	private OnRefreshChangeListener mOnRefreshChangeListener;

	private boolean mRefreshingRequested = false;
	private boolean mNoMoreData = false;
	private boolean mManual = false;
	private PullToRefreshState mState = PullToRefreshState.Idle;
	private int mLastReportedOffsetPx = -1;
	private int mPendingContainerHeightPx = -1;
	private int mReportedContainerHeightPx = -1;

	public PullToRefreshFooter(Context context) {
		super(context);
		setVisibility(INVISIBLE);
	}

	public void setOnRefreshChangeListener(@Nullable OnRefreshChangeListener listener) {
		mOnRefreshChangeListener = listener;
	}

	public void setStateWrapper(@Nullable StateWrapper stateWrapper) {
		mStateWrapper = stateWrapper;
		if (stateWrapper == null) {
			mReportedContainerHeightPx = -1;
			return;
		}
		if (mPendingContainerHeightPx > 0) {
			ReadableMap currentState = stateWrapper.getStateData();
			if (currentState != null && currentState.hasKey("contentHeight")) {
				double stateDip = currentState.getDouble("contentHeight");
				double localDip = PixelUtil.toDIPFromPixel(mPendingContainerHeightPx);
				if (Math.abs(stateDip - localDip) < 0.1) {
					mReportedContainerHeightPx = mPendingContainerHeightPx;
					return;
				}
			}
			mReportedContainerHeightPx = -1;
			updateContainerHeight(mPendingContainerHeightPx);
		}
	}

	public void setRefreshing(boolean refreshing) {
		mRefreshingRequested = refreshing;
		RefreshHost host = getHost();
		if (host != null) {
			host.onFooterRefreshingRequested(refreshing);
		}
	}

	public void setNoMoreData(boolean noMoreData) {
		mNoMoreData = noMoreData;
		RefreshHost host = getHost();
		if (host != null) {
			host.onFooterNoMoreDataChanged(noMoreData);
		}
	}

	public void setManual(boolean manual) {
		mManual = manual;
		RefreshHost host = getHost();
		if (host != null) {
			host.onFooterManualChanged(manual);
		}
	}

	void attachHost(@NonNull RefreshHost host) {
		mHostRef = new WeakReference<>(host);
	}

	void detachHost(@NonNull RefreshHost host) {
		if (getHost() == host) {
			mHostRef = null;
		}
	}

	@Nullable
	private RefreshHost getHost() {
		return mHostRef != null ? mHostRef.get() : null;
	}

	boolean isRefreshingRequested() {
		return mRefreshingRequested;
	}

	boolean isNoMoreData() {
		return mNoMoreData;
	}

	boolean isManual() {
		return mManual;
	}

	PullToRefreshState getFooterState() {
		return mState;
	}

	void updateContainerHeight(int containerHeightPx) {
		if (containerHeightPx <= 0) {
			return;
		}
		mPendingContainerHeightPx = containerHeightPx;
		if (mStateWrapper == null || containerHeightPx == mReportedContainerHeightPx) {
			return;
		}
		mReportedContainerHeightPx = containerHeightPx;
		WritableMap map = Arguments.createMap();
		map.putDouble("contentHeight", PixelUtil.toDIPFromPixel(containerHeightPx));
		mStateWrapper.updateState(map);
	}

	void dispatchStateChanged(@NonNull PullToRefreshState nextState) {
		if (mState == nextState) {
			return;
		}
		mState = nextState;
		if (mOnRefreshChangeListener != null) {
			mOnRefreshChangeListener.onStateChanged(nextState);
		}
	}

	void dispatchRefresh() {
		if (mOnRefreshChangeListener != null) {
			mOnRefreshChangeListener.onRefresh();
		}
	}

	void dispatchOffsetChanged(int offsetPx) {
		int clamped = Math.max(0, offsetPx);
		if (clamped == mLastReportedOffsetPx) {
			return;
		}
		mLastReportedOffsetPx = clamped;
		if (mOnRefreshChangeListener != null) {
			mOnRefreshChangeListener.onOffsetChange(clamped);
		}
	}

	void resetTransientState() {
		mLastReportedOffsetPx = -1;
		dispatchStateChanged(PullToRefreshState.Idle);
	}

	@Override
	protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
		super.onSizeChanged(width, height, oldWidth, oldHeight);
		if (height != oldHeight) {
			RefreshHost host = getHost();
			if (host != null) {
				host.onFooterHeightChanged(height);
			}
		}
	}

	@NonNull
	@Override
	public PointerEvents getPointerEvents() {
		RefreshHost host = getHost();
		if (host != null && host.isFooterInteractive()) {
			return super.getPointerEvents();
		}
		return PointerEvents.NONE;
	}
}
