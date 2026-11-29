package com.reactnative.nestedscroll;

import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.ScrollView;
import android.widget.Scroller;

import androidx.core.view.NestedScrollingParent3;
import androidx.core.view.ScrollingView;
import androidx.core.view.ViewCompat;

import com.sdcx.coordination.OverscrollOwner;
import com.sdcx.coordination.ScrollCoordination;

public class NestedScrollFlingHelper {
    private final NestedScrollView mNestedScrollView;
    private final Scroller mScroller;
    private final int[] mScrollConsumed = new int[2];

    private View mTarget;

    private int mLastScrollerY = 0;
    private boolean mNonTouchNestedScrollStarted = false;

    public NestedScrollFlingHelper(NestedScrollView nestedScrollView) {
        mNestedScrollView = nestedScrollView;
        mScroller = new Scroller(nestedScrollView.getContext());
    }

    public boolean onNestedPreFling(View target, float velocityY) {
        mTarget = findScrollableView(target);
        if (mTarget != null && (!(mTarget instanceof ViewGroup) || ((ViewGroup) mTarget).getChildCount() > 0)) {
            int startY = getVerticalScrollOffset(mTarget);
            mNonTouchNestedScrollStarted = mNestedScrollView.startNestedScroll(
                ViewCompat.SCROLL_AXIS_VERTICAL,
                ViewCompat.TYPE_NON_TOUCH
            );
            mScroller.fling(mTarget.getScrollX(), startY, // start
                0, (int) velocityY, // velocities
                0, 0, // x
                Integer.MIN_VALUE, Integer.MAX_VALUE); // y
            runAnimatedScroll();
            return true;
        }
        return false;
    }

    private View findScrollableView(View target) {
        View protocolActive = ScrollCoordination.resolveActiveScrollable(target);
        if (protocolActive != null) {
            return protocolActive;
        }
        if (target instanceof ScrollView || target instanceof ScrollingView) {
            return target;
        }
        if (!(target instanceof ViewGroup)) {
            return null;
        }

        ViewGroup viewGroup = (ViewGroup) target;
        View scrollableView;
        if (viewGroup.getChildCount() > 0) {
            int size = viewGroup.getChildCount();
            for (int i = size - 1; i > -1; i--) {
                View child = viewGroup.getChildAt(i);
                scrollableView = findScrollableView(child);
                if (scrollableView != null) {
                    return scrollableView;
                }
            }
        }
        
        return null;
    }

    private int getVerticalScrollOffset(View view) {
        if (view instanceof ScrollingView) {
            return ((ScrollingView) view).computeVerticalScrollOffset();
        }
        return view.getScrollY();
    }

    private void runAnimatedScroll() {
        mLastScrollerY = getVerticalScrollOffset(mTarget);
        ViewCompat.postInvalidateOnAnimation(mNestedScrollView);
    }

    public void computeScroll() {
        if (mScroller.isFinished()) {
            return;
        }

        mScroller.computeScrollOffset();
        final int y = mScroller.getCurrY();
        int unconsumed = y - mLastScrollerY;
        mLastScrollerY = y;
        final int initialDelta = unconsumed;

        if (unconsumed > 0) {
            unconsumed = scrollBy(unconsumed, mNestedScrollView);
        }

        unconsumed = scrollBy(unconsumed, mTarget);

        if (unconsumed < 0 && !ScrollCoordination.canScrollVertically(mTarget, -1)) {
            unconsumed = scrollBy(unconsumed, mNestedScrollView);
        }

        final int consumed = initialDelta - unconsumed;
        boolean atBoundary = false;
        if (unconsumed > 0) {
            atBoundary = !mNestedScrollView.canHeaderScrollVertically(1)
                && !ScrollCoordination.canScrollVertically(mTarget, 1);
        } else if (unconsumed < 0) {
            atBoundary = !mNestedScrollView.canHeaderScrollVertically(-1)
                && !ScrollCoordination.canScrollVertically(mTarget, -1);
        }
        final int boundaryUnconsumed = atBoundary ? unconsumed : 0;
        if (boundaryUnconsumed != 0) {
            int remaining = dispatchUnconsumedFlingToIntermediateParents(consumed, boundaryUnconsumed);
            if (remaining != 0 && mNonTouchNestedScrollStarted) {
                mScrollConsumed[0] = 0;
                mScrollConsumed[1] = 0;
                mNestedScrollView.dispatchNestedScroll(
                    0,
                    consumed,
                    0,
                    remaining,
                    null,
                    ViewCompat.TYPE_NON_TOUCH,
                    mScrollConsumed
                );
            }
        }

        if (boundaryUnconsumed != 0 || mScroller.isFinished()) {
            abortAnimatedScroll();
        }

        if (!mScroller.isFinished()) {
            ViewCompat.postInvalidateOnAnimation(mNestedScrollView);
        }
    }

    private int dispatchUnconsumedFlingToIntermediateParents(int consumed, int unconsumed) {
        if (mTarget == null || unconsumed == 0) {
            return unconsumed;
        }
        int remaining = unconsumed;
        View child = mTarget;
        ViewParent parent = mTarget.getParent();
        while (parent instanceof View && parent != mNestedScrollView && remaining != 0) {
            View parentView = (View) parent;
            if (parentView instanceof NestedScrollingParent3) {
                int ownership = ScrollCoordination.getOverscrollOwnership(parentView);
                boolean wantsDelta = (remaining > 0 && (ownership & OverscrollOwner.OVERSCROLL_BOTTOM) != 0)
                    || (remaining < 0 && (ownership & OverscrollOwner.OVERSCROLL_TOP) != 0);
                if (wantsDelta) {
                    NestedScrollingParent3 nestedParent = (NestedScrollingParent3) parentView;
                    if (nestedParent.onStartNestedScroll(child, mTarget, ViewCompat.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_NON_TOUCH)) {
                        nestedParent.onNestedScrollAccepted(child, mTarget, ViewCompat.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_NON_TOUCH);
                        mScrollConsumed[0] = 0;
                        mScrollConsumed[1] = 0;
                        nestedParent.onNestedScroll(
                            mTarget,
                            0,
                            consumed,
                            0,
                            remaining,
                            ViewCompat.TYPE_NON_TOUCH,
                            mScrollConsumed
                        );
                        nestedParent.onStopNestedScroll(mTarget, ViewCompat.TYPE_NON_TOUCH);
                        remaining -= mScrollConsumed[1];
                    }
                }
            }
            child = parentView;
            parent = parentView.getParent();
        }
        return remaining;
    }

    private int scrollBy(int unconsumed, View view) {
        final int oldScrollY = getVerticalScrollOffset(view);
        view.scrollBy(0, unconsumed);
        final int myConsumed = getVerticalScrollOffset(view) - oldScrollY;
        unconsumed -= myConsumed;
        return unconsumed;
    }

    public void abort() {
        abortAnimatedScroll();
        mTarget = null;
    }

    private void abortAnimatedScroll() {
        mScroller.abortAnimation();
        if (mNonTouchNestedScrollStarted) {
            mNonTouchNestedScrollStarted = false;
            mNestedScrollView.stopNestedScroll(ViewCompat.TYPE_NON_TOUCH);
        }
    }

    public void dispatchTouchEvent(MotionEvent ev) {
        final int actionMasked = ev.getActionMasked();
        if (actionMasked == MotionEvent.ACTION_DOWN) {
            abortAnimatedScroll();
            mTarget = null;
        }
    }
}
