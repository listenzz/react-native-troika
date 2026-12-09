package com.reactnative.wheelpicker;

import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ViewParent;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.views.text.ReactFontManager;
import com.reactnative.wheelpicker.wheel.OnItemSelectedListener;
import com.reactnative.wheelpicker.wheel.WheelAdapter;
import com.reactnative.wheelpicker.wheel.WheelView;

import java.util.Collections;
import java.util.List;

public class PickerView extends FrameLayout implements WheelAdapter<String>, OnItemSelectedListener {

	private static final int DEFAULT_TEXT_COLOR = Color.BLACK;

	final WheelView wheelView;
	private final ReactContext reactContext;

	List<String> items = Collections.emptyList();
	int selectedIndex = 0;

	public PickerView(@NonNull ReactContext context) {
		super(context);
		reactContext = context;
		wheelView = new WheelView(context);
		LayoutParams layoutParams = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
		layoutParams.gravity = Gravity.CENTER;
		addView(wheelView, layoutParams);
		wheelView.setAdapter(this);
		wheelView.setOnItemSelectedListener(this);
		wheelView.setCyclic(false);

		setClipChildren(true);
	}

	@Override
	public boolean dispatchTouchEvent(MotionEvent event) {
		int action = event.getActionMasked();
		if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE) {
			requestParentDisallowInterceptTouchEvent(true);
		}

		boolean handled = super.dispatchTouchEvent(event);

		if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
			requestParentDisallowInterceptTouchEvent(false);
		}

		return handled;
	}

	private void requestParentDisallowInterceptTouchEvent(boolean disallowIntercept) {
		ViewParent parent = getParent();
		if (parent != null) {
			parent.requestDisallowInterceptTouchEvent(disallowIntercept);
		}
	}

	public void setItems(List<String> items) {
		if (this.items.equals(items)) {
			return;
		}
		this.items = items;
		wheelView.setAdapter(this);
		if (!items.isEmpty()) {
			int clamped = Math.max(0, Math.min(selectedIndex, items.size() - 1));
			this.selectedIndex = clamped;
			wheelView.setCurrentItem(clamped);
		}
	}

	public void setSelectedItem(int index) {
		int normalized = Math.max(0, index);
		if (selectedIndex == normalized) {
			return;
		}
		selectedIndex = normalized;
		wheelView.setCurrentItem(normalized);
	}

	public void setCyclic(boolean cyclic) {
		wheelView.setCyclic(cyclic);
	}

	public void setTextSize(int size) {
		wheelView.setTextSize(size);
	}

	public void setFontFamily(@Nullable String fontFamily) {
		if (fontFamily == null || fontFamily.isEmpty()) {
			wheelView.setTypeface(Typeface.DEFAULT);
			return;
		}
		// 自定义字体（如 assets/fonts/Figtree-*.ttf）须走 ReactFontManager，Typeface.create 找不到
		Typeface typeface =
				ReactFontManager.getInstance()
						.getTypeface(fontFamily, Typeface.NORMAL, reactContext.getAssets());
		wheelView.setTypeface(typeface);
	}

	public void setItemHeight(float height) {
		wheelView.setItemHeight(height);
	}

	public void setTextColorOut(@Nullable Integer textColorOut) {
		wheelView.setTextColorOut(textColorOut != null ? textColorOut : DEFAULT_TEXT_COLOR);
	}

	public void setTextColorCenter(@Nullable Integer textColorCenter) {
		wheelView.setTextColorCenter(textColorCenter != null ? textColorCenter : DEFAULT_TEXT_COLOR);
	}

	@Override
	public int getItemsCount() {
		return items.size();
	}

	@Override
	public String getItem(int index) {
		return items.get(index);
	}

	@Override
	public int indexOf(String o) {
		return items.indexOf(o);
	}

	@Override
	public void onItemSelected(int index) {
		if (index >= 0 && index < getItemsCount()) {
			selectedIndex = index;
			sentEvent(new OnItemSelectedEvent(UIManagerHelper.getSurfaceId(reactContext), getId(), index));
		}
	}

	void sentEvent(Event<?> event) {
		int viewId = getId();
		EventDispatcher eventDispatcher = UIManagerHelper.getEventDispatcherForReactTag(reactContext, viewId);
		if (eventDispatcher != null) {
			eventDispatcher.dispatchEvent(event);
		}
	}
}
