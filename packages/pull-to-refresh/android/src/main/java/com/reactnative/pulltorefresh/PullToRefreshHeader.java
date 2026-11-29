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

public class PullToRefreshHeader extends ReactViewGroup {
	@Nullable
	private WeakReference<RefreshHost> mHostRef;
	@Nullable
	private StateWrapper mStateWrapper;
	@Nullable
	private OnRefreshChangeListener mOnRefreshChangeListener;

	private boolean mRefreshingRequested = false;
	private float mProgressViewOffsetDp = 0f;
	private PullToRefreshState mState = PullToRefreshState.Idle;
	private int mLastReportedOffsetPx = -1;
	private int mReportedHeaderHeightPx = -1;

	public PullToRefreshHeader(Context context) {
		super(context);
		setVisibility(INVISIBLE);
	}

	public void setOnRefreshChangeListener(@Nullable OnRefreshChangeListener listener) {
		mOnRefreshChangeListener = listener;
	}

	public void setStateWrapper(@Nullable StateWrapper stateWrapper) {
		mStateWrapper = stateWrapper;
		if (stateWrapper == null) {
			mReportedHeaderHeightPx = -1;
			return;
		}
		int heightPx = getHeight();
		if (heightPx > 0) {
			ReadableMap currentState = stateWrapper.getStateData();
			if (currentState != null && currentState.hasKey("headerHeight")) {
				double stateDip = currentState.getDouble("headerHeight");
				double localDip = PixelUtil.toDIPFromPixel(heightPx);
				if (Math.abs(stateDip - localDip) < 0.1) {
					mReportedHeaderHeightPx = heightPx;
					return;
				}
			}
			mReportedHeaderHeightPx = -1;
			syncHeaderHeightState(heightPx);
		}
	}

	public void setRefreshing(boolean refreshing) {
		mRefreshingRequested = refreshing;
		RefreshHost host = getHost();
		if (host != null) {
			host.onHeaderRefreshingRequested(refreshing);
		}
	}

	public void setProgressViewOffset(float offsetDp) {
		mProgressViewOffsetDp = offsetDp;
		RefreshHost host = getHost();
		if (host != null) {
			host.onHeaderProgressViewOffsetChanged(offsetDp);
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

	float getProgressViewOffsetDp() {
		return mProgressViewOffsetDp;
	}

	int getProgressViewOffsetPx() {
		return Math.round(PixelUtil.toPixelFromDIP(mProgressViewOffsetDp));
	}

	PullToRefreshState getHeaderState() {
		return mState;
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

	private void syncHeaderHeightState(int heightPx) {
		if (mStateWrapper == null || heightPx <= 0 || heightPx == mReportedHeaderHeightPx) {
			return;
		}
		mReportedHeaderHeightPx = heightPx;
		WritableMap map = Arguments.createMap();
		map.putDouble("headerHeight", PixelUtil.toDIPFromPixel(heightPx));
		mStateWrapper.updateState(map);
	}

	@Override
	protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
		super.onSizeChanged(width, height, oldWidth, oldHeight);
		if (height != oldHeight) {
			syncHeaderHeightState(height);
			RefreshHost host = getHost();
			if (host != null) {
				host.onHeaderHeightChanged(height);
			}
		}
	}

	@NonNull
	@Override
	public PointerEvents getPointerEvents() {
		RefreshHost host = getHost();
		if (host != null && host.isHeaderInteractive()) {
			return super.getPointerEvents();
		}
		return PointerEvents.NONE;
	}
}
