package com.reactnative.pagerview;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.animation.Interpolator;
import android.view.inputmethod.InputMethodManager;
import android.widget.EdgeEffect;
import android.widget.OverScroller;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;
import androidx.core.widget.EdgeEffectCompat;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.NativeGestureUtil;
import com.sdcx.coordination.FocusVisibilityHelper;
import com.sdcx.coordination.GestureClaimParticipant;
import com.sdcx.coordination.ScrollCoordination;
import com.sdcx.coordination.ScrollableComposite;
import com.sdcx.coordination.ScrollableLookup;

import java.util.ArrayList;
import java.util.List;

/**
 * Zero-Fragment, zero-ViewPager2 Fabric PagerView container built on a lightweight ViewGroup
 * with OverScroller, VelocityTracker, EdgeEffectCompat, and direct @sdcx/coordination support.
 */
public class PagerView extends ViewGroup implements ScrollableComposite, GestureClaimParticipant {

	private static final int SCROLL_STATE_IDLE = 0;
	private static final int SCROLL_STATE_DRAGGING = 1;
	private static final int SCROLL_STATE_SETTLING = 2;

	private static final int OVERSCROLL_MODE_AUTO = 0;
	private static final int OVERSCROLL_MODE_ALWAYS = 1;
	private static final int OVERSCROLL_MODE_NEVER = 2;

	private static final int MIN_FLING_DISTANCE_DP = 25;
	private static final int MIN_FLING_VELOCITY_DP = 400;
	private static final int MAX_SETTLE_DURATION_MS = 600;
	private static final int MIN_SETTLE_DURATION_MS = 160;
	private static final float OVERDRAG_MAX_RATIO = 0.45f;
	private static final float OVERDRAG_BASE_RESISTANCE = 0.38f;

	private static final Interpolator QUINTIC_INTERPOLATOR = t -> {
		t -= 1.0f;
		return t * t * t * t * t + 1.0f;
	};

	private final List<PageSlotLayout> mSlots = new ArrayList<>();
	private final OverScroller mScroller;
	private final EdgeEffect mStartEdge;
	private final EdgeEffect mEndEdge;
	private final int mTouchSlop;
	private final int mMinimumFlingVelocity;
	private final int mMaximumFlingVelocity;
	private final int mFlingDistancePx;

	// Props state
	private boolean mScrollEnabled = true;
	private boolean mIsHorizontal = true;
	private boolean mIsRTL = false;
	private boolean mOverdrag = false;
	private int mOverScrollMode = OVERSCROLL_MODE_AUTO;
	private boolean mDismissKeyboardOnDrag = false;
	private int mPageMarginPx = 0;
	private boolean mHasSetInitialPage = false;

	// Selection & lifecycle state
	private int mCurrentPage = -1;
	private int mPendingInitialPage = 0;
	private int mPendingCommandPage = -1;
	private boolean mPendingCommandAnimated = false;
	private int mTargetPage = -1;
	private int mLastEmittedSelectedPage = -1;
	private int mScrollState = SCROLL_STATE_IDLE;
	private boolean mIsAdjustingLayout = false;
	private int mLastWidth = 0;
	private int mLastHeight = 0;
	private boolean mSelectionSyncScheduled = false;
	private final Runnable mSelectionSyncRunnable = () -> {
		mSelectionSyncScheduled = false;
		if (mSlots.isEmpty() || getWidth() <= 0 || getHeight() <= 0) {
			return;
		}
		if (mCurrentPage >= 0 && mScrollState == SCROLL_STATE_IDLE
			&& mPendingCommandPage < 0 && mCurrentPage != mLastEmittedSelectedPage) {
			emitPageScroll(mCurrentPage, 0.0);
			emitPageSelectedIfNeeded(mCurrentPage);
		}
	};

	// Touch & gesture state
	@Nullable
	private VelocityTracker mVelocityTracker;
	private int mActivePointerId = MotionEvent.INVALID_POINTER_ID;
	private float mDownX;
	private float mDownY;
	private float mLastX;
	private float mLastY;
	private boolean mIsBeingDragged = false;
	private boolean mIsUnableToDrag = false;
	private boolean mDisallowIntercept = false;
	private boolean mNeedsReanchor = false;
	private float mScrollRemainder = 0f;

	public PagerView(@NonNull Context context) {
		super(context);
		setWillNotDraw(false);
		setClipChildren(true);
		setClipToPadding(true);
		setSaveEnabled(false);

		mScroller = new OverScroller(context, QUINTIC_INTERPOLATOR);
		mStartEdge = new EdgeEffect(context);
		mEndEdge = new EdgeEffect(context);

		ViewConfiguration config = ViewConfiguration.get(context);
		float density = context.getResources().getDisplayMetrics().density;
		mTouchSlop = config.getScaledPagingTouchSlop();
		mMinimumFlingVelocity = Math.max(
			config.getScaledMinimumFlingVelocity(),
			Math.round(MIN_FLING_VELOCITY_DP * density)
		);
		mMaximumFlingVelocity = config.getScaledMaximumFlingVelocity();
		mFlingDistancePx = Math.round(MIN_FLING_DISTANCE_DP * density);
	}

	// region Page slot management

	void addPage(@NonNull View child, int index) {
		if (child.getParent() instanceof ViewGroup) {
			((ViewGroup) child.getParent()).removeView(child);
		}
		PageSlotLayout slot = new PageSlotLayout(getContext());
		slot.addView(child);

		int clampedIndex = Math.max(0, Math.min(index, mSlots.size()));
		mSlots.add(clampedIndex, slot);
		super.addView(slot, clampedIndex);

		reconcileSelectionAfterPagesChanged();
		layoutSlotsAndSnap(false);
		flushPendingCommandIfReady();
	}

	int getPageCount() {
		return mSlots.size();
	}

	@Nullable
	View getPageAt(int index) {
		if (index < 0 || index >= mSlots.size()) {
			return null;
		}
		return mSlots.get(index).getPageChild();
	}

	void removePageAt(int index) {
		if (index < 0 || index >= mSlots.size()) {
			return;
		}
		PageSlotLayout slot = mSlots.remove(index);
		slot.removeAllViews();
		super.removeView(slot);

		if (mSlots.isEmpty()) {
			mLastEmittedSelectedPage = -1;
			abortScrollAndSettleToPage(-1, false);
			setPrimaryScrollWithoutEvent(0);
			return;
		}

		boolean wasMoving = mScrollState != SCROLL_STATE_IDLE || mIsBeingDragged || !mScroller.isFinished() || mTargetPage >= 0;
		boolean activeTargetRemoved = mTargetPage >= mSlots.size() || mCurrentPage >= mSlots.size();
		reconcileSelectionAfterPagesChanged();
		if (wasMoving && activeTargetRemoved) {
			int target = mTargetPage >= 0 ? mTargetPage : mCurrentPage;
			layoutSlotsOnly();
			abortScrollAndSettleToPage(target, true);
		} else {
			layoutSlotsAndSnap(false);
		}
	}

	void removePage(@NonNull View view) {
		for (int i = 0; i < mSlots.size(); i++) {
			if (mSlots.get(i).getPageChild() == view) {
				removePageAt(i);
				return;
			}
		}
	}

	void removeAllPages() {
		for (PageSlotLayout slot : mSlots) {
			slot.removeAllViews();
		}
		mSlots.clear();
		super.removeAllViews();
		mLastEmittedSelectedPage = -1;
		abortScrollAndSettleToPage(-1, false);
		setPrimaryScrollWithoutEvent(0);
	}

	void destroy() {
		cancelSelectionSync();
		if (!mScroller.isFinished()) {
			mScroller.abortAnimation();
		}
		resetTouchState();
		mStartEdge.finish();
		mEndEdge.finish();
	}

	// endregion

	// region Props & imperative commands

	void setScrollEnabled(boolean enabled) {
		mScrollEnabled = enabled;
		if (!enabled && mIsBeingDragged) {
			int nearest = getNearestLogicalPageFromScroll();
			if (nearest >= 0) {
				smoothScrollToPage(nearest, 0);
			} else {
				resetTouchState();
				setScrollState(SCROLL_STATE_IDLE);
			}
		}
	}

	void setInitialPage(int initialPage) {
		int clamped = Math.max(0, initialPage);
		if (!mHasSetInitialPage) {
			mHasSetInitialPage = true;
			mPendingInitialPage = clamped;
			reconcileSelectionAfterPagesChanged();
			layoutSlotsAndSnap(false);
		}
	}

	void setOrientation(@Nullable String orientation) {
		boolean nextHorizontal = !"vertical".equals(orientation);
		if (mIsHorizontal == nextHorizontal) {
			return;
		}
		mIsHorizontal = nextHorizontal;
		abortScrollAndRealign();
	}

	void setPagerLayoutDirection(@Nullable String direction) {
		boolean nextRTL = "rtl".equals(direction);
		if (mIsRTL == nextRTL) {
			return;
		}
		mIsRTL = nextRTL;
		abortScrollAndRealign();
	}

	void setPageMarginPx(int marginPx) {
		int clamped = Math.max(0, marginPx);
		if (mPageMarginPx == clamped) {
			return;
		}
		mPageMarginPx = clamped;
		abortScrollAndRealign();
	}

	void setOverdrag(boolean overdrag) {
		mOverdrag = overdrag;
		clampOverscrollIfDisallowed();
	}

	void setPagerOverScrollMode(@Nullable String mode) {
		int nextMode;
		if ("always".equals(mode)) {
			nextMode = OVERSCROLL_MODE_ALWAYS;
		} else if ("never".equals(mode)) {
			nextMode = OVERSCROLL_MODE_NEVER;
		} else {
			nextMode = OVERSCROLL_MODE_AUTO;
		}
		mOverScrollMode = nextMode;
		if (mOverScrollMode == OVERSCROLL_MODE_NEVER) {
			mStartEdge.finish();
			mEndEdge.finish();
		}
		clampOverscrollIfDisallowed();
	}

	private void clampOverscrollIfDisallowed() {
		if (!canOverdrag() && getWidth() > 0 && getHeight() > 0 && !mSlots.isEmpty()) {
			int scroll = getPrimaryScroll();
			int maxScroll = getMaxScroll();
			if (scroll < 0 || scroll > maxScroll) {
				int target = mTargetPage >= 0 ? mTargetPage : Math.max(0, mCurrentPage);
				abortScrollAndSettleToPage(target, true);
			}
		}
	}

	void setKeyboardDismissMode(@Nullable String mode) {
		mDismissKeyboardOnDrag = "on-drag".equals(mode);
	}

	void navigateToPage(int requestedPage, boolean animated) {
		mHasSetInitialPage = true;
		mPendingInitialPage = -1;
		cancelSelectionSync();

		int count = mSlots.size();
		if (count == 0 || getWidth() <= 0 || getHeight() <= 0) {
			mPendingCommandPage = Math.max(0, requestedPage);
			mPendingCommandAnimated = animated;
			return;
		}

		mPendingCommandPage = -1;
		int target = Math.max(0, Math.min(requestedPage, count - 1));
		int targetScroll = getScrollForLogicalPage(target);
		int currentScroll = getPrimaryScroll();

		if (!animated || Math.abs(currentScroll - targetScroll) < 1) {
			abortScrollAndSettleToPage(target, true);
			return;
		}

		smoothScrollToPage(target, 0);
	}

	private void abortScrollAndRealign() {
		boolean wasMoving = mScrollState != SCROLL_STATE_IDLE
			|| mIsBeingDragged
			|| !mScroller.isFinished()
			|| mTargetPage >= 0;
		int target = mTargetPage >= 0
			? mTargetPage
			: (wasMoving ? getNearestLogicalPageFromScroll() : mCurrentPage);
		layoutSlotsOnly();
		abortScrollAndSettleToPage(target, wasMoving);
	}

	private void abortScrollAndSettleToPage(int targetPage, boolean emitEvents) {
		if (emitEvents) {
			cancelSelectionSync();
		}
		if (!mScroller.isFinished()) {
			mScroller.abortAnimation();
		}
		mTargetPage = -1;
		resetTouchState();
		mStartEdge.finish();
		mEndEdge.finish();

		int count = mSlots.size();
		if (count == 0 || targetPage < 0) {
			cancelSelectionSync();
			mCurrentPage = -1;
			setScrollState(SCROLL_STATE_IDLE);
			return;
		}

		int clamped = Math.max(0, Math.min(targetPage, count - 1));
		mCurrentPage = clamped;
		if (getWidth() > 0 && getHeight() > 0) {
			snapScrollToPage(clamped);
		}
		if (emitEvents) {
			emitPageScroll(clamped, 0.0);
		}
		setScrollState(SCROLL_STATE_IDLE);
		if (emitEvents) {
			emitPageSelectedIfNeeded(clamped);
		} else if (mPendingCommandPage < 0 && mCurrentPage != mLastEmittedSelectedPage) {
			scheduleSelectionSync();
		}
	}

	private void scheduleSelectionSync() {
		if (!mSelectionSyncScheduled) {
			mSelectionSyncScheduled = true;
			post(mSelectionSyncRunnable);
		}
	}

	private void cancelSelectionSync() {
		if (mSelectionSyncScheduled) {
			mSelectionSyncScheduled = false;
			removeCallbacks(mSelectionSyncRunnable);
		}
	}

	// endregion

	// region Layout & geometry

	@Override
	protected void onLayout(boolean changed, int l, int t, int r, int b) {
		int width = r - l;
		int height = b - t;
		if (width <= 0 || height <= 0) {
			return;
		}

		boolean sizeChanged = mLastWidth > 0 && mLastHeight > 0
			&& (mLastWidth != width || mLastHeight != height);
		mLastWidth = width;
		mLastHeight = height;

		if (sizeChanged && !mSlots.isEmpty()) {
			mHasSetInitialPage = true;
			abortScrollAndRealign();
		} else {
			if (!mSlots.isEmpty()) {
				mHasSetInitialPage = true;
			}
			layoutSlotsAndSnap(false);
		}
		flushPendingCommandIfReady();
	}

	@Override
	protected void onDetachedFromWindow() {
		if (mScrollState != SCROLL_STATE_IDLE || mIsBeingDragged || !mScroller.isFinished() || mTargetPage >= 0) {
			int target = mTargetPage >= 0 ? mTargetPage : getNearestLogicalPageFromScroll();
			abortScrollAndSettleToPage(target, true);
		} else {
			cancelSelectionSync();
			resetTouchState();
			mStartEdge.finish();
			mEndEdge.finish();
		}
		super.onDetachedFromWindow();
	}

	private int getPrimaryExtent() {
		return mIsHorizontal ? getWidth() : getHeight();
	}

	private int getPageStride() {
		int primary = getPrimaryExtent();
		return primary > 0 ? primary + mPageMarginPx : 0;
	}

	private int getVisualIndex(int logicalIndex, int count) {
		if (mIsHorizontal && mIsRTL && count > 0) {
			return (count - 1) - logicalIndex;
		}
		return logicalIndex;
	}

	private int getScrollForLogicalPage(int page) {
		int count = mSlots.size();
		if (count <= 0 || page < 0) {
			return 0;
		}
		int clamped = Math.max(0, Math.min(page, count - 1));
		int visualIndex = getVisualIndex(clamped, count);
		return visualIndex * getPageStride();
	}

	private int getMaxScroll() {
		int count = mSlots.size();
		if (count <= 1) {
			return 0;
		}
		return (count - 1) * getPageStride();
	}

	private int getPrimaryScroll() {
		return mIsHorizontal ? getScrollX() : getScrollY();
	}

	private void setPrimaryScrollWithoutEvent(int offset) {
		boolean previousGuard = mIsAdjustingLayout;
		mIsAdjustingLayout = true;
		if (mIsHorizontal) {
			scrollTo(offset, 0);
		} else {
			scrollTo(0, offset);
		}
		mIsAdjustingLayout = previousGuard;
	}

	private double getLogicalPageFloat() {
		int count = mSlots.size();
		if (count <= 0) {
			return 0.0;
		}
		int stride = getPageStride();
		if (stride <= 0) {
			return Math.max(0, mCurrentPage);
		}
		double rawPage = (double) getPrimaryScroll() / (double) stride;
		if (mIsHorizontal && mIsRTL) {
			return (count - 1) - rawPage;
		}
		return rawPage;
	}

	private int getNearestLogicalPageFromScroll() {
		int count = mSlots.size();
		if (count <= 0) {
			return -1;
		}
		int rounded = (int) Math.round(getLogicalPageFloat());
		return Math.max(0, Math.min(rounded, count - 1));
	}

	private void reconcileSelectionAfterPagesChanged() {
		int count = mSlots.size();
		if (count == 0) {
			mCurrentPage = -1;
			mTargetPage = -1;
			return;
		}

		if (mPendingInitialPage >= 0) {
			if (mPendingInitialPage < count) {
				mCurrentPage = mPendingInitialPage;
				mPendingInitialPage = -1;
			} else {
				mCurrentPage = count - 1;
			}
		} else if (mCurrentPage < 0) {
			mCurrentPage = 0;
		} else if (mCurrentPage >= count) {
			mCurrentPage = count - 1;
		}
	}

	private void layoutSlotsOnly() {
		int width = getWidth();
		int height = getHeight();
		if (width <= 0 || height <= 0) {
			return;
		}

		int count = mSlots.size();
		int stride = getPageStride();
		int widthSpec = MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY);
		int heightSpec = MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY);

		for (int i = 0; i < count; i++) {
			PageSlotLayout slot = mSlots.get(i);
			int visualIndex = getVisualIndex(i, count);
			int slotLeft = mIsHorizontal ? visualIndex * stride : 0;
			int slotTop = mIsHorizontal ? 0 : visualIndex * stride;
			slot.measure(widthSpec, heightSpec);
			slot.layout(slotLeft, slotTop, slotLeft + width, slotTop + height);
		}
	}

	private void layoutSlotsAndSnap(boolean forceSnap) {
		int width = getWidth();
		int height = getHeight();
		if (width <= 0 || height <= 0) {
			return;
		}

		layoutSlotsOnly();

		int count = mSlots.size();
		boolean shouldSnap = forceSnap || (!mIsBeingDragged && mScroller.isFinished() && mTargetPage < 0);
		if (count > 0 && mCurrentPage >= 0 && shouldSnap) {
			snapScrollToPage(mCurrentPage);
		}

		if (count > 0 && mCurrentPage >= 0 && mScrollState == SCROLL_STATE_IDLE
			&& mPendingCommandPage < 0 && mCurrentPage != mLastEmittedSelectedPage) {
			scheduleSelectionSync();
		}
	}

	private void snapScrollToPage(int page) {
		int targetScroll = getScrollForLogicalPage(page);
		if (mIsHorizontal) {
			if (getScrollX() != targetScroll || getScrollY() != 0) {
				setPrimaryScrollWithoutEvent(targetScroll);
			}
		} else {
			if (getScrollY() != targetScroll || getScrollX() != 0) {
				setPrimaryScrollWithoutEvent(targetScroll);
			}
		}
	}

	private void flushPendingCommandIfReady() {
		if (mPendingCommandPage < 0) {
			return;
		}
		if (mSlots.isEmpty() || getWidth() <= 0 || getHeight() <= 0) {
			return;
		}
		int target = mPendingCommandPage;
		boolean animated = mPendingCommandAnimated;
		mPendingCommandPage = -1;
		navigateToPage(target, animated);
	}

	// endregion

	// region Touch handling & nested gesture arbitration

	@Override
	public void requestDisallowInterceptTouchEvent(boolean disallowIntercept) {
		if (mDisallowIntercept && !disallowIntercept) {
			mNeedsReanchor = true;
		}
		mDisallowIntercept = disallowIntercept;
		super.requestDisallowInterceptTouchEvent(disallowIntercept);
	}

	@Override
	public boolean onInterceptTouchEvent(@NonNull MotionEvent ev) {
		int action = ev.getActionMasked();

		if (action == MotionEvent.ACTION_CANCEL || action == MotionEvent.ACTION_UP) {
			resetTouchState();
			return false;
		}

		if (action != MotionEvent.ACTION_DOWN) {
			if (mIsBeingDragged) {
				return true;
			}
			if (mIsUnableToDrag || !mScrollEnabled || mSlots.isEmpty()) {
				return false;
			}
		}

		switch (action) {
			case MotionEvent.ACTION_DOWN: {
				mActivePointerId = ev.getPointerId(0);
				mDownX = ev.getX(0);
				mDownY = ev.getY(0);
				mLastX = mDownX;
				mLastY = mDownY;
				mIsBeingDragged = false;
				mIsUnableToDrag = false;
				mDisallowIntercept = false;
				mNeedsReanchor = false;
				mScrollRemainder = 0f;

				initOrResetVelocityTracker();

				if (!mScrollEnabled || mSlots.isEmpty()) {
					return false;
				}
				if (!mIsHorizontal && ScrollCoordination.containsExclusiveVerticalAt(this, mDownX, mDownY)) {
					mIsUnableToDrag = true;
					return false;
				}
				if (mScrollState == SCROLL_STATE_SETTLING && !mScroller.isFinished()) {
					mScroller.abortAnimation();
					mTargetPage = -1;
					beginDrag(ev);
					return true;
				}
				break;
			}

			case MotionEvent.ACTION_MOVE: {
				int pointerIndex = ev.findPointerIndex(mActivePointerId);
				if (pointerIndex < 0) {
					break;
				}
				float x = ev.getX(pointerIndex);
				float y = ev.getY(pointerIndex);

				if (mNeedsReanchor) {
					mDownX = x;
					mDownY = y;
					mLastX = x;
					mLastY = y;
					mNeedsReanchor = false;
					if (mVelocityTracker != null) {
						mVelocityTracker.clear();
						mVelocityTracker.addMovement(ev);
					}
					return false;
				}

				float dx = x - mLastX;
				float dy = y - mLastY;
				float totalDx = x - mDownX;
				float totalDy = y - mDownY;
				float primaryDelta = mIsHorizontal ? totalDx : totalDy;
				float secondaryDelta = mIsHorizontal ? totalDy : totalDx;
				float absPrimary = Math.abs(primaryDelta);
				float absSecondary = Math.abs(secondaryDelta);

				if (absSecondary > mTouchSlop && absSecondary > absPrimary) {
					mIsUnableToDrag = true;
					return false;
				}

				if (absPrimary > mTouchSlop && absPrimary > absSecondary) {
					int stepDelta = Math.round(mIsHorizontal ? dx : dy);
					int checkDelta = stepDelta != 0 ? stepDelta : Math.round(primaryDelta);
					if (checkDelta != 0 && canChildScroll(this, false, checkDelta, Math.round(x), Math.round(y))) {
						mLastX = x;
						mLastY = y;
						return false;
					}
					if (!canDragInDirection(primaryDelta)) {
						mDownX = x;
						mDownY = y;
						mLastX = x;
						mLastY = y;
						return false;
					}
					mLastX = x;
					mLastY = y;
					beginDrag(ev);
				}
				break;
			}

			case MotionEvent.ACTION_POINTER_UP:
				onSecondaryPointerUp(ev);
				break;

			default:
				break;
		}

		if (mVelocityTracker != null) {
			mVelocityTracker.addMovement(ev);
		}
		return mIsBeingDragged;
	}

	@SuppressLint("ClickableViewAccessibility")
	@Override
	public boolean onTouchEvent(@NonNull MotionEvent ev) {
		if (!mScrollEnabled || mSlots.isEmpty() || mIsUnableToDrag) {
			return false;
		}

		if (ev.getActionMasked() == MotionEvent.ACTION_DOWN && ev.getEdgeFlags() != 0) {
			return false;
		}

		ensureVelocityTracker();
		mVelocityTracker.addMovement(ev);

		switch (ev.getActionMasked()) {
			case MotionEvent.ACTION_DOWN: {
				if (!mIsBeingDragged && !canScrollOrOverscroll()) {
					return false;
				}
				if (!mScroller.isFinished()) {
					mScroller.abortAnimation();
				}
				mActivePointerId = ev.getPointerId(0);
				mDownX = ev.getX(0);
				mDownY = ev.getY(0);
				mLastX = mDownX;
				mLastY = mDownY;
				mScrollRemainder = 0f;
				return true;
			}

			case MotionEvent.ACTION_MOVE: {
				int pointerIndex = ev.findPointerIndex(mActivePointerId);
				if (pointerIndex < 0) {
					return false;
				}
				float x = ev.getX(pointerIndex);
				float y = ev.getY(pointerIndex);

				if (!mIsBeingDragged) {
					float totalDx = x - mDownX;
					float totalDy = y - mDownY;
					float primaryDelta = mIsHorizontal ? totalDx : totalDy;
					float secondaryDelta = mIsHorizontal ? totalDy : totalDx;
					float absPrimary = Math.abs(primaryDelta);
					float absSecondary = Math.abs(secondaryDelta);
					if (absSecondary > mTouchSlop && absSecondary > absPrimary) {
						mIsUnableToDrag = true;
						return false;
					}
					if (absPrimary > mTouchSlop && absPrimary > absSecondary) {
						if (!canDragInDirection(primaryDelta)) {
							mDownX = x;
							mDownY = y;
							mLastX = x;
							mLastY = y;
							return false;
						}
						mLastX = x;
						mLastY = y;
						beginDrag(ev);
					}
				}

				if (mIsBeingDragged) {
					float delta = mIsHorizontal ? (mLastX - x) : (mLastY - y);
					mLastX = x;
					mLastY = y;
					performDrag(delta, mIsHorizontal ? y : x);
				}
				return true;
			}

			case MotionEvent.ACTION_POINTER_DOWN: {
				int index = ev.getActionIndex();
				float newX = ev.getX(index);
				float newY = ev.getY(index);
				mDownX += newX - mLastX;
				mDownY += newY - mLastY;
				mActivePointerId = ev.getPointerId(index);
				mLastX = newX;
				mLastY = newY;
				return true;
			}

			case MotionEvent.ACTION_POINTER_UP:
				onSecondaryPointerUp(ev);
				return true;

			case MotionEvent.ACTION_UP: {
				if (mIsBeingDragged) {
					int velocity = computePrimaryVelocity();
					int pointerIndex = ev.findPointerIndex(mActivePointerId);
					float totalDelta = 0f;
					if (pointerIndex >= 0) {
						totalDelta = mIsHorizontal
							? (ev.getX(pointerIndex) - mDownX)
							: (ev.getY(pointerIndex) - mDownY);
					}
					int targetPage = determineTargetPage(velocity, totalDelta);
					smoothScrollToPage(targetPage, velocity);
				} else {
					resetTouchState();
				}
				return true;
			}

			case MotionEvent.ACTION_CANCEL: {
				if (mIsBeingDragged) {
					int nearest = getNearestLogicalPageFromScroll();
					if (nearest >= 0) {
						smoothScrollToPage(nearest, 0);
					} else {
						resetTouchState();
						setScrollState(SCROLL_STATE_IDLE);
					}
				} else {
					resetTouchState();
				}
				return true;
			}

			default:
				return true;
		}
	}

	private boolean canOverdrag() {
		if (!mOverdrag || mOverScrollMode == OVERSCROLL_MODE_NEVER) {
			return false;
		}
		if (mOverScrollMode == OVERSCROLL_MODE_ALWAYS) {
			return !mSlots.isEmpty();
		}
		return mSlots.size() > 1;
	}

	private boolean canScrollOrOverscroll() {
		return mSlots.size() > 1 || canOverdrag() || canUseEdgeEffect();
	}

	private boolean canDragInDirection(float primaryFingerDelta) {
		if (mSlots.isEmpty()) {
			return false;
		}
		if (canOverdrag() || canUseEdgeEffect()) {
			return true;
		}
		int scroll = getPrimaryScroll();
		int maxScroll = getMaxScroll();
		if (primaryFingerDelta > 0f) {
			return scroll > 0;
		}
		if (primaryFingerDelta < 0f) {
			return scroll < maxScroll;
		}
		return false;
	}

	private void beginDrag(@NonNull MotionEvent ev) {
		mHasSetInitialPage = true;
		cancelSelectionSync();
		mIsBeingDragged = true;
		mPendingInitialPage = -1;
		mPendingCommandPage = -1;
		mTargetPage = -1;
		mScrollRemainder = 0f;

		ViewParent parent = getParent();
		if (parent != null) {
			parent.requestDisallowInterceptTouchEvent(true);
		}
		NativeGestureUtil.notifyNativeGestureStarted(this, ev);
		if (mDismissKeyboardOnDrag) {
			dismissSoftKeyboard();
		}
		setScrollState(SCROLL_STATE_DRAGGING);
	}

	private void performDrag(float rawDelta, float crossAxisCoord) {
		int maxScroll = getMaxScroll();
		int extent = Math.max(1, getPrimaryExtent());
		int currentScroll = getPrimaryScroll();

		float adjustedDelta = rawDelta;
		if (canOverdrag()) {
			float maxOverdrag = extent * OVERDRAG_MAX_RATIO;
			if (currentScroll < 0 && rawDelta < 0f) {
				float ratio = Math.min(1f, Math.abs(currentScroll) / maxOverdrag);
				adjustedDelta = rawDelta * OVERDRAG_BASE_RESISTANCE * (1f - ratio * 0.75f);
			} else if (currentScroll > maxScroll && rawDelta > 0f) {
				float ratio = Math.min(1f, (currentScroll - maxScroll) / maxOverdrag);
				adjustedDelta = rawDelta * OVERDRAG_BASE_RESISTANCE * (1f - ratio * 0.75f);
			}
			float total = adjustedDelta + mScrollRemainder;
			int intDelta = Math.round(total);
			mScrollRemainder = total - intDelta;
			int minAllowed = -Math.round(maxOverdrag);
			int maxAllowed = maxScroll + Math.round(maxOverdrag);
			int nextScroll = Math.max(minAllowed, Math.min(maxAllowed, currentScroll + intDelta));
			if (nextScroll != currentScroll) {
				if (mIsHorizontal) {
					scrollTo(nextScroll, 0);
				} else {
					scrollTo(0, nextScroll);
				}
				emitPageScrollFromCurrentOffset();
			}
			return;
		}

		// Non-overdrag: consume active EdgeEffect first, then scroll within [0, maxScroll], then pull EdgeEffect.
		float remaining = rawDelta;
		if (canUseEdgeEffect()) {
			float crossExtent = Math.max(1f, mIsHorizontal ? getHeight() : getWidth());
			float displacement = Math.max(0f, Math.min(1f, crossAxisCoord / crossExtent));
			if (EdgeEffectCompat.getDistance(mStartEdge) > 0f && remaining > 0f) {
				float consumed = EdgeEffectCompat.onPullDistance(mStartEdge, -remaining / extent, 1f - displacement) * extent;
				remaining += consumed;
				ViewCompat.postInvalidateOnAnimation(this);
			} else if (EdgeEffectCompat.getDistance(mEndEdge) > 0f && remaining < 0f) {
				float consumed = EdgeEffectCompat.onPullDistance(mEndEdge, remaining / extent, displacement) * extent;
				remaining -= consumed;
				ViewCompat.postInvalidateOnAnimation(this);
			}
		}

		float total = remaining + mScrollRemainder;
		int intDelta = Math.round(total);
		mScrollRemainder = total - intDelta;

		int unclamped = currentScroll + intDelta;
		int clamped = Math.max(0, Math.min(maxScroll, unclamped));
		int overscroll = unclamped - clamped;

		if (clamped != currentScroll) {
			if (mIsHorizontal) {
				scrollTo(clamped, 0);
			} else {
				scrollTo(0, clamped);
			}
			emitPageScrollFromCurrentOffset();
		}

		if (overscroll != 0 && canUseEdgeEffect()) {
			float crossExtent = Math.max(1f, mIsHorizontal ? getHeight() : getWidth());
			float displacement = Math.max(0f, Math.min(1f, crossAxisCoord / crossExtent));
			if (overscroll < 0) {
				EdgeEffectCompat.onPullDistance(mStartEdge, (float) -overscroll / extent, 1f - displacement);
			} else {
				EdgeEffectCompat.onPullDistance(mEndEdge, (float) overscroll / extent, displacement);
			}
			ViewCompat.postInvalidateOnAnimation(this);
		}
	}

	private int computePrimaryVelocity() {
		if (mVelocityTracker == null) {
			return 0;
		}
		mVelocityTracker.computeCurrentVelocity(1000, mMaximumFlingVelocity);
		return Math.round(
			mIsHorizontal
				? mVelocityTracker.getXVelocity(mActivePointerId)
				: mVelocityTracker.getYVelocity(mActivePointerId)
		);
	}

	private int determineTargetPage(int velocity, float totalFingerDelta) {
		int count = mSlots.size();
		if (count <= 1) {
			return 0;
		}
		int stride = getPageStride();
		if (stride <= 0) {
			return Math.max(0, Math.min(mCurrentPage, count - 1));
		}

		double rawPage = (double) getPrimaryScroll() / (double) stride;
		int targetVisual;
		if (Math.abs(totalFingerDelta) > mFlingDistancePx && Math.abs(velocity) > mMinimumFlingVelocity) {
			targetVisual = velocity > 0
				? (int) Math.ceil(rawPage) - 1
				: (int) Math.floor(rawPage) + 1;
		} else {
			targetVisual = (int) Math.round(rawPage);
		}
		targetVisual = Math.max(0, Math.min(targetVisual, count - 1));
		return (mIsHorizontal && mIsRTL) ? (count - 1 - targetVisual) : targetVisual;
	}

	private void smoothScrollToPage(int targetPage, int velocity) {
		if (!mScroller.isFinished()) {
			mScroller.abortAnimation();
		}
		resetTouchState();

		int count = mSlots.size();
		if (count == 0) {
			mTargetPage = -1;
			setScrollState(SCROLL_STATE_IDLE);
			return;
		}
		int clamped = Math.max(0, Math.min(targetPage, count - 1));
		int startX = getScrollX();
		int startY = getScrollY();
		int targetScroll = getScrollForLogicalPage(clamped);
		int targetX = mIsHorizontal ? targetScroll : 0;
		int targetY = mIsHorizontal ? 0 : targetScroll;
		int dx = targetX - startX;
		int dy = targetY - startY;

		if (dx == 0 && dy == 0) {
			mTargetPage = -1;
			mCurrentPage = clamped;
			emitPageScroll(clamped, 0.0);
			setScrollState(SCROLL_STATE_IDLE);
			emitPageSelectedIfNeeded(clamped);
			return;
		}

		mTargetPage = clamped;
		int distance = mIsHorizontal ? Math.abs(dx) : Math.abs(dy);
		int extent = Math.max(1, getPrimaryExtent());
		int halfExtent = extent / 2;
		float distanceRatio = Math.min(1f, (float) distance / extent);
		float easedDistance = halfExtent + halfExtent * (float) Math.sin((distanceRatio - 0.5f) * 0.47123894f);

		int absVelocity = Math.abs(velocity);
		int duration;
		if (absVelocity > 0) {
			duration = 4 * Math.round(1000f * Math.abs(easedDistance / absVelocity));
		} else {
			float pageDelta = (float) distance / Math.max(1, getPageStride());
			duration = Math.round((pageDelta + 1f) * 180f);
		}
		duration = Math.max(MIN_SETTLE_DURATION_MS, Math.min(duration, MAX_SETTLE_DURATION_MS));

		setScrollState(SCROLL_STATE_SETTLING);
		mScroller.startScroll(startX, startY, dx, dy, duration);
		ViewCompat.postInvalidateOnAnimation(this);
	}

	@Override
	public void computeScroll() {
		if (!mScroller.isFinished() && mScroller.computeScrollOffset()) {
			int nextX = mScroller.getCurrX();
			int nextY = mScroller.getCurrY();
			if (nextX != getScrollX() || nextY != getScrollY()) {
				scrollTo(nextX, nextY);
				emitPageScrollFromCurrentOffset();
			}
			ViewCompat.postInvalidateOnAnimation(this);
			return;
		}

		if (mScrollState == SCROLL_STATE_SETTLING) {
			int count = mSlots.size();
			if (count == 0) {
				abortScrollAndSettleToPage(-1, false);
				return;
			}
			int finalPage = mTargetPage >= 0
				? Math.max(0, Math.min(mTargetPage, count - 1))
				: getNearestLogicalPageFromScroll();
			abortScrollAndSettleToPage(finalPage, finalPage >= 0);
		}
	}

	private boolean canChildScroll(@NonNull View view, boolean checkSelf, int delta, int x, int y) {
		if (view instanceof ViewGroup) {
			ViewGroup group = (ViewGroup) view;
			int scrollX = view.getScrollX();
			int scrollY = view.getScrollY();
			for (int i = group.getChildCount() - 1; i >= 0; i--) {
				View child = group.getChildAt(i);
				if (child.getVisibility() != VISIBLE) {
					continue;
				}
				int childX = x + scrollX - child.getLeft() - Math.round(child.getTranslationX());
				int childY = y + scrollY - child.getTop() - Math.round(child.getTranslationY());
				if (childX >= 0 && childX < child.getWidth() && childY >= 0 && childY < child.getHeight()) {
					if (canChildScroll(child, true, delta, childX, childY)) {
						return true;
					}
				}
			}
		}
		if (!checkSelf) {
			return false;
		}
		return mIsHorizontal ? view.canScrollHorizontally(-delta) : view.canScrollVertically(-delta);
	}

	@Override
	public boolean canScrollHorizontally(int direction) {
		if (!mIsHorizontal || !mScrollEnabled || mSlots.size() <= 1) {
			return false;
		}
		int scrollX = getScrollX();
		return direction < 0 ? scrollX > 0 : scrollX < getMaxScroll();
	}

	@Override
	public boolean canScrollVertically(int direction) {
		if (mIsHorizontal) {
			return super.canScrollVertically(direction);
		}
		if (!mScrollEnabled || mSlots.size() <= 1) {
			return false;
		}
		int scrollY = getScrollY();
		return direction < 0 ? scrollY > 0 : scrollY < getMaxScroll();
	}

	private void onSecondaryPointerUp(@NonNull MotionEvent ev) {
		int pointerIndex = ev.getActionIndex();
		int pointerId = ev.getPointerId(pointerIndex);
		if (pointerId == mActivePointerId) {
			int newIndex = pointerIndex == 0 ? 1 : 0;
			float newX = ev.getX(newIndex);
			float newY = ev.getY(newIndex);
			mDownX += newX - mLastX;
			mDownY += newY - mLastY;
			mActivePointerId = ev.getPointerId(newIndex);
			mLastX = newX;
			mLastY = newY;
			if (mVelocityTracker != null) {
				mVelocityTracker.clear();
			}
		}
	}

	private void resetTouchState() {
		mIsBeingDragged = false;
		mIsUnableToDrag = false;
		mDisallowIntercept = false;
		mNeedsReanchor = false;
		mActivePointerId = MotionEvent.INVALID_POINTER_ID;
		mScrollRemainder = 0f;
		releaseEdgeEffects();
		recycleVelocityTracker();
	}

	private void initOrResetVelocityTracker() {
		if (mVelocityTracker == null) {
			mVelocityTracker = VelocityTracker.obtain();
		} else {
			mVelocityTracker.clear();
		}
	}

	private void ensureVelocityTracker() {
		if (mVelocityTracker == null) {
			mVelocityTracker = VelocityTracker.obtain();
		}
	}

	private void recycleVelocityTracker() {
		if (mVelocityTracker != null) {
			mVelocityTracker.recycle();
			mVelocityTracker = null;
		}
	}

	private void dismissSoftKeyboard() {
		Context context = getContext();
		InputMethodManager imm = (InputMethodManager) context.getSystemService(Context.INPUT_METHOD_SERVICE);
		if (imm != null && getWindowToken() != null) {
			imm.hideSoftInputFromWindow(getWindowToken(), 0);
		}
	}

	// endregion

	// region EdgeEffect rendering

	private boolean canUseEdgeEffect() {
		if (mOverdrag || mOverScrollMode == OVERSCROLL_MODE_NEVER) {
			return false;
		}
		if (mOverScrollMode == OVERSCROLL_MODE_ALWAYS) {
			return !mSlots.isEmpty();
		}
		return mSlots.size() > 1;
	}

	private void releaseEdgeEffects() {
		boolean needsInvalidate = false;
		if (!mStartEdge.isFinished()) {
			mStartEdge.onRelease();
			needsInvalidate = true;
		}
		if (!mEndEdge.isFinished()) {
			mEndEdge.onRelease();
			needsInvalidate = true;
		}
		if (needsInvalidate) {
			ViewCompat.postInvalidateOnAnimation(this);
		}
	}

	@Override
	public void draw(@NonNull Canvas canvas) {
		super.draw(canvas);
		if (mStartEdge.isFinished() && mEndEdge.isFinished()) {
			return;
		}
		boolean needsInvalidate = false;
		int width = getWidth();
		int height = getHeight();
		if (width <= 0 || height <= 0) {
			return;
		}

		if (mIsHorizontal) {
			if (!mStartEdge.isFinished()) {
				int save = canvas.save();
				canvas.rotate(270f);
				canvas.translate(-height, getScrollX());
				mStartEdge.setSize(height, width);
				needsInvalidate |= mStartEdge.draw(canvas);
				canvas.restoreToCount(save);
			}
			if (!mEndEdge.isFinished()) {
				int save = canvas.save();
				canvas.rotate(90f);
				canvas.translate(0f, -(getScrollX() + width));
				mEndEdge.setSize(height, width);
				needsInvalidate |= mEndEdge.draw(canvas);
				canvas.restoreToCount(save);
			}
		} else {
			if (!mStartEdge.isFinished()) {
				int save = canvas.save();
				canvas.translate(0f, getScrollY());
				mStartEdge.setSize(width, height);
				needsInvalidate |= mStartEdge.draw(canvas);
				canvas.restoreToCount(save);
			}
			if (!mEndEdge.isFinished()) {
				int save = canvas.save();
				canvas.rotate(180f);
				canvas.translate(-width, -(getScrollY() + height));
				mEndEdge.setSize(width, height);
				needsInvalidate |= mEndEdge.draw(canvas);
				canvas.restoreToCount(save);
			}
		}

		if (needsInvalidate) {
			ViewCompat.postInvalidateOnAnimation(this);
		}
	}

	// endregion

	// region Event dispatching

	private void emitPageScrollFromCurrentOffset() {
		if (mIsAdjustingLayout || mSlots.isEmpty()) {
			return;
		}
		int lastIndex = mSlots.size() - 1;
		double pageFloat = getLogicalPageFloat();
		if (!Double.isFinite(pageFloat)) {
			return;
		}

		int position;
		double offset;
		if (pageFloat < 0.0) {
			position = 0;
			offset = pageFloat;
		} else if (pageFloat >= lastIndex) {
			position = lastIndex;
			offset = pageFloat - lastIndex;
		} else {
			double floored = Math.floor(pageFloat);
			position = (int) floored;
			offset = pageFloat - floored;
			if (offset < 1e-4) {
				offset = 0.0;
			} else if (1.0 - offset < 1e-4) {
				position = Math.min(lastIndex, position + 1);
				offset = 0.0;
			}
		}

		emitPageScroll(position, offset);
	}

	private void emitPageScroll(int position, double offset) {
		int surfaceId = UIManagerHelper.getSurfaceId(this);
		dispatchEvent(new PagerViewEvents.OnPageScrollEvent(surfaceId, getId(), position, offset));
	}

	private void emitPageSelectedIfNeeded(int position) {
		if (position < 0 || position == mLastEmittedSelectedPage) {
			return;
		}
		mLastEmittedSelectedPage = position;
		int surfaceId = UIManagerHelper.getSurfaceId(this);
		dispatchEvent(new PagerViewEvents.OnPageSelectedEvent(surfaceId, getId(), position));
	}

	private void setScrollState(int nextState) {
		if (mScrollState == nextState) {
			return;
		}
		mScrollState = nextState;
		String stateName;
		if (nextState == SCROLL_STATE_DRAGGING) {
			stateName = "dragging";
		} else if (nextState == SCROLL_STATE_SETTLING) {
			stateName = "settling";
		} else {
			stateName = "idle";
		}
		int surfaceId = UIManagerHelper.getSurfaceId(this);
		dispatchEvent(new PagerViewEvents.OnPageScrollStateChangedEvent(surfaceId, getId(), stateName));
	}

	private void dispatchEvent(@NonNull Event<?> event) {
		Context context = getContext();
		if (!(context instanceof ReactContext)) {
			return;
		}
		EventDispatcher dispatcher = UIManagerHelper.getEventDispatcherForReactTag((ReactContext) context, getId());
		if (dispatcher != null) {
			dispatcher.dispatchEvent(event);
		}
	}

	// endregion

	// region @sdcx/coordination (GestureClaimParticipant & ScrollableComposite)

	@Override
	public int getGestureClaimPolicy() {
		return mIsHorizontal ? POLICY_HORIZONTAL_PREFERRED : POLICY_DEFAULT;
	}

	@Nullable
	private PageSlotLayout getActiveSlot() {
		if (mCurrentPage < 0 || mCurrentPage >= mSlots.size()) {
			return null;
		}
		return mSlots.get(mCurrentPage);
	}

	@Nullable
	private View findPrimaryChildTarget() {
		PageSlotLayout activeSlot = getActiveSlot();
		if (activeSlot == null) {
			return null;
		}
		return ScrollableLookup.findVisibleVerticalScrollable(activeSlot, activeSlot, false, this);
	}

	@Nullable
	@Override
	public View getActiveScrollableView() {
		PageSlotLayout activeSlot = getActiveSlot();
		if (activeSlot != null) {
			View inner = ScrollableLookup.findVisibleVerticalScrollable(this, activeSlot, true, this);
			if (inner != null) {
				return inner;
			}
		}
		return !mIsHorizontal ? this : null;
	}

	@Override
	public boolean canCompositeScrollVertically(int direction) {
		View primary = findPrimaryChildTarget();
		if (primary != null && ScrollCoordination.canScrollVertically(primary, direction)) {
			return true;
		}
		return !mIsHorizontal && canScrollVertically(direction);
	}

	@Override
	public boolean isCompositeContentFillViewport() {
		View primary = findPrimaryChildTarget();
		if (primary != null && ScrollCoordination.isContentFillViewport(primary)) {
			return true;
		}
		return !mIsHorizontal && mSlots.size() > 1;
	}

	@Override
	public void scrollCompositeToTop(boolean animated) {
		View primary = findPrimaryChildTarget();
		if (primary != null) {
			ScrollCoordination.scrollToTop(primary, animated);
		}
		if (!mIsHorizontal && !mSlots.isEmpty() && (mCurrentPage > 0 || getScrollY() > 0)) {
			navigateToPage(0, animated);
		}
	}

	@Override
	public int ensureViewVisible(@NonNull View targetView, int extraBottomPx) {
		if (!ScrollableLookup.isDescendant(this, targetView)) {
			return 0;
		}
		return FocusVisibilityHelper.ensureViewVisibleInContainer(this, targetView, extraBottomPx);
	}

	// endregion
}
