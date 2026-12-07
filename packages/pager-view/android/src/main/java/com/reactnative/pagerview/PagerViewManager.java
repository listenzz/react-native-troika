package com.reactnative.pagerview;

import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.common.MapBuilder;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewGroupManager;
import com.facebook.react.uimanager.ViewManagerDelegate;
import com.facebook.react.viewmanagers.PagerViewManagerDelegate;
import com.facebook.react.viewmanagers.PagerViewManagerInterface;

import java.util.Map;

public class PagerViewManager extends ViewGroupManager<PagerView>
	implements PagerViewManagerInterface<PagerView> {

	public static final String REACT_CLASS = "PagerView";

	private final PagerViewManagerDelegate<PagerView, PagerViewManager> mDelegate =
		new PagerViewManagerDelegate<>(this);

	@NonNull
	@Override
	public String getName() {
		return REACT_CLASS;
	}

	@Override
	protected ViewManagerDelegate<PagerView> getDelegate() {
		return mDelegate;
	}

	@NonNull
	@Override
	protected PagerView createViewInstance(@NonNull ThemedReactContext reactContext) {
		return new PagerView(reactContext);
	}

	@Override
	public void receiveCommand(
		@NonNull PagerView root,
		String commandId,
		@Nullable ReadableArray args
	) {
		mDelegate.receiveCommand(root, commandId, args);
	}

	@Override
	public void addView(@NonNull PagerView parent, @NonNull View child, int index) {
		parent.addPage(child, index);
	}

	@Override
	public int getChildCount(@NonNull PagerView parent) {
		return parent.getPageCount();
	}

	@Nullable
	@Override
	public View getChildAt(@NonNull PagerView parent, int index) {
		return parent.getPageAt(index);
	}

	@Override
	public void removeViewAt(@NonNull PagerView parent, int index) {
		parent.removePageAt(index);
	}

	@Override
	public void removeView(@NonNull PagerView parent, @NonNull View view) {
		parent.removePage(view);
	}

	@Override
	public void removeAllViews(@NonNull PagerView parent) {
		parent.removeAllPages();
	}

	@Override
	public boolean needsCustomLayoutForChildren() {
		return false;
	}

	@Override
	public void setScrollEnabled(PagerView view, boolean value) {
		view.setScrollEnabled(value);
	}

	@Override
	public void setLayoutDirection(PagerView view, @Nullable String value) {
		view.setPagerLayoutDirection(value);
	}

	@Override
	public void setInitialPage(PagerView view, int value) {
		view.setInitialPage(value);
	}

	@Override
	public void setOrientation(PagerView view, @Nullable String value) {
		view.setOrientation(value);
	}

	@Override
	public void setPageMargin(PagerView view, float value) {
		view.setPageMarginPx(Math.max(0, Math.round(PixelUtil.toPixelFromDIP(value))));
	}

	@Override
	public void setOverScrollMode(PagerView view, @Nullable String value) {
		view.setPagerOverScrollMode(value);
	}

	@Override
	public void setOverdrag(PagerView view, boolean value) {
		view.setOverdrag(value);
	}

	@Override
	public void setKeyboardDismissMode(PagerView view, @Nullable String value) {
		view.setKeyboardDismissMode(value);
	}

	@Override
	public void setPage(PagerView view, int selectedPage) {
		view.navigateToPage(selectedPage, true);
	}

	@Override
	public void setPageWithoutAnimation(PagerView view, int selectedPage) {
		view.navigateToPage(selectedPage, false);
	}

	@Override
	public void setScrollEnabledImperatively(PagerView view, boolean scrollEnabled) {
		view.setScrollEnabled(scrollEnabled);
	}

	@Override
	public void onDropViewInstance(@NonNull PagerView view) {
		view.destroy();
		super.onDropViewInstance(view);
	}

	@Nullable
	@Override
	public Map<String, Object> getExportedCustomDirectEventTypeConstants() {
		return MapBuilder.<String, Object>builder()
			.put(
				PagerViewEvents.OnPageScrollEvent.NAME,
				MapBuilder.of("registrationName", PagerViewEvents.OnPageScrollEvent.JS_EVENT_NAME)
			)
			.put(
				PagerViewEvents.OnPageSelectedEvent.NAME,
				MapBuilder.of("registrationName", PagerViewEvents.OnPageSelectedEvent.JS_EVENT_NAME)
			)
			.put(
				PagerViewEvents.OnPageScrollStateChangedEvent.NAME,
				MapBuilder.of("registrationName", PagerViewEvents.OnPageScrollStateChangedEvent.JS_EVENT_NAME)
			)
			.build();
	}
}
