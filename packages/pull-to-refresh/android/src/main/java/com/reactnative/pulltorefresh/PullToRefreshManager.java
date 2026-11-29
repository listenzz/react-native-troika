package com.reactnative.pulltorefresh;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.uimanager.ReactStylesDiffMap;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewGroupManager;
import com.facebook.react.uimanager.ViewManagerDelegate;
import com.facebook.react.uimanager.ViewProps;
import com.facebook.react.uimanager.annotations.ReactProp;
import com.facebook.react.viewmanagers.PullToRefreshManagerDelegate;
import com.facebook.react.viewmanagers.PullToRefreshManagerInterface;

public class PullToRefreshManager extends ViewGroupManager<PullToRefresh> implements PullToRefreshManagerInterface<PullToRefresh> {
	public final static String REACT_CLASS = "PullToRefresh";

	private final PullToRefreshManagerDelegate<PullToRefresh, PullToRefreshManager> mDelegate =
		new PullToRefreshManagerDelegate<PullToRefresh, PullToRefreshManager>(this) {
			@Override
			public void setProperty(PullToRefresh view, String propName, @Nullable Object value) {
				if (ViewProps.OVERFLOW.equals(propName)) {
					setOverflow(view, value instanceof String ? (String) value : null);
					return;
				}
				super.setProperty(view, propName, value);
			}
		};

	@Override
	protected ViewManagerDelegate<PullToRefresh> getDelegate() {
		return mDelegate;
	}

	@NonNull
	@Override
	public String getName() {
		return REACT_CLASS;
	}

	@NonNull
	@Override
	protected PullToRefresh createViewInstance(@NonNull ThemedReactContext reactContext) {
		return new PullToRefresh(reactContext);
	}

	@ReactProp(name = ViewProps.OVERFLOW)
	public void setOverflow(PullToRefresh view, @Nullable String overflow) {
		view.setOverflow(overflow != null ? overflow : ViewProps.HIDDEN);
	}

	@Override
	public void setRequestDisallowInterceptTouchEvent(PullToRefresh view, boolean value) {
		view.setShouldRequestDisallowInterceptTouchEvent(value);
	}

	@Nullable
	@Override
	public Object updateState(@NonNull PullToRefresh view, ReactStylesDiffMap props, StateWrapper stateWrapper) {
		view.setStateWrapper(stateWrapper);
		return super.updateState(view, props, stateWrapper);
	}
}
