package com.reactnative.overlay;

import android.annotation.SuppressLint;
import android.content.Context;
import android.util.AttributeSet;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.UIManager;
import com.facebook.react.runtime.ReactSurfaceView;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactPointerEventsView;
import com.facebook.react.uimanager.TouchTargetHelper;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.common.UIManagerType;

public class OverlayRootView extends FrameLayout {

	private boolean passThroughTouches = false;

	@Nullable
	private ReactSurfaceView reactSurfaceView;

	public OverlayRootView(Context context) {
		super(context);
	}

	public OverlayRootView(Context context, AttributeSet attrs) {
		super(context, attrs);
	}

	public OverlayRootView(Context context, AttributeSet attrs, int defStyle) {
		super(context, attrs, defStyle);
	}

	public void setPassThroughTouches(boolean passThroughTouches) {
		this.passThroughTouches = passThroughTouches;
	}

	public boolean isPassThroughTouches() {
		return passThroughTouches;
	}

	@SuppressLint("ClickableViewAccessibility")
	void attachSurfaceView(@Nullable View surfaceRoot) {
		if (surfaceRoot == null) {
			return;
		}
		addView(surfaceRoot, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
		reactSurfaceView = findReactSurfaceView(this);
		if (reactSurfaceView != null) {
			// 与 HBDRootView 保持一致：防止 ReactRootView 在无子节点消费 ACTION_DOWN 时，
			// 同时在 onInterceptTouchEvent 和 onTouchEvent 中重复向 JSTouchDispatcher 派发 DOWN。
			reactSurfaceView.setOnTouchListener((v, event) -> {
				int action = event.getAction() & MotionEvent.ACTION_MASK;
				return action == MotionEvent.ACTION_DOWN;
			});
		}
	}

	void detachSurfaceView() {
		if (reactSurfaceView != null) {
			reactSurfaceView.setOnTouchListener(null);
			reactSurfaceView = null;
		}
		removeAllViews();
	}

	@Override
	public boolean dispatchTouchEvent(MotionEvent ev) {
		if (reactSurfaceView == null) {
			reactSurfaceView = findReactSurfaceView(this);
		}

		if (!passThroughTouches) {
			// 阻断层在 surface 尚未挂载完成的首帧也必须拦截触摸，防止穿透到底层页面。
			super.dispatchTouchEvent(ev);
			return true;
		}

		if (shouldPassTouches(ev)) {
			return false;
		}

		return super.dispatchTouchEvent(ev);
	}

	private boolean shouldPassTouches(MotionEvent ev) {
		int action = ev.getAction() & MotionEvent.ACTION_MASK;
		if (action != MotionEvent.ACTION_DOWN) {
			return false;
		}

		if (reactSurfaceView == null || reactSurfaceView.getWidth() == 0 || reactSurfaceView.getHeight() == 0) {
			return true;
		}

		int[] nativeViewId = new int[] { View.NO_ID };
		int tag = TouchTargetHelper.findTargetTagForTouch(
			ev.getX(),
			ev.getY(),
			reactSurfaceView.getRootViewGroup(),
			nativeViewId
		);

		// TouchTargetHelper 遵循所有子视图的 PointerEvents：
		// 若未命中任何 AUTO / BOX_ONLY 交互视图，会回落到 reactSurfaceView 自身 tag。
		if (tag == View.NO_ID || tag == reactSurfaceView.getId()) {
			return true;
		}

		// 对于嵌套 <Text> 等复合视图，findTargetTagForTouch 返回的可能是无原生 View 对应的虚拟节点 tag，
		// 需使用 nativeViewId[0] 解析真实宿主原生 View，避免 resolveView 抛异常导致误穿透。
		int targetTag = nativeViewId[0] != View.NO_ID ? nativeViewId[0] : tag;
		if (targetTag == reactSurfaceView.getId()) {
			return true;
		}

		ReactContext reactContext = reactSurfaceView.getCurrentReactContext();
		if (reactContext == null) {
			return true;
		}
		UIManager uiManager = UIManagerHelper.getUIManager(reactContext, UIManagerType.FABRIC);
		if (uiManager == null) {
			return true;
		}

		View targetView;
		try {
			targetView = uiManager.resolveView(targetTag);
		} catch (RuntimeException ignored) {
			return true;
		}

		if (targetView == null || targetView == reactSurfaceView) {
			return true;
		}

		if (targetView instanceof ReactPointerEventsView) {
			PointerEvents pe = ((ReactPointerEventsView) targetView).getPointerEvents();
			if (pe == PointerEvents.NONE || pe == PointerEvents.BOX_NONE) {
				return true;
			}
		}

		return false;
	}

	@Nullable
	private ReactSurfaceView findReactSurfaceView(ViewGroup parent) {
		for (int i = 0; i < parent.getChildCount(); i++) {
			View child = parent.getChildAt(i);
			if (child instanceof ReactSurfaceView) {
				return (ReactSurfaceView) child;
			}
			if (child instanceof ViewGroup) {
				ReactSurfaceView result = findReactSurfaceView((ViewGroup) child);
				if (result != null) {
					return result;
				}
			}
		}
		return null;
	}
}
