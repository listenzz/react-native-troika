package com.reactnative.nestedscroll;

import static com.facebook.react.uimanager.PixelUtil.toDIPFromPixel;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;

import com.facebook.common.logging.FLog;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.MeasureSpecAssertions;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactOverflowView;
import com.facebook.react.uimanager.ReactPointerEventsView;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.uimanager.events.NativeGestureUtil;
import com.sdcx.coordination.FocusVisibilityHelper;
import com.sdcx.coordination.ScrollCoordination;
import com.sdcx.coordination.ScrollableComposite;
import com.sdcx.coordination.ScrollableLookup;

import java.lang.ref.WeakReference;

public class NestedScrollView extends androidx.core.widget.NestedScrollView
	implements ReactOverflowView, ReactPointerEventsView, ScrollableComposite {
	private static final String TAG = "NestedScrollView";
	private final NestedScrollViewLocalData mNestedScrollViewLocalData = new NestedScrollViewLocalData();
	private String mOverflow = "hidden";
	private PointerEvents mPointerEvents = PointerEvents.AUTO;
	private final Rect mRect;

	private final NestedScrollFlingHelper mFlingHelper;

	private StateWrapper mStateWrapper;
	private int mMaxHeaderScrollRange;
	@Nullable
	private WeakReference<View> mActiveNestedTarget;

	public NestedScrollView(@NonNull Context context) {
		super(context);
		mRect = new Rect();
		mFlingHelper = new NestedScrollFlingHelper(this);
		setOverScrollMode(OVER_SCROLL_NEVER);
	}

	@Override
	public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes, int type) {
		super.onNestedScrollAccepted(child, target, axes, type);
		if ((axes & ViewCompat.SCROLL_AXIS_VERTICAL) != 0) {
			mActiveNestedTarget = new WeakReference<>(target);
		}
	}

	public void scrollToTop(boolean animated) {
		mFlingHelper.abort();
		View active = getActiveScrollableView();
		if (active != null) {
			ScrollCoordination.scrollToTop(active, animated);
		}
		if (animated) {
			smoothScrollTo(0, 0);
		} else {
			scrollTo(0, 0);
		}
	}

	@Override
	public void scrollCompositeToTop(boolean animated) {
		scrollToTop(animated);
	}

	@Override
	public int ensureViewVisible(@NonNull View targetView, int extraBottomPx) {
		if (!ScrollableLookup.isDescendant(this, targetView) || getHeight() <= 0) {
			return 0;
		}
		Rect rect = new Rect();
		targetView.getDrawingRect(rect);
		offsetDescendantRectToMyCoords(targetView, rect);
		int targetBottomInViewport = rect.bottom - getScrollY();
		int needed = targetBottomInViewport + extraBottomPx - getHeight();
		if (needed <= 0) {
			return 0;
		}

		int totalMoved = 0;
		int availableHeader = Math.max(0, mMaxHeaderScrollRange - getScrollY());
		int headerDelta = Math.min(needed, availableHeader);
		if (headerDelta > 0) {
			scrollBy(0, headerDelta);
			totalMoved += headerDelta;
		}

		int remaining = needed - totalMoved;
		if (remaining > 0) {
			ScrollableComposite coordinator = ScrollCoordination.findOutermostEnsureVisibleAncestor(targetView, this);
			if (coordinator != null) {
				totalMoved += ScrollCoordination.ensureViewVisible(coordinator, targetView, extraBottomPx);
				return totalMoved;
			}
			totalMoved += FocusVisibilityHelper.scrollStandardAncestorByNeeded(this, targetView, remaining);
		}
		return totalMoved;
	}

	@Override
	@Nullable
	public View getActiveScrollableView() {
		View cached = mActiveNestedTarget != null ? mActiveNestedTarget.get() : null;
		if (cached != null && ScrollableLookup.isViewVisibleInViewport(this, cached)) {
			return cached;
		}
		View childContainer = getNestedChildContainer();
		return ScrollableLookup.findVisibleVerticalScrollable(this, childContainer, true, this);
	}

	@Override
	public boolean canCompositeScrollVertically(int direction) {
		View active = getActiveScrollableView();
		if (direction < 0) {
			return canHeaderScrollVertically(-1) || (active != null && ScrollCoordination.canScrollVertically(active, -1));
		}
		if (direction > 0) {
			return canHeaderScrollVertically(1) || (active != null && ScrollCoordination.canScrollVertically(active, 1));
		}
		return false;
	}

	boolean canHeaderScrollVertically(int direction) {
		if (direction > 0) {
			return getScrollY() < mMaxHeaderScrollRange;
		}
		if (direction < 0) {
			return getScrollY() > 0;
		}
		return false;
	}

	@Override
	public boolean isCompositeContentFillViewport() {
		if (mMaxHeaderScrollRange > 0) {
			return true;
		}
		View active = getActiveScrollableView();
		return active != null && ScrollCoordination.isContentFillViewport(active);
	}

	@Nullable
	private View getNestedChildContainer() {
		View first = getChildAt(0);
		if (!(first instanceof ViewGroup)) {
			return null;
		}
		ViewGroup content = (ViewGroup) first;
		for (int i = 0; i < content.getChildCount(); i++) {
			View child = content.getChildAt(i);
			if (child instanceof NestedScrollViewChild) {
				return child;
			}
		}
		return null;
	}

	public void setStateWrapper(StateWrapper wrapper) {
		mStateWrapper = wrapper;
	}

	public void setOverflow(String overflow) {
		mOverflow = overflow;
		invalidate();
	}

	@Nullable
	@Override
	public String getOverflow() {
		return mOverflow;
	}

	@Override
	public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed, int type) {
		super.onNestedPreScroll(target, dx, dy, consumed, type);
		int dyUnconsumed = dy - consumed[1];
		if (dyUnconsumed > 0) {
			final int oldScrollY = getScrollY();
			scrollBy(0, dyUnconsumed);
			final int myConsumed = getScrollY() - oldScrollY;
			consumed[1] += myConsumed;
		}
	}

    @Override
    protected void onScrollChanged(int l, int t, int oldl, int oldt) {
        super.onScrollChanged(l, t, oldl, oldt);
        if (mStateWrapper != null) {
            ReadableMap currentState = mStateWrapper.getStateData();
            double currentOffsetY = 0;
            if (currentState != null && currentState.hasKey("contentOffsetY")) {
                currentOffsetY = currentState.getDouble("contentOffsetY");
            }
            final int newOffsetY = (int) toDIPFromPixel(getScrollY());

            if (Math.abs(currentOffsetY - newOffsetY) > 0.1) {
                WritableMap map = Arguments.createMap();
                FLog.i(TAG, "updateState contentOffsetY : " + newOffsetY);
                map.putDouble("contentOffsetY", newOffsetY);
                mStateWrapper.updateState(map);
            }
        }
    }

    @Override
	public boolean onNestedPreFling(@NonNull View target, float velocityX, float velocityY) {
		boolean consumed = super.onNestedPreFling(target, velocityX, velocityY);
		if (!consumed) {
			consumed = mFlingHelper.onNestedPreFling(target, velocityY);
		}
		return consumed;
	}

	@Override
	public void computeScroll() {
		super.computeScroll();
		mFlingHelper.computeScroll();
	}

	@Override
	public boolean dispatchTouchEvent(MotionEvent ev) {
		if (mPointerEvents == PointerEvents.NONE) {
			return false;
		}
		mFlingHelper.dispatchTouchEvent(ev);
		return super.dispatchTouchEvent(ev);
	}

	@Override
	public boolean onInterceptTouchEvent(@NonNull MotionEvent ev) {
		if (!PointerEvents.canChildrenBeTouchTarget(mPointerEvents)) {
			return true;
		}
		if (ScrollCoordination.containsExclusiveVerticalAt(this, ev.getX(), ev.getY())) {
			return false;
		}
		if (super.onInterceptTouchEvent(ev)) {
			NativeGestureUtil.notifyNativeGestureStarted(this, ev);
			return true;
		}
		return false;
	}

	@Override
	public boolean onTouchEvent(MotionEvent ev) {
		if (!PointerEvents.canBeTouchTarget(mPointerEvents)) {
			return false;
		}
		return super.onTouchEvent(ev);
	}

	@Override
	public boolean dispatchGenericMotionEvent(MotionEvent ev) {
		if (!PointerEvents.canChildrenBeTouchTarget(mPointerEvents)) {
			return false;
		}
		return super.dispatchGenericMotionEvent(ev);
	}

	public void setPointerEvents(PointerEvents pointerEvents) {
		mPointerEvents = pointerEvents;
	}

	@NonNull
	@Override
	public PointerEvents getPointerEvents() {
		return mPointerEvents;
	}

	@Override
	protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
		MeasureSpecAssertions.assertExplicitMeasureSpec(widthMeasureSpec, heightMeasureSpec);
		this.setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec));
	}

	void notifyStickyHeightChanged() {
		if (isLaidOut() && !isInLayout()) {
			fitStickyHeightIfNeeded();
		}
	}

	private void fitStickyHeightIfNeeded() {
		Context context = getContext();
		if (context instanceof ReactContext) {
			ViewGroup content = (ViewGroup) getChildAt(0);
			if (content == null) {
				return;
			}

			int headerFixedHeight = 0;
			float headerHeight = 0;
			for (int i = 0; i < content.getChildCount(); i++) {
				View child = content.getChildAt(i);
				if (child instanceof NestedScrollViewHeader) {
					headerFixedHeight = ((NestedScrollViewHeader) child).getStickyHeight();
					headerHeight = child.getHeight();
				}
			}

			int nestedScrollViewH = getHeight();
			float contentHeight = nestedScrollViewH - headerFixedHeight;
			if (contentHeight != mNestedScrollViewLocalData.contentNodeH || headerHeight != mNestedScrollViewLocalData.headerNodeH) {
				mNestedScrollViewLocalData.contentNodeH = contentHeight;
				mNestedScrollViewLocalData.headerNodeH = headerHeight;
				if (mStateWrapper != null) {
					WritableMap map = Arguments.createMap();
					map.putDouble("contentHeight", toDIPFromPixel(contentHeight));
					map.putDouble("headerHeight", toDIPFromPixel(headerHeight));
					FLog.i(TAG, "contentHeight:" + toDIPFromPixel(contentHeight) + " headerHeight:" + toDIPFromPixel(headerHeight));
					mStateWrapper.updateState(map);
				}
			}

			int maxScrollRange = (int) (headerHeight - headerFixedHeight);
				mMaxHeaderScrollRange = Math.max(0, maxScrollRange);
			if (getScrollY() > maxScrollRange) {
				scrollTo(0, maxScrollRange);
			}
		}
	}

	@Override
	protected void onLayout(boolean changed, int l, int t, int r, int b) {
		super.onLayout(changed, l, t, r, b);
		fitStickyHeightIfNeeded();
	}

	@Override
	public void draw(@NonNull Canvas canvas) {
		getDrawingRect(mRect);
		if (!"visible".equals(mOverflow)) {
			canvas.clipRect(mRect);
		}
		super.draw(canvas);
	}
}
