package com.reactnative.pulltorefresh;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import android.widget.AbsListView;
import android.widget.HorizontalScrollView;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.NestedScrollingChild3;
import androidx.core.view.NestedScrollingChildHelper;
import androidx.core.view.NestedScrollingParent3;
import androidx.core.view.NestedScrollingParentHelper;
import androidx.core.view.ScrollingView;
import androidx.core.view.ViewCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.uimanager.ViewProps;
import com.facebook.react.uimanager.events.NativeGestureUtil;
import com.facebook.react.views.view.ReactViewGroup;
import com.sdcx.coordination.FocusVisibilityHelper;
import com.sdcx.coordination.GestureClaimParticipant;
import com.sdcx.coordination.OverscrollOwner;
import com.sdcx.coordination.ScrollCoordination;
import com.sdcx.coordination.ScrollableComposite;
import com.sdcx.coordination.ScrollableLookup;

import java.lang.ref.WeakReference;
import java.util.WeakHashMap;

public class PullToRefresh extends ReactViewGroup
	implements NestedScrollingParent3, NestedScrollingChild3, RefreshHost,
		ScrollableComposite, OverscrollOwner {

	private enum TriggerSource {
		GESTURE,
		AUTO_LOAD_MORE,
		PROGRAMMATIC
	}

	private static final float SPINNER_EPSILON = 0.5f;
	private static final int DEFAULT_FALLBACK_TRIGGER_DP = 56;
	private static final long BYPASSED_TOUCH_THRESHOLD_MS = 32L;
	private static final long NESTED_IDLE_SETTLE_DELAY_MS = 200L;

	private final NestedScrollingParentHelper mParentHelper;
	private final NestedScrollingChildHelper mChildHelper;
	private final PullToRefreshStateMachine mStateMachine = new PullToRefreshStateMachine();
	private final PullToRefreshMotionDriver mMotionDriver = new PullToRefreshMotionDriver();
	private final int mTouchSlop;
	private final int mMinFlingVelocity;
	private final int mMaxFlingVelocity;
	private final int[] mParentConsumed = new int[2];
	private final int[] mScrollOffset = new int[2];
	private final int[] mFallbackConsumed = new int[2];
	private final Rect mCandidateRect = new Rect();

	@Nullable
	private StateWrapper mStateWrapper;
	@Nullable
	private PullToRefreshHeader mHeaderView;
	@Nullable
	private PullToRefreshFooter mFooterView;
	@Nullable
	private View mContentView;
	@Nullable
	private WeakReference<View> mActiveNestedTargetRef;

	private boolean mShouldRequestDisallowInterceptTouchEvent = true;

	private float mSpinnerY = 0f;
	private float mRawDrag = 0f;
	private double mLastSyncedSpinnerDip = Double.NaN;

	private boolean mIsFingerDown = false;
	private boolean mCurrentTouchCancelled = false;
	private boolean mTouchNestedScrollActive = false;
	private long mLastDispatchTouchTimeMs = 0L;
	private boolean mDirectNestedScrollStarted = false;
	private boolean mDirectDragActive = false;
	private boolean mAxisLockedHorizontal = false;
	private boolean mTouchStartedInExclusiveVerticalChild = false;
	private int mActivePointerId = MotionEvent.INVALID_POINTER_ID;
	private float mDownX = 0f;
	private float mDownY = 0f;
	private float mLastDragY = 0f;
	private float mDragRemainder = 0f;
	private int mNestedYOffset = 0;
	@Nullable
	private VelocityTracker mVelocityTracker;

	private boolean mDeferHeaderDraw = false;
	private final WeakHashMap<View, BodyTranslationRecord> mAppliedBodyTranslations = new WeakHashMap<>();

	private static final class BodyTranslationRecord {
		float applied;
		float lastTotal;
	}

	private final Runnable mNestedIdleSettleRunnable = new Runnable() {
		@Override
		public void run() {
			if (mTouchNestedScrollActive && mSpinnerY != 0f) {
				forceStopTouchNestedScrollAndSettle();
			}
		}
	};

	public PullToRefresh(Context context) {
		super(context);
		mParentHelper = new NestedScrollingParentHelper(this);
		mChildHelper = new NestedScrollingChildHelper(this);
		ViewConfiguration configuration = ViewConfiguration.get(context);
		mTouchSlop = configuration.getScaledTouchSlop();
		mMinFlingVelocity = configuration.getScaledMinimumFlingVelocity();
		mMaxFlingVelocity = configuration.getScaledMaximumFlingVelocity();
		setOverflow(ViewProps.HIDDEN);
		setNestedScrollingEnabled(true);
	}

	@Override
	public int getOverscrollOwnership() {
		int ownership = OverscrollOwner.OVERSCROLL_NONE;
		if (mHeaderView != null) {
			ownership |= OverscrollOwner.OVERSCROLL_TOP;
		}
		if (mFooterView != null) {
			ownership |= OverscrollOwner.OVERSCROLL_BOTTOM;
		}
		return ownership;
	}

	@Override
	@Nullable
	public View getActiveScrollableView() {
		View target = getPrimaryScrollTarget();
		if (target == null) {
			return null;
		}
		View resolved = ScrollCoordination.resolveActiveScrollable(target);
		return resolved != null ? resolved : target;
	}

	@Override
	public boolean canCompositeScrollVertically(int direction) {
		return canContentScrollVertically(direction);
	}

	private boolean canContentScrollVertically(int direction) {
		View target = getPrimaryScrollTarget();
		return target != null && ScrollCoordination.canScrollVertically(target, direction);
	}

	@Override
	public boolean isCompositeContentFillViewport() {
		return isContentFillViewport();
	}

	private boolean isContentFillViewport() {
		View target = getPrimaryScrollTarget();
		if (target == null) {
			return false;
		}
		return ScrollCoordination.isContentFillViewport(target);
	}

	@Override
	public void scrollCompositeToTop(boolean animated) {
		scrollContentToTop(animated);
	}

	private void scrollContentToTop(boolean animated) {
		View target = getPrimaryScrollTarget();
		if (target != null) {
			ScrollCoordination.scrollToTop(target, animated);
		}
	}

	@Override
	public int ensureViewVisible(@NonNull View targetView, int extraBottomPx) {
		return FocusVisibilityHelper.ensureViewVisibleInContainer(this, targetView, extraBottomPx);
	}

	public void setStateWrapper(@Nullable StateWrapper stateWrapper) {
		boolean firstAttach = (mStateWrapper == null);
		mStateWrapper = stateWrapper;
		if (stateWrapper == null) {
			mLastSyncedSpinnerDip = Double.NaN;
			return;
		}
		ReadableMap currentState = stateWrapper.getStateData();
		if (currentState != null && currentState.hasKey("spinnerY")) {
			mLastSyncedSpinnerDip = currentState.getDouble("spinnerY");
		} else if (firstAttach) {
			mLastSyncedSpinnerDip = Double.NaN;
		}
		syncFabricSpinnerState(mSpinnerY);
	}

	public void setShouldRequestDisallowInterceptTouchEvent(boolean disallow) {
		mShouldRequestDisallowInterceptTouchEvent = disallow;
	}

	@Override
	public void onViewAdded(View child) {
		super.onViewAdded(child);
		if (child instanceof PullToRefreshHeader) {
			if (mHeaderView != null && mHeaderView != child) {
				mHeaderView.detachHost(this);
			}
			mHeaderView = (PullToRefreshHeader) child;
			mHeaderView.attachHost(this);
			mStateMachine.setHeaderState(PullToRefreshState.Idle, null);
			applySpinnerTranslation();
			applyPendingProgrammaticStateIfReady();
		} else if (child instanceof PullToRefreshFooter) {
			if (mFooterView != null && mFooterView != child) {
				mFooterView.detachHost(this);
			}
			mFooterView = (PullToRefreshFooter) child;
			mFooterView.attachHost(this);
			mStateMachine.setFooterState(PullToRefreshState.Idle, null);
			if (getHeight() > 0) {
				mFooterView.updateContainerHeight(getHeight());
			}
			applySpinnerTranslation();
			applyPendingProgrammaticStateIfReady();
		} else {
			mContentView = child;
			mActiveNestedTargetRef = null;
			applySpinnerTranslation();
		}
	}

	@Override
	public void onViewRemoved(View child) {
		super.onViewRemoved(child);
		if (child == mHeaderView) {
			child.setTranslationY(0f);
			mHeaderView.detachHost(this);
			mHeaderView.resetTransientState();
			mHeaderView = null;
			mStateMachine.setHeaderState(PullToRefreshState.Idle, null);
			if (mSpinnerY > 0f) {
				animateSpinnerTo(0f);
			}
		} else if (child == mFooterView) {
			child.setTranslationY(0f);
			mFooterView.detachHost(this);
			mFooterView.resetTransientState();
			mFooterView = null;
			mStateMachine.setFooterState(PullToRefreshState.Idle, null);
			if (mSpinnerY < 0f) {
				animateSpinnerTo(0f);
			}
		} else {
			BodyTranslationRecord record = mAppliedBodyTranslations.remove(child);
			if (record != null
				&& Math.abs(record.applied) > 0.001f
				&& Math.abs(child.getTranslationY() - record.lastTotal) <= 0.01f) {
				child.setTranslationY(child.getTranslationY() - record.applied);
			}
			if (child == mContentView) {
				mActiveNestedTargetRef = null;
				mContentView = findRemainingContentChild(child);
				applySpinnerTranslation();
			}
		}
	}

	@Nullable
	private View findRemainingContentChild(View excluded) {
		for (int index = getChildCount() - 1; index >= 0; index--) {
			View candidate = getChildAt(index);
			if (candidate != excluded && candidate != mHeaderView && candidate != mFooterView) {
				return candidate;
			}
		}
		return null;
	}

	@Override
	protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
		super.onLayout(changed, left, top, right, bottom);
		int containerHeight = bottom - top;
		if (mFooterView != null && containerHeight > 0) {
			mFooterView.updateContainerHeight(containerHeight);
		}
		applySpinnerTranslation();
		applyPendingProgrammaticStateIfReady();
	}

	@Override
	protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
		super.onSizeChanged(width, height, oldWidth, oldHeight);
		if (height != oldHeight && mFooterView != null && height > 0) {
			mFooterView.updateContainerHeight(height);
		}
	}

	@Override
	protected void onDetachedFromWindow() {
		super.onDetachedFromWindow();
		cancelSettleAnimation();
		removeCallbacks(mNestedIdleSettleRunnable);
		recycleVelocityTracker();
		if (mDirectNestedScrollStarted) {
			mDirectNestedScrollStarted = false;
			mChildHelper.stopNestedScroll(ViewCompat.TYPE_TOUCH);
		}
		mChildHelper.stopNestedScroll(ViewCompat.TYPE_NON_TOUCH);
		mTouchNestedScrollActive = false;
		mDirectDragActive = false;
		mIsFingerDown = false;
		mActivePointerId = MotionEvent.INVALID_POINTER_ID;
	}

	@Override
	protected void dispatchDraw(@NonNull Canvas canvas) {
		boolean deferHeader = mHeaderView != null
			&& mHeaderView.getParent() == this
			&& mHeaderView.getProgressViewOffsetPx() > 0
			&& mSpinnerY > 0f;
		if (!deferHeader) {
			super.dispatchDraw(canvas);
			return;
		}
		int saveCount = canvas.save();
		mDeferHeaderDraw = true;
		super.dispatchDraw(canvas);
		mDeferHeaderDraw = false;
		drawChild(canvas, mHeaderView, getDrawingTime());
		canvas.restoreToCount(saveCount);
	}

	@Override
	protected boolean drawChild(@NonNull Canvas canvas, @NonNull View child, long drawingTime) {
		if (child == mHeaderView) {
			if (mDeferHeaderDraw || mSpinnerY <= 0f) {
				return false;
			}
			int offsetTopPx = mHeaderView.getProgressViewOffsetPx();
			if (offsetTopPx > 0) {
				int saveCount = canvas.save();
				canvas.clipRect(0, offsetTopPx, getWidth(), getHeight());
				boolean drawn = super.drawChild(canvas, child, drawingTime);
				canvas.restoreToCount(saveCount);
				return drawn;
			}
		} else if (child == mFooterView) {
			if (mSpinnerY >= 0f) {
				return false;
			}
		}
		return super.drawChild(canvas, child, drawingTime);
	}

	// region RefreshHost

	@Override
	public void onHeaderRefreshingRequested(boolean refreshing) {
		if (mHeaderView == null) {
			return;
		}
		if (refreshing) {
			if (mStateMachine.getHeaderState() == PullToRefreshState.Refreshing) {
				return;
			}
			if (getHeaderTriggerHeight() <= 0) {
				return;
			}
			beginHeaderRefreshing(TriggerSource.PROGRAMMATIC);
		} else {
			endHeaderRefreshing();
		}
	}

	@Override
	public void onHeaderProgressViewOffsetChanged(float offsetDp) {
		applySpinnerTranslation();
		invalidate();
	}

	@Override
	public void onHeaderHeightChanged(int heightPx) {
		applySpinnerTranslation();
		if (mStateMachine.getHeaderState() == PullToRefreshState.Refreshing
			&& !isUserInteracting()
			&& !mMotionDriver.isAnimating()
			&& mSpinnerY > 0f
			&& heightPx > 0) {
			setSpinnerY(heightPx);
			syncRawDragFromSpinner();
			syncFabricSpinnerState(heightPx);
		} else {
			applyPendingProgrammaticStateIfReady();
		}
	}

	@Override
	public boolean isHeaderInteractive() {
		return mStateMachine.isHeaderInteractive(mSpinnerY);
	}

	@Override
	public void onFooterRefreshingRequested(boolean refreshing) {
		if (mFooterView == null) {
			return;
		}
		if (refreshing) {
			if (mStateMachine.getFooterState() == PullToRefreshState.Refreshing || mFooterView.isNoMoreData()) {
				return;
			}
			if (getFooterTriggerHeight() <= 0) {
				return;
			}
			beginFooterRefreshing(TriggerSource.PROGRAMMATIC);
		} else {
			endFooterRefreshing();
		}
	}

	@Override
	public void onFooterNoMoreDataChanged(boolean noMoreData) {
		if (noMoreData && mStateMachine.getFooterState() == PullToRefreshState.Coming) {
			setFooterState(PullToRefreshState.Idle);
		}
	}

	@Override
	public void onFooterManualChanged(boolean manual) {
		if (!manual && mStateMachine.getFooterState() == PullToRefreshState.Coming) {
			setFooterState(PullToRefreshState.Idle);
		}
	}

	@Override
	public void onFooterHeightChanged(int heightPx) {
		applySpinnerTranslation();
		if (mStateMachine.getFooterState() == PullToRefreshState.Refreshing
			&& !isUserInteracting()
			&& !mMotionDriver.isAnimating()
			&& mSpinnerY < 0f
			&& heightPx > 0) {
			setSpinnerY(-heightPx);
			syncRawDragFromSpinner();
			syncFabricSpinnerState(-heightPx);
		} else {
			applyPendingProgrammaticStateIfReady();
		}
	}

	@Override
	public boolean isFooterInteractive() {
		return mStateMachine.isFooterInteractive(mSpinnerY);
	}

	// endregion

	// region State machine & animation

	private void applyPendingProgrammaticStateIfReady() {
		if (mHeaderView != null
			&& mHeaderView.isRefreshingRequested()
			&& mStateMachine.getHeaderState() != PullToRefreshState.Refreshing
			&& mStateMachine.getFooterState() != PullToRefreshState.Refreshing
			&& getHeaderTriggerHeight() > 0) {
			beginHeaderRefreshing(TriggerSource.PROGRAMMATIC);
		} else if (mFooterView != null
			&& mFooterView.isRefreshingRequested()
			&& !mFooterView.isNoMoreData()
			&& mStateMachine.getFooterState() != PullToRefreshState.Refreshing
			&& mStateMachine.getHeaderState() != PullToRefreshState.Refreshing
			&& getFooterTriggerHeight() > 0) {
			beginFooterRefreshing(TriggerSource.PROGRAMMATIC);
		}
	}

	private void beginHeaderRefreshing(@NonNull TriggerSource source) {
		if (mHeaderView == null || mStateMachine.getFooterState() == PullToRefreshState.Refreshing) {
			return;
		}
		int targetHeight = getEffectiveHeaderTriggerHeight();
		if (source == TriggerSource.PROGRAMMATIC) {
			scrollContentToTop(true);
		}
		setHeaderState(PullToRefreshState.Refreshing);
		animateSpinnerTo(targetHeight);
		if (source == TriggerSource.GESTURE) {
			mHeaderView.dispatchRefresh();
		}
	}

	private void endHeaderRefreshing() {
		PullToRefreshState headerState = mStateMachine.getHeaderState();
		if (headerState == PullToRefreshState.Refreshing || headerState == PullToRefreshState.Coming) {
			setHeaderState(PullToRefreshState.Idle);
		}
		if (mMotionDriver.isAnimating() && mMotionDriver.getTargetY() > 0f) {
			cancelSettleAnimation();
		}
		if (mSpinnerY > 0f && !isUserInteracting()) {
			animateSpinnerTo(0f);
		} else if (mSpinnerY == 0f) {
			syncFabricSpinnerState(0f);
		}
	}

	private void beginFooterRefreshing(@NonNull TriggerSource source) {
		if (mFooterView == null || mFooterView.isNoMoreData() || mStateMachine.getHeaderState() == PullToRefreshState.Refreshing) {
			return;
		}
		int targetHeight = getEffectiveFooterTriggerHeight();
		setFooterState(PullToRefreshState.Refreshing);
		animateSpinnerTo(-targetHeight);
		if (source == TriggerSource.GESTURE || source == TriggerSource.AUTO_LOAD_MORE) {
			mFooterView.dispatchRefresh();
		}
	}

	private void endFooterRefreshing() {
		PullToRefreshState footerState = mStateMachine.getFooterState();
		if (footerState == PullToRefreshState.Refreshing || footerState == PullToRefreshState.Coming) {
			setFooterState(PullToRefreshState.Idle);
		}
		if (mMotionDriver.isAnimating() && mMotionDriver.getTargetY() < 0f) {
			cancelSettleAnimation();
		}
		if (mSpinnerY < 0f && !isUserInteracting()) {
			animateSpinnerTo(0f);
		} else if (mSpinnerY == 0f) {
			syncFabricSpinnerState(0f);
		}
	}

	private void setHeaderState(@NonNull PullToRefreshState nextState) {
		mStateMachine.setHeaderState(nextState, mHeaderView);
	}

	private void setFooterState(@NonNull PullToRefreshState nextState) {
		mStateMachine.setFooterState(nextState, mFooterView);
	}

	private boolean canPullHeader() {
		return mStateMachine.canPullHeader(mHeaderView);
	}

	private boolean canPullFooter() {
		return mStateMachine.canPullFooter(mFooterView);
	}

	private boolean shouldAutoLoadMore() {
		return mStateMachine.shouldAutoLoadMore(mFooterView, isContentFillViewport());
	}

	private boolean isUserInteracting() {
		return mIsFingerDown || mDirectDragActive || mTouchNestedScrollActive;
	}

	private int getHeaderTriggerHeight() {
		return mHeaderView != null ? mHeaderView.getHeight() : 0;
	}

	private int getFooterTriggerHeight() {
		return mFooterView != null ? mFooterView.getHeight() : 0;
	}

	private int getEffectiveHeaderTriggerHeight() {
		int height = getHeaderTriggerHeight();
		return height > 0 ? height : Math.round(PixelUtil.toPixelFromDIP(DEFAULT_FALLBACK_TRIGGER_DP));
	}

	private int getEffectiveFooterTriggerHeight() {
		int height = getFooterTriggerHeight();
		return height > 0 ? height : Math.round(PixelUtil.toPixelFromDIP(DEFAULT_FALLBACK_TRIGGER_DP));
	}

	private float getHeaderMaxDrag() {
		return RefreshDamping.computeMaxDrag(getHeight(), getEffectiveHeaderTriggerHeight());
	}

	private float getFooterMaxDrag() {
		return RefreshDamping.computeMaxDrag(getHeight(), getEffectiveFooterTriggerHeight());
	}

	private void setSpinnerY(float nextSpinnerY) {
		if (Math.abs(nextSpinnerY) < 0.01f) {
			nextSpinnerY = 0f;
		}
		float previousSpinnerY = mSpinnerY;
		boolean wasHeaderVisible = previousSpinnerY > 0f;
		boolean isHeaderVisible = nextSpinnerY > 0f;
		boolean wasFooterVisible = previousSpinnerY < 0f;
		boolean isFooterVisible = nextSpinnerY < 0f;
		mSpinnerY = nextSpinnerY;
		applySpinnerTranslation();
		if (wasHeaderVisible != isHeaderVisible
			|| wasFooterVisible != isFooterVisible
			|| (isHeaderVisible && mHeaderView != null && mHeaderView.getProgressViewOffsetPx() > 0)) {
			invalidate();
		}

		if (mHeaderView != null && (previousSpinnerY > 0f || nextSpinnerY > 0f)) {
			mHeaderView.dispatchOffsetChanged(nextSpinnerY > 0f ? Math.round(nextSpinnerY) : 0);
		}
		if (mFooterView != null && (previousSpinnerY < 0f || nextSpinnerY < 0f)) {
			mFooterView.dispatchOffsetChanged(nextSpinnerY < 0f ? Math.round(-nextSpinnerY) : 0);
		}
	}

	private void applySpinnerTranslation() {
		int childCount = getChildCount();
		for (int index = 0; index < childCount; index++) {
			View child = getChildAt(index);
			if (child != mHeaderView && child != mFooterView) {
				BodyTranslationRecord record = mAppliedBodyTranslations.get(child);
				float currentY = child.getTranslationY();
				float baseY = (record != null && Math.abs(currentY - record.lastTotal) <= 0.01f)
					? (currentY - record.applied)
					: currentY;
				float nextTotal = baseY + mSpinnerY;
				if (Math.abs(nextTotal - currentY) > 0.001f) {
					child.setTranslationY(nextTotal);
				}
				if (Math.abs(mSpinnerY) > 0.001f) {
					if (record == null) {
						record = new BodyTranslationRecord();
						mAppliedBodyTranslations.put(child, record);
					}
					record.applied = mSpinnerY;
					record.lastTotal = nextTotal;
				} else if (record != null) {
					mAppliedBodyTranslations.remove(child);
				}
			}
		}
		if (mHeaderView != null && mHeaderView.getParent() == this) {
			int headerHeight = mHeaderView.getHeight();
			int intendedTop = -headerHeight + mHeaderView.getProgressViewOffsetPx();
			float correction = intendedTop - mHeaderView.getTop();
			mHeaderView.setTranslationY(mSpinnerY + correction);
			int desiredVisibility = mSpinnerY > 0f ? VISIBLE : INVISIBLE;
			if (mHeaderView.getVisibility() != desiredVisibility) {
				mHeaderView.setVisibility(desiredVisibility);
			}
		}
		if (mFooterView != null && mFooterView.getParent() == this) {
			int intendedTop = getHeight();
			float correction = intendedTop - mFooterView.getTop();
			mFooterView.setTranslationY(mSpinnerY + correction);
			int desiredVisibility = mSpinnerY < 0f ? VISIBLE : INVISIBLE;
			if (mFooterView.getVisibility() != desiredVisibility) {
				mFooterView.setVisibility(desiredVisibility);
			}
		}
	}

	private void syncRawDragFromSpinner() {
		if (mSpinnerY > 0f) {
			mRawDrag = RefreshDamping.inverseDamp(mSpinnerY, getHeaderMaxDrag());
		} else if (mSpinnerY < 0f) {
			mRawDrag = -RefreshDamping.inverseDamp(-mSpinnerY, getFooterMaxDrag());
		} else {
			mRawDrag = 0f;
		}
	}

	private void cancelSettleAnimation() {
		mMotionDriver.cancel(this);
	}

	private void animateSpinnerTo(float targetY) {
		mMotionDriver.animateTo(this, mSpinnerY, targetY, new PullToRefreshMotionDriver.Listener() {
			@Override
			public void onFrame(float spinnerY) {
				setSpinnerY(spinnerY);
			}

			@Override
			public void onComplete(float finalY) {
				setSpinnerY(finalY);
				syncRawDragFromSpinner();
				syncFabricSpinnerState(finalY);
			}
		});
	}

	private void settleOnTouchRelease() {
		settleOnTouchRelease(false);
	}

	private void settleOnTouchRelease(boolean cancelled) {
		if (mSpinnerY > 0f) {
			if (!cancelled && mStateMachine.getHeaderState() == PullToRefreshState.Coming && mHeaderView != null) {
				beginHeaderRefreshing(TriggerSource.GESTURE);
			} else if (mStateMachine.getHeaderState() == PullToRefreshState.Refreshing && mHeaderView != null) {
				int triggerHeight = getEffectiveHeaderTriggerHeight();
				animateSpinnerTo(mSpinnerY >= triggerHeight * 0.5f ? triggerHeight : 0f);
			} else {
				setHeaderState(PullToRefreshState.Idle);
				animateSpinnerTo(0f);
			}
			return;
		}
		if (mSpinnerY < 0f) {
			if (!cancelled && mStateMachine.getFooterState() == PullToRefreshState.Coming && mFooterView != null && !mFooterView.isNoMoreData()) {
				beginFooterRefreshing(TriggerSource.GESTURE);
			} else if (mStateMachine.getFooterState() == PullToRefreshState.Refreshing && mFooterView != null) {
				int triggerHeight = getEffectiveFooterTriggerHeight();
				animateSpinnerTo(-mSpinnerY >= triggerHeight * 0.5f ? -triggerHeight : 0f);
			} else {
				setFooterState(PullToRefreshState.Idle);
				animateSpinnerTo(0f);
			}
			return;
		}
		if (mStateMachine.getHeaderState() == PullToRefreshState.Coming) {
			setHeaderState(PullToRefreshState.Idle);
		}
		if (mStateMachine.getFooterState() == PullToRefreshState.Coming) {
			setFooterState(PullToRefreshState.Idle);
		}
		syncFabricSpinnerState(0f);
	}

	private void syncFabricSpinnerState(float spinnerPx) {
		if (mStateWrapper == null) {
			return;
		}
		double spinnerDip = Math.abs(spinnerPx) < SPINNER_EPSILON ? 0.0 : PixelUtil.toDIPFromPixel(spinnerPx);
		if (!Double.isNaN(mLastSyncedSpinnerDip) && Math.abs(mLastSyncedSpinnerDip - spinnerDip) < 0.1) {
			return;
		}
		mLastSyncedSpinnerDip = spinnerDip;
		WritableMap map = Arguments.createMap();
		map.putDouble("spinnerY", spinnerDip);
		mStateWrapper.updateState(map);
	}

	// endregion

	// region Unified Delta pipeline

	private int consumePreScroll(int dy, int type) {
		if (dy > 0 && mSpinnerY > 0f) {
			float retract = Math.min(dy, mSpinnerY);
			float nextSpinner = Math.max(0f, mSpinnerY - retract);
			setSpinnerY(nextSpinner);
			mRawDrag = nextSpinner > 0f ? RefreshDamping.inverseDamp(nextSpinner, getHeaderMaxDrag()) : 0f;
			if (type == ViewCompat.TYPE_TOUCH && mStateMachine.getHeaderState() == PullToRefreshState.Coming) {
				int triggerHeight = getHeaderTriggerHeight();
				if (triggerHeight <= 0 || nextSpinner < triggerHeight) {
					setHeaderState(PullToRefreshState.Idle);
				}
			}
			return Math.min(dy, Math.round(retract));
		}
		if (dy < 0 && mSpinnerY < 0f) {
			float available = -mSpinnerY;
			float retract = Math.min(-dy, available);
			float nextSpinner = Math.min(0f, mSpinnerY + retract);
			setSpinnerY(nextSpinner);
			mRawDrag = nextSpinner < 0f ? -RefreshDamping.inverseDamp(-nextSpinner, getFooterMaxDrag()) : 0f;
			if (type == ViewCompat.TYPE_TOUCH && mStateMachine.getFooterState() == PullToRefreshState.Coming) {
				int triggerHeight = getFooterTriggerHeight();
				if (triggerHeight <= 0 || -nextSpinner < triggerHeight) {
					setFooterState(PullToRefreshState.Idle);
				}
			}
			return -Math.min(-dy, Math.round(retract));
		}
		return 0;
	}

	private int consumePostScroll(int dyUnconsumed, int type) {
		if (dyUnconsumed < 0) {
			if (type != ViewCompat.TYPE_TOUCH || !canPullHeader() || ScrollCoordination.canAncestorContainerDrag(this, -1)) {
				return 0;
			}
			if (mMotionDriver.isAnimating()) {
				cancelSettleAnimation();
				syncRawDragFromSpinner();
			}
			float maxDrag = getHeaderMaxDrag();
			if (mRawDrag < 0f) {
				mRawDrag = 0f;
			}
			mRawDrag += -dyUnconsumed;
			float nextSpinner = RefreshDamping.damp(mRawDrag, maxDrag);
			setSpinnerY(nextSpinner);
			if (mStateMachine.getHeaderState() != PullToRefreshState.Refreshing) {
				int triggerHeight = getHeaderTriggerHeight();
				if (triggerHeight > 0 && nextSpinner >= triggerHeight) {
					setHeaderState(PullToRefreshState.Coming);
				} else {
					setHeaderState(PullToRefreshState.Idle);
				}
			}
			return dyUnconsumed;
		}
		if (dyUnconsumed > 0) {
			if (!canPullFooter() || ScrollCoordination.canAncestorContainerDrag(this, 1)) {
				return 0;
			}
			if (shouldAutoLoadMore()) {
				beginFooterRefreshing(TriggerSource.AUTO_LOAD_MORE);
				return dyUnconsumed;
			}
			if (type != ViewCompat.TYPE_TOUCH || mFooterView == null) {
				return 0;
			}
			boolean allowFooterPull = mFooterView.isManual()
				|| mFooterView.isNoMoreData()
				|| mStateMachine.getFooterState() == PullToRefreshState.Refreshing
				|| isContentFillViewport();
			if (!allowFooterPull) {
				return 0;
			}
			if (mMotionDriver.isAnimating()) {
				cancelSettleAnimation();
				syncRawDragFromSpinner();
			}
			float maxDrag = getFooterMaxDrag();
			if (mRawDrag > 0f) {
				mRawDrag = 0f;
			}
			mRawDrag -= dyUnconsumed;
			float nextSpinner = -RefreshDamping.damp(-mRawDrag, maxDrag);
			setSpinnerY(nextSpinner);
			if (mStateMachine.getFooterState() != PullToRefreshState.Refreshing && !mFooterView.isNoMoreData() && mFooterView.isManual()) {
				int triggerHeight = getFooterTriggerHeight();
				if (triggerHeight > 0 && -nextSpinner >= triggerHeight) {
					setFooterState(PullToRefreshState.Coming);
				} else {
					setFooterState(PullToRefreshState.Idle);
				}
			}
			return dyUnconsumed;
		}
		return 0;
	}

	// endregion

	// region NestedScrollingParent3

	@Override
	public boolean onStartNestedScroll(@NonNull View child, @NonNull View target, int axes, int type) {
		return (axes & ViewCompat.SCROLL_AXIS_VERTICAL) != 0;
	}

	@Override
	public boolean onStartNestedScroll(@NonNull View child, @NonNull View target, int axes) {
		return onStartNestedScroll(child, target, axes, ViewCompat.TYPE_TOUCH);
	}

	@Override
	public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes, int type) {
		mParentHelper.onNestedScrollAccepted(child, target, axes, type);
		startNestedScroll(axes & ViewCompat.SCROLL_AXIS_VERTICAL, type);
		if (type == ViewCompat.TYPE_TOUCH) {
			removeCallbacks(mNestedIdleSettleRunnable);
			mTouchNestedScrollActive = true;
			mActiveNestedTargetRef = new WeakReference<>(target);
			if (mDirectNestedScrollStarted) {
				mDirectNestedScrollStarted = false;
			}
			cancelSettleAnimation();
			syncRawDragFromSpinner();
		}
	}

	@Override
	public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes) {
		onNestedScrollAccepted(child, target, axes, ViewCompat.TYPE_TOUCH);
	}

	@Override
	public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed, int type) {
		if (type == ViewCompat.TYPE_TOUCH) {
			mTouchNestedScrollActive = true;
			mActiveNestedTargetRef = new WeakReference<>(target);
		}
		int selfConsumed = consumePreScroll(dy, type);
		consumed[1] += selfConsumed;

		int remainingDy = dy - selfConsumed;
		if (remainingDy != 0) {
			mParentConsumed[0] = 0;
			mParentConsumed[1] = 0;
			if (dispatchNestedPreScroll(dx, remainingDy, mParentConsumed, null, type)) {
				consumed[0] += mParentConsumed[0];
				consumed[1] += mParentConsumed[1];
			}
		}
		if (type == ViewCompat.TYPE_TOUCH) {
			scheduleNestedIdleSettleIfTouchBypassed();
		}
	}

	@Override
	public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed) {
		onNestedPreScroll(target, dx, dy, consumed, ViewCompat.TYPE_TOUCH);
	}

	@Override
	public void onNestedScroll(
		@NonNull View target,
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed,
		int type,
		@NonNull int[] consumed
	) {
		if (type == ViewCompat.TYPE_TOUCH) {
			mTouchNestedScrollActive = true;
			mActiveNestedTargetRef = new WeakReference<>(target);
		}
		mParentConsumed[0] = 0;
		mParentConsumed[1] = 0;
		dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, null, type, mParentConsumed);
		consumed[0] += mParentConsumed[0];
		consumed[1] += mParentConsumed[1];

		int remainingUnconsumed = dyUnconsumed - mParentConsumed[1];
		if (remainingUnconsumed != 0) {
			int selfConsumed = consumePostScroll(remainingUnconsumed, type);
			consumed[1] += selfConsumed;
		}
		if (type == ViewCompat.TYPE_TOUCH) {
			scheduleNestedIdleSettleIfTouchBypassed();
		}
	}

	@Override
	public void onNestedScroll(
		@NonNull View target,
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed,
		int type
	) {
		mFallbackConsumed[0] = 0;
		mFallbackConsumed[1] = 0;
		onNestedScroll(target, dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, type, mFallbackConsumed);
	}

	@Override
	public void onNestedScroll(
		@NonNull View target,
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed
	) {
		onNestedScroll(target, dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, ViewCompat.TYPE_TOUCH);
	}

	@Override
	public void onStopNestedScroll(@NonNull View target, int type) {
		mParentHelper.onStopNestedScroll(target, type);
		stopNestedScroll(type);
		if (type == ViewCompat.TYPE_TOUCH) {
			removeCallbacks(mNestedIdleSettleRunnable);
			mIsFingerDown = false;
			mTouchNestedScrollActive = false;
			settleOnTouchRelease(mCurrentTouchCancelled);
		}
	}

	@Override
	public void onStopNestedScroll(@NonNull View target) {
		onStopNestedScroll(target, ViewCompat.TYPE_TOUCH);
	}

	@Override
	public boolean onNestedPreFling(@NonNull View target, float velocityX, float velocityY) {
		if (mSpinnerY != 0f) {
			return true;
		}
		return dispatchNestedPreFling(velocityX, velocityY);
	}

	@Override
	public boolean onNestedFling(@NonNull View target, float velocityX, float velocityY, boolean consumed) {
		if (mSpinnerY != 0f) {
			return true;
		}
		return dispatchNestedFling(velocityX, velocityY, consumed);
	}

	@Override
	public int getNestedScrollAxes() {
		return mParentHelper.getNestedScrollAxes();
	}

	// endregion

	// region NestedScrollingChild3

	@Override
	public void setNestedScrollingEnabled(boolean enabled) {
		mChildHelper.setNestedScrollingEnabled(enabled);
	}

	@Override
	public boolean isNestedScrollingEnabled() {
		return mChildHelper.isNestedScrollingEnabled();
	}

	@Override
	public boolean startNestedScroll(int axes) {
		return mChildHelper.startNestedScroll(axes);
	}

	@Override
	public boolean startNestedScroll(int axes, int type) {
		return mChildHelper.startNestedScroll(axes, type);
	}

	@Override
	public void stopNestedScroll() {
		mChildHelper.stopNestedScroll();
	}

	@Override
	public void stopNestedScroll(int type) {
		mChildHelper.stopNestedScroll(type);
	}

	@Override
	public boolean hasNestedScrollingParent() {
		return mChildHelper.hasNestedScrollingParent();
	}

	@Override
	public boolean hasNestedScrollingParent(int type) {
		return mChildHelper.hasNestedScrollingParent(type);
	}

	@Override
	public boolean dispatchNestedPreScroll(
		int dx,
		int dy,
		@Nullable int[] consumed,
		@Nullable int[] offsetInWindow
	) {
		return mChildHelper.dispatchNestedPreScroll(dx, dy, consumed, offsetInWindow);
	}

	@Override
	public boolean dispatchNestedPreScroll(
		int dx,
		int dy,
		@Nullable int[] consumed,
		@Nullable int[] offsetInWindow,
		int type
	) {
		return mChildHelper.dispatchNestedPreScroll(dx, dy, consumed, offsetInWindow, type);
	}

	@Override
	public boolean dispatchNestedScroll(
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed,
		@Nullable int[] offsetInWindow
	) {
		return mChildHelper.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow);
	}

	@Override
	public boolean dispatchNestedScroll(
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed,
		@Nullable int[] offsetInWindow,
		int type
	) {
		return mChildHelper.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type);
	}

	@Override
	public void dispatchNestedScroll(
		int dxConsumed,
		int dyConsumed,
		int dxUnconsumed,
		int dyUnconsumed,
		@Nullable int[] offsetInWindow,
		int type,
		@NonNull int[] consumed
	) {
		mChildHelper.dispatchNestedScroll(dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, offsetInWindow, type, consumed);
	}

	@Override
	public boolean dispatchNestedPreFling(float velocityX, float velocityY) {
		return mChildHelper.dispatchNestedPreFling(velocityX, velocityY);
	}

	@Override
	public boolean dispatchNestedFling(float velocityX, float velocityY, boolean consumed) {
		return mChildHelper.dispatchNestedFling(velocityX, velocityY, consumed);
	}

	// endregion

	// region Direct-touch fallback (short list / non-nestedScroll / plain View)

	@Override
	public boolean dispatchTouchEvent(MotionEvent ev) {
		mLastDispatchTouchTimeMs = SystemClock.uptimeMillis();
		removeCallbacks(mNestedIdleSettleRunnable);
		int action = ev.getActionMasked();
		if (action == MotionEvent.ACTION_DOWN) {
			mIsFingerDown = true;
			mCurrentTouchCancelled = false;
			if (mParentHelper.getNestedScrollAxes() == ViewCompat.SCROLL_AXIS_NONE) {
				mTouchNestedScrollActive = false;
			}
			syncRawDragFromSpinner();
		} else if (action == MotionEvent.ACTION_CANCEL) {
			mCurrentTouchCancelled = true;
		}

		boolean handled = super.dispatchTouchEvent(ev);

		if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
			boolean cancelled = (action == MotionEvent.ACTION_CANCEL);
			mIsFingerDown = false;
			mCurrentTouchCancelled = false;
			if (mDirectDragActive) {
				finishDirectDrag(cancelled);
			} else if (mTouchNestedScrollActive) {
				forceStopTouchNestedScrollAndSettle(cancelled);
			} else {
				if (mDirectNestedScrollStarted) {
					mDirectNestedScrollStarted = false;
					stopNestedScroll(ViewCompat.TYPE_TOUCH);
				}
				if (mSpinnerY != 0f
					&& !mMotionDriver.isAnimating()
					&& mStateMachine.getHeaderState() != PullToRefreshState.Refreshing
					&& mStateMachine.getFooterState() != PullToRefreshState.Refreshing) {
					settleOnTouchRelease(cancelled);
				}
			}
		}
		return handled;
	}

	private void forceStopTouchNestedScrollAndSettle() {
		forceStopTouchNestedScrollAndSettle(false);
	}

	private void forceStopTouchNestedScrollAndSettle(boolean cancelled) {
		removeCallbacks(mNestedIdleSettleRunnable);
		mIsFingerDown = false;
		View target = mActiveNestedTargetRef != null ? mActiveNestedTargetRef.get() : null;
		if (target != null) {
			mParentHelper.onStopNestedScroll(target, ViewCompat.TYPE_TOUCH);
		}
		mTouchNestedScrollActive = false;
		stopNestedScroll(ViewCompat.TYPE_TOUCH);
		settleOnTouchRelease(cancelled);
	}

	private void scheduleNestedIdleSettleIfTouchBypassed() {
		removeCallbacks(mNestedIdleSettleRunnable);
		if (!mTouchNestedScrollActive || mSpinnerY == 0f) {
			return;
		}
		long now = SystemClock.uptimeMillis();
		if (now - mLastDispatchTouchTimeMs > BYPASSED_TOUCH_THRESHOLD_MS) {
			postDelayed(mNestedIdleSettleRunnable, NESTED_IDLE_SETTLE_DELAY_MS);
		}
	}

	@Override
	public boolean onInterceptTouchEvent(MotionEvent ev) {
		int action = ev.getActionMasked();
		if (action == MotionEvent.ACTION_DOWN) {
			mActivePointerId = ev.getPointerId(0);
			mDownX = ev.getX(0);
			mDownY = ev.getY(0);
			mLastDragY = mDownY;
			mDragRemainder = 0f;
			mNestedYOffset = 0;
			mDirectDragActive = false;
			mAxisLockedHorizontal = false;
			mTouchStartedInExclusiveVerticalChild = isTouchInsideExclusiveVerticalChild(mDownX, mDownY);

			View primaryScrollable = getPrimaryScrollTarget();
			boolean childCanScrollVertically = primaryScrollable != null
				&& (ScrollCoordination.canScrollVertically(primaryScrollable, -1)
					|| ScrollCoordination.canScrollVertically(primaryScrollable, 1));
			boolean childWillNestedScroll = childCanScrollVertically
				&& primaryScrollable != null
				&& ViewCompat.isNestedScrollingEnabled(primaryScrollable);

			if (!mTouchStartedInExclusiveVerticalChild
				&& !childWillNestedScroll
				&& (mHeaderView != null || mFooterView != null)) {
				mDirectNestedScrollStarted = startNestedScroll(ViewCompat.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_TOUCH);
			} else {
				mDirectNestedScrollStarted = false;
			}

			initOrResetVelocityTracker();
			mVelocityTracker.addMovement(ev);
			return false;
		}

		if (action == MotionEvent.ACTION_MOVE) {
			if (mDirectDragActive) {
				return true;
			}
			if (mTouchNestedScrollActive || mAxisLockedHorizontal || mTouchStartedInExclusiveVerticalChild) {
				return false;
			}
			int pointerIndex = ev.findPointerIndex(mActivePointerId);
			if (pointerIndex < 0) {
				return false;
			}
			float currentX = ev.getX(pointerIndex);
			float currentY = ev.getY(pointerIndex);
			float deltaX = currentX - mDownX;
			float deltaY = currentY - mDownY;
			float absDx = Math.abs(deltaX);
			float absDy = Math.abs(deltaY);

			if (absDx >= mTouchSlop && absDx > absDy) {
				mAxisLockedHorizontal = true;
				if (mDirectNestedScrollStarted) {
					mDirectNestedScrollStarted = false;
					stopNestedScroll(ViewCompat.TYPE_TOUCH);
				}
				return false;
			}

			if (absDy >= mTouchSlop && absDy > absDx) {
				boolean pullingDown = deltaY > 0f;
				View primaryScrollable = getPrimaryScrollTarget();
				boolean childCanScrollVertically = primaryScrollable != null
					&& (ScrollCoordination.canScrollVertically(primaryScrollable, -1)
						|| ScrollCoordination.canScrollVertically(primaryScrollable, 1));
				boolean childWillNestedScroll = childCanScrollVertically
					&& ViewCompat.isNestedScrollingEnabled(primaryScrollable);
				boolean childCanScrollInDirection = primaryScrollable != null
					&& ScrollCoordination.canScrollVertically(primaryScrollable, pullingDown ? -1 : 1);
				if ((childWillNestedScroll || childCanScrollInDirection) && mSpinnerY == 0f) {
					if (mDirectNestedScrollStarted) {
						mDirectNestedScrollStarted = false;
						stopNestedScroll(ViewCompat.TYPE_TOUCH);
					}
					return false;
				}

				boolean hasOuterParent = hasNestedScrollingParent(ViewCompat.TYPE_TOUCH);
				boolean canHandle = mSpinnerY != 0f
					|| hasOuterParent
					|| (pullingDown && canPullHeader())
					|| (!pullingDown && canPullFooter());
				if (canHandle) {
					beginDirectDrag(ev, currentY);
					return true;
				}
			}
			return false;
		}

		if (action == MotionEvent.ACTION_POINTER_UP) {
			onSecondaryPointerUp(ev);
			return false;
		}

		if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
			mDirectDragActive = false;
			mActivePointerId = MotionEvent.INVALID_POINTER_ID;
			recycleVelocityTracker();
			return false;
		}

		return false;
	}

	@Override
	public boolean onTouchEvent(MotionEvent ev) {
		if (mTouchNestedScrollActive || mAxisLockedHorizontal || mTouchStartedInExclusiveVerticalChild) {
			return false;
		}
		MotionEvent velocityEvent = MotionEvent.obtain(ev);
		velocityEvent.offsetLocation(0f, mNestedYOffset);
		int action = ev.getActionMasked();

		try {
			switch (action) {
				case MotionEvent.ACTION_DOWN: {
					mActivePointerId = ev.getPointerId(0);
					mDownX = ev.getX(0);
					mDownY = ev.getY(0);
					mLastDragY = mDownY;
					mDragRemainder = 0f;
					mNestedYOffset = 0;
					initOrResetVelocityTracker();
					mVelocityTracker.addMovement(velocityEvent);
					return mHeaderView != null
						|| mFooterView != null
						|| mSpinnerY != 0f
						|| mDirectNestedScrollStarted;
				}
				case MotionEvent.ACTION_POINTER_DOWN: {
					int pointerIndex = ev.getActionIndex();
					mActivePointerId = ev.getPointerId(pointerIndex);
					mLastDragY = ev.getY(pointerIndex);
					mDragRemainder = 0f;
					break;
				}
				case MotionEvent.ACTION_MOVE: {
					int pointerIndex = ev.findPointerIndex(mActivePointerId);
					if (pointerIndex < 0) {
						return false;
					}
					float currentX = ev.getX(pointerIndex);
					float currentY = ev.getY(pointerIndex);
					if (!mDirectDragActive) {
						float absDx = Math.abs(currentX - mDownX);
						float absDy = Math.abs(currentY - mDownY);
						if (absDx >= mTouchSlop && absDx > absDy) {
							mAxisLockedHorizontal = true;
							return false;
						}
						if (absDy >= mTouchSlop && absDy > absDx) {
							beginDirectDrag(ev, currentY);
						} else {
							ensureVelocityTracker();
							mVelocityTracker.addMovement(velocityEvent);
							return true;
						}
					}

					float rawDeltaY = (mLastDragY - currentY) + mDragRemainder;
					int stepDy = Math.round(rawDeltaY);
					mDragRemainder = rawDeltaY - stepDy;
					mLastDragY = currentY;

					if (stepDy != 0) {
						int preSelfConsumed = consumePreScroll(stepDy, ViewCompat.TYPE_TOUCH);
						int remaining = stepDy - preSelfConsumed;
						int totalConsumed = preSelfConsumed;

						if (remaining != 0) {
							mParentConsumed[0] = 0;
							mParentConsumed[1] = 0;
							mScrollOffset[0] = 0;
							mScrollOffset[1] = 0;
							if (dispatchNestedPreScroll(0, remaining, mParentConsumed, mScrollOffset, ViewCompat.TYPE_TOUCH)) {
								remaining -= mParentConsumed[1];
								totalConsumed += mParentConsumed[1];
								mLastDragY -= mScrollOffset[1];
								mNestedYOffset += mScrollOffset[1];
								velocityEvent.offsetLocation(0f, mScrollOffset[1]);
							}
						}

						if (remaining != 0 && mSpinnerY == 0f) {
							View primaryScrollable = getPrimaryScrollTarget();
							if (primaryScrollable != null
								&& !ViewCompat.isNestedScrollingEnabled(primaryScrollable)
								&& ScrollCoordination.canScrollVertically(primaryScrollable, remaining > 0 ? 1 : -1)) {
								int directConsumed = scrollViewDirectlyBy(primaryScrollable, remaining);
								remaining -= directConsumed;
								totalConsumed += directConsumed;
							}
						}

						if (remaining != 0) {
							mParentConsumed[0] = 0;
							mParentConsumed[1] = 0;
							mScrollOffset[0] = 0;
							mScrollOffset[1] = 0;
							dispatchNestedScroll(0, totalConsumed, 0, remaining, mScrollOffset, ViewCompat.TYPE_TOUCH, mParentConsumed);
							remaining -= mParentConsumed[1];
							mLastDragY -= mScrollOffset[1];
							mNestedYOffset += mScrollOffset[1];
							velocityEvent.offsetLocation(0f, mScrollOffset[1]);
						}

						if (remaining != 0) {
							consumePostScroll(remaining, ViewCompat.TYPE_TOUCH);
						}
					}

					ensureVelocityTracker();
					mVelocityTracker.addMovement(velocityEvent);
					return true;
				}
				case MotionEvent.ACTION_POINTER_UP: {
					onSecondaryPointerUp(ev);
					break;
				}
				case MotionEvent.ACTION_UP: {
					if (mDirectDragActive) {
						ensureVelocityTracker();
						mVelocityTracker.addMovement(velocityEvent);
						mVelocityTracker.computeCurrentVelocity(1000, mMaxFlingVelocity);
						float scrollVelocityY = -mVelocityTracker.getYVelocity(mActivePointerId);
						if (mSpinnerY == 0f && Math.abs(scrollVelocityY) >= mMinFlingVelocity) {
							if (!dispatchNestedPreFling(0f, scrollVelocityY)) {
								dispatchNestedFling(0f, scrollVelocityY, false);
							}
						}
					finishDirectDrag(false);
					}
					mActivePointerId = MotionEvent.INVALID_POINTER_ID;
					recycleVelocityTracker();
					return true;
				}
				case MotionEvent.ACTION_CANCEL: {
					if (mDirectDragActive) {
					finishDirectDrag(true);
					}
					mActivePointerId = MotionEvent.INVALID_POINTER_ID;
					recycleVelocityTracker();
					return true;
				}
				default:
					break;
			}
			return mDirectDragActive;
		} finally {
			velocityEvent.recycle();
		}
	}

	private void beginDirectDrag(@NonNull MotionEvent ev, float currentY) {
		mDirectDragActive = true;
		mLastDragY = currentY;
		mDragRemainder = 0f;
		cancelSettleAnimation();
		syncRawDragFromSpinner();
		if (!mDirectNestedScrollStarted) {
			mDirectNestedScrollStarted = startNestedScroll(ViewCompat.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_TOUCH);
		}
		NativeGestureUtil.notifyNativeGestureStarted(this, ev);
		if (mShouldRequestDisallowInterceptTouchEvent) {
			ViewParent parent = getParent();
			if (parent != null) {
				parent.requestDisallowInterceptTouchEvent(true);
			}
		}
	}

	private void finishDirectDrag(boolean cancelled) {
		mDirectDragActive = false;
		if (mDirectNestedScrollStarted) {
			mDirectNestedScrollStarted = false;
			stopNestedScroll(ViewCompat.TYPE_TOUCH);
		}
		settleOnTouchRelease(cancelled);
	}

	private void onSecondaryPointerUp(@NonNull MotionEvent ev) {
		int pointerIndex = ev.getActionIndex();
		int pointerId = ev.getPointerId(pointerIndex);
		if (pointerId == mActivePointerId) {
			int replacementIndex = pointerIndex == 0 ? 1 : 0;
			mActivePointerId = ev.getPointerId(replacementIndex);
			mLastDragY = ev.getY(replacementIndex);
			mDragRemainder = 0f;
			if (mVelocityTracker != null) {
				mVelocityTracker.clear();
			}
		}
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

	private int scrollViewDirectlyBy(@NonNull View view, int dy) {
		int beforeOffset = getVerticalScrollOffset(view);
		view.scrollBy(0, dy);
		return getVerticalScrollOffset(view) - beforeOffset;
	}

	private int getVerticalScrollOffset(@NonNull View view) {
		if (view instanceof ScrollingView) {
			return ((ScrollingView) view).computeVerticalScrollOffset();
		}
		return view.getScrollY();
	}

	// endregion

	// region Scrollable target resolution & gesture claim policy

	@Nullable
	private View getPrimaryScrollTarget() {
		int childCount = getChildCount();
		for (int index = childCount - 1; index >= 0; index--) {
			View child = getChildAt(index);
			if (child == mHeaderView || child == mFooterView) {
				continue;
			}
			if (child instanceof ScrollableComposite) {
				return child;
			}
		}
		View cached = mActiveNestedTargetRef != null ? mActiveNestedTargetRef.get() : null;
		if (cached != null && cached.isAttachedToWindow() && cached.isShown() && ScrollableLookup.isDescendant(this, cached)) {
			return cached;
		}
		for (int index = childCount - 1; index >= 0; index--) {
			View child = getChildAt(index);
			if (child == mHeaderView || child == mFooterView) {
				continue;
			}
			View found = ScrollableLookup.findVisibleVerticalScrollable(this, child, false, this);
			if (found != null) {
				return found;
			}
		}
		return null;
	}

	private boolean isTouchInsideExclusiveVerticalChild(float touchX, float touchY) {
		int childCount = getChildCount();
		for (int index = childCount - 1; index >= 0; index--) {
			View child = getChildAt(index);
			if (child == mHeaderView || child == mFooterView) {
				continue;
			}
			if (containsExclusiveVerticalChildAt(child, touchX, touchY)) {
				return true;
			}
		}
		return false;
	}

	private boolean containsExclusiveVerticalChildAt(@NonNull View view, float xInSelf, float yInSelf) {
		if (view.getVisibility() != VISIBLE) {
			return false;
		}
		mCandidateRect.set(0, 0, view.getWidth(), view.getHeight());
		try {
			offsetDescendantRectToMyCoords(view, mCandidateRect);
		} catch (IllegalArgumentException ignored) {
			return false;
		}
		if (!mCandidateRect.contains(Math.round(xInSelf), Math.round(yInSelf))) {
			return false;
		}
		if (ScrollCoordination.getGestureClaimPolicy(view) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
			return true;
		}
		if (view instanceof ViewGroup) {
			ViewGroup group = (ViewGroup) view;
			for (int index = group.getChildCount() - 1; index >= 0; index--) {
				if (containsExclusiveVerticalChildAt(group.getChildAt(index), xInSelf, yInSelf)) {
					return true;
				}
			}
		}
		return false;
	}

	// endregion
}
