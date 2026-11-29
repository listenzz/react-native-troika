package com.reactnative.bottomsheet;


import static com.reactnative.bottomsheet.BottomSheetStatus.COLLAPSED;
import static com.reactnative.bottomsheet.BottomSheetStatus.DRAGGING;
import static com.reactnative.bottomsheet.BottomSheetStatus.EXPANDED;
import static com.reactnative.bottomsheet.BottomSheetStatus.HIDDEN;
import static com.reactnative.bottomsheet.BottomSheetStatus.SETTLING;
import static java.lang.Math.max;

import android.annotation.SuppressLint;
import android.graphics.Rect;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.ViewTreeObserver;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.VisibleForTesting;
import androidx.core.math.MathUtils;
import androidx.core.util.Pools;
import androidx.core.view.NestedScrollingParent3;
import androidx.core.view.NestedScrollingParentHelper;
import androidx.core.view.ScrollingView;
import androidx.core.view.ViewCompat;
import androidx.customview.widget.ViewDragHelper;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactPointerEventsView;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;
import com.facebook.react.uimanager.events.NativeGestureUtil;
import com.facebook.react.views.view.ReactViewGroup;
import com.sdcx.coordination.DragPriorityContainer;
import com.sdcx.coordination.FocusVisibilityHelper;
import com.sdcx.coordination.GestureClaimParticipant;
import com.sdcx.coordination.HitTestHelper;
import com.sdcx.coordination.KeyboardInsetHost;
import com.sdcx.coordination.KeyboardInsetPayload;
import com.sdcx.coordination.OverscrollOwner;
import com.sdcx.coordination.ScrollCoordination;
import com.sdcx.coordination.ScrollableComposite;
import com.sdcx.coordination.ScrollableLookup;

import java.lang.ref.WeakReference;

@SuppressLint("ViewConstructor")
public class BottomSheet extends ReactViewGroup
    implements NestedScrollingParent3, ReactPointerEventsView,
        ScrollableComposite, DragPriorityContainer, KeyboardInsetHost {

    private static final String TAG = "ReactBottomSheet";

    private final ReactContext reactContext;

    public BottomSheet(ThemedReactContext reactContext) {
        super(reactContext);
        this.reactContext = reactContext;
        this.nestedScrollingParentHelper = new NestedScrollingParentHelper(this);
    }

    private BottomSheetStatus status = COLLAPSED;

    private BottomSheetStatus requestedStatus = COLLAPSED;
    private BottomSheetStatus nextRequestedStatus = COLLAPSED;
    private int requestId;
    private int nextRequestId;
    private boolean pendingProps;
    private boolean pendingCommand;
    private String eventSource = "layout";
    private final BottomSheetMotionController motionController = new BottomSheetMotionController();
    private final BottomSheetKeyboardInsetManager keyboardInsetManager = new BottomSheetKeyboardInsetManager();

    private boolean draggable;

    private int peekHeight;

    private int expandedOffset;

    private int collapsedOffset;

    private View contentView;

    @Nullable
    private WeakReference<View> nestedScrollingChildRef;
    @Nullable
    private WeakReference<View> activeNestedTargetRef;
    private final Rect viewportRect = new Rect();
    private final Rect candidateRect = new Rect();
    private final int[] viewportLocation = new int[2];
    private final int[] candidateLocation = new int[2];
    private final float[] contentLocalPoint = new float[2];

    private boolean touchingScrollingChild;
    private boolean touchInsideTopOverscrollOwner;
    private boolean nestedTargetTopOverscrollOwner;
    private boolean didDragInNestedScroll;
    private boolean liftOnKeyboard = false;
    private int keyboardInsetPx = 0;
    private int keyboardExtraHeightPx = 0;
    private boolean keyboardTransitioning = false;
    @Nullable
    private WeakReference<View> keyboardFocusViewRef;

    @Nullable
    private ViewDragHelper viewDragHelper;

    private final NestedScrollingParentHelper nestedScrollingParentHelper;

    private boolean ignoreEvents;
    private boolean gestureInterrupted;

    private float gestureStartX;
    private float gestureStartY;
    private boolean dragAxisResolved;
    private boolean horizontalDrag;

    private int lastNestedScrollDy;

    private VelocityTracker velocityTracker;

    private int activePointerId;

    private int initialY;

    private int contentHeight = -1;

    private int parentHeight = -1;

    /** 子 View 的布局 top，用于计算 getContentOriginOffset 的差值 (实际 top - layoutContentTop) */
    private int layoutContentTop = -1;

    /** 最近一次的实际 top，用于 layout 中断 dragging 时恢复位置 */
    private int lastTop = Integer.MIN_VALUE;

    @Override
    protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        if (viewDragHelper == null) {
            viewDragHelper = ViewDragHelper.create(this, dragCallback);
        }

        layoutChild();
    }

    private void layoutChild() {
        int count = getChildCount();
        if (count == 1) {
            View child = getChildAt(0);
            if (contentView == null) {
                contentView = child;
            }

            if (getWidth() <= 0 || getHeight() <= 0 || child.getWidth() <= 0 || child.getHeight() <= 0) return;

            int currentContentHeight = contentView.getHeight();
            int currentParentHeight = getHeight();
            boolean isFirstLayout = layoutContentTop < 0;
            boolean isContentHeightChanged = contentHeight != -1 && contentHeight != currentContentHeight;
            boolean isParentHeightChanged = parentHeight != -1 && parentHeight != currentParentHeight;
            contentHeight = currentContentHeight;
            parentHeight = currentParentHeight;
            int previousExpandedOffset = expandedOffset;
            int previousCollapsedOffset = collapsedOffset;
            calculateOffset();
            boolean offsetsChanged = previousExpandedOffset != expandedOffset || previousCollapsedOffset != collapsedOffset;

            int top = contentView.getTop();
            int baseExpandedOffset = Math.max(0, currentParentHeight - currentContentHeight);
            if (isFirstLayout || isContentHeightChanged || isParentHeightChanged) {
                if (status == COLLAPSED || status == EXPANDED || status == HIDDEN) {
                    int targetTop = status == COLLAPSED
                        ? collapsedOffset
                        : (status == EXPANDED ? expandedOffset : getHeight());
                    if (Math.abs(top - targetTop) > 1) {
                        layoutContentTop = top;
                    } else {
                        layoutContentTop = baseExpandedOffset;
                    }
                } else {
                    layoutContentTop = top;
                }
            }
            if (isFirstLayout) {
                child.offsetTopAndBottom(collapsedOffset - top);
                if (pendingCommand) {
                    motionController.scheduleInitialSettle(child, () -> {
                        if (contentView == child && pendingCommand) {
                            settleToStatus(child, requestedStatus);
                        }
                    });
                }
            } else if (status == COLLAPSED) {
                child.offsetTopAndBottom(collapsedOffset - top);
            } else if (status == EXPANDED) {
                child.offsetTopAndBottom(expandedOffset - top);
                if (liftOnKeyboard && keyboardInsetPx > 0) {
                    updateKeyboardOverlapForExpandedState(keyboardTransitioning);
                }
            } else if (status == HIDDEN) {
                child.offsetTopAndBottom(getHeight() - top);
            } else if (status == SETTLING) {
                // Fabric can lay out the same geometry again during an animation.
                // Restore the visible position without aborting to the old endpoint.
                if (lastTop != Integer.MIN_VALUE) {
                    int currentTop = MathUtils.clamp(lastTop, expandedOffset, collapsedOffset);
                    child.offsetTopAndBottom(currentTop - top);
                }
                BottomSheetStatus activeTarget = motionController.getActiveSettleTarget();
                if ((isContentHeightChanged || isParentHeightChanged || offsetsChanged) && activeTarget != null) {
                    settleToStatus(child, activeTarget);
                }
            } else if (status == DRAGGING) {
                // Layout 中断了拖拽，恢复到最近一次的拖拽位置
                if (lastTop != Integer.MIN_VALUE) {
                    int clampedTop = Math.max(expandedOffset, Math.min(lastTop, collapsedOffset));
                    child.offsetTopAndBottom(clampedTop - top);
                }
            }
            boolean settled = status != SETTLING && status != DRAGGING;
            dispatchOnSlide(child.getTop(), settled, settled);
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        getViewTreeObserver().removeOnPreDrawListener(preDrawListener);
        keyboardFocusViewRef = null;
        keyboardExtraHeightPx = 0;
        keyboardInsetManager.reset(true);
        cancelMotion();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        // Android merges a detached view's listeners into the window observer on attach.
        getViewTreeObserver().addOnPreDrawListener(preDrawListener);
        if ((pendingCommand || status == SETTLING || status == DRAGGING) && contentView != null && layoutContentTop >= 0) {
            settleToStatus(contentView, pendingCommand || status == DRAGGING ? requestedStatus : motionController.getSettleTarget());
        }
    }

    @Override
    public void onViewRemoved(View child) {
        if (child == contentView) {
            keyboardFocusViewRef = null;
            keyboardExtraHeightPx = 0;
            keyboardInsetManager.reset(true);
            cancelMotion();
            contentView = null;
            layoutContentTop = -1;
            contentHeight = -1;
            parentHeight = -1;
            lastTop = Integer.MIN_VALUE;
        }
        super.onViewRemoved(child);
    }

    private void cancelMotion() {
        motionController.cancelMotion(contentView, viewDragHelper);
    }

    private void cancelSettle() {
        motionController.cancelSettle();
    }

    private final ViewTreeObserver.OnPreDrawListener preDrawListener = () -> {
        // Fabric can lay out asynchronously mounted content without relaying out this host.
        // Observe the first nonzero height as well as changes after the initial layout.
        if (getChildCount() == 1 && getChildAt(0).getHeight() != contentHeight) {
            layoutChild();
        }
        return true;
    };

    private void calculateOffset() {
        int activeLift = liftOnKeyboard && keyboardInsetPx > 0 ? keyboardInsetPx : 0;
        int effectiveBottom = Math.max(0, getHeight() - activeLift);
        expandedOffset = Math.max(0, effectiveBottom - contentView.getHeight());
        if (peekHeight > 0) {
            collapsedOffset = Math.max(effectiveBottom - peekHeight, expandedOffset);
        } else {
            collapsedOffset = Math.max(getHeight(), expandedOffset);
        }
    }

    public void setKeyboardBehavior(@Nullable String behavior) {
        boolean nextLift = "lift".equals(behavior);
        if (liftOnKeyboard == nextLift) {
            return;
        }
        liftOnKeyboard = nextLift;
        if (!liftOnKeyboard && keyboardInsetPx > 0) {
            keyboardInsetPx = 0;
            keyboardExtraHeightPx = 0;
            keyboardTransitioning = false;
            keyboardFocusViewRef = null;
            keyboardInsetManager.reset(true);
            if (contentView != null && layoutContentTop >= 0) {
                layoutChild();
            }
        }
        if (isAttachedToWindow()) {
            ViewCompat.requestApplyInsets(this);
        }
    }

    @Override
    public boolean acceptsKeyboardInset() {
        return liftOnKeyboard;
    }

    @Override
    public double getSettledVerticalOffsetDelta() {
        if (contentView == null || getHeight() <= 0) {
            return 0.0;
        }
        if (status != SETTLING && !pendingCommand) {
            return 0.0;
        }
        BottomSheetStatus target = status == SETTLING ? motionController.getSettleTarget() : requestedStatus;
        int targetTop = target == EXPANDED ? expandedOffset : (target == COLLAPSED ? collapsedOffset : getHeight());
        return targetTop - contentView.getTop();
    }

    @Override
    public void applyKeyboardInset(@NonNull KeyboardInsetPayload payload) {
        if (!liftOnKeyboard) {
            return;
        }
        int nextInset = Math.max(0, Math.round(payload.insetPx));
        int extraHeightPx = Math.max(0, Math.round(payload.extraHeightPx));
        View focusView = payload.focusView;
        boolean transitioning = payload.transitioning;

        keyboardInsetPx = nextInset;
        keyboardExtraHeightPx = extraHeightPx;
        keyboardTransitioning = transitioning;
        if (focusView != null) {
            keyboardFocusViewRef = new WeakReference<>(focusView);
        } else if (nextInset <= 0 && !transitioning) {
            keyboardFocusViewRef = null;
            keyboardExtraHeightPx = 0;
        }
        if (contentView == null || getHeight() <= 0 || contentView.getHeight() <= 0) {
            return;
        }
        calculateOffset();

        if (status == EXPANDED) {
            int targetTop = expandedOffset;
            int delta = targetTop - contentView.getTop();
            if (delta != 0) {
                ViewCompat.offsetTopAndBottom(contentView, delta);
            }
            dispatchOnSlide(contentView.getTop(), !transitioning, !transitioning);
            updateKeyboardOverlapForExpandedState(transitioning);
        } else if (status == COLLAPSED && peekHeight > 0) {
            if (nextInset <= 0) {
                keyboardInsetManager.reset(!transitioning);
            }
            int targetTop = collapsedOffset;
            int delta = targetTop - contentView.getTop();
            if (delta != 0) {
                ViewCompat.offsetTopAndBottom(contentView, delta);
            }
            dispatchOnSlide(contentView.getTop(), !transitioning, !transitioning);
        } else if (status == SETTLING && motionController.isSettling()) {
            if (nextInset <= 0) {
                keyboardInsetManager.reset(!transitioning);
            }
            BottomSheetStatus settleTarget = motionController.getSettleTarget();
            if (settleTarget == EXPANDED || (settleTarget == COLLAPSED && peekHeight > 0)) {
                settleToStatus(contentView, settleTarget);
            }
        } else if (nextInset <= 0) {
            keyboardInsetManager.reset(!transitioning);
        }
    }

    private void updateKeyboardOverlapForExpandedState(boolean transitioning) {
        if (!liftOnKeyboard || status != EXPANDED || contentView == null || getHeight() <= 0 || contentView.getHeight() <= 0) {
            return;
        }
        int effectiveBottom = Math.max(0, getHeight() - keyboardInsetPx);
        int overlap = Math.max(0, (contentView.getTop() + contentView.getHeight()) - effectiveBottom);
        if (keyboardInsetPx > 0 && overlap > 0) {
            View focusView = keyboardFocusViewRef != null ? keyboardFocusViewRef.get() : null;
            if (focusView != null && (!focusView.isAttachedToWindow() || !isDescendant(focusView))) {
                focusView = null;
            }
            View scrollTarget = ScrollableLookup.findVerticalScrollableAncestor(focusView, this);
            if (scrollTarget == null) {
                View existing = keyboardInsetManager.getTrackedTarget();
                if (existing != null && isDescendant(existing)) {
                    scrollTarget = existing;
                }
            }
            int desiredPadding = overlap + keyboardExtraHeightPx;
            boolean paddingChanged = keyboardInsetManager.applyDesiredBottomPadding(scrollTarget, desiredPadding, false);
            if (focusView != null) {
                ensureViewVisible(focusView, desiredPadding);
                if (paddingChanged && scrollTarget != null && !(scrollTarget instanceof ScrollView)) {
                    final View capturedFocus = focusView;
                    final int capturedExtra = desiredPadding;
                    scrollTarget.post(() -> {
                        if (liftOnKeyboard && keyboardInsetPx > 0 && status == EXPANDED && capturedFocus.isAttachedToWindow()) {
                            ensureViewVisible(capturedFocus, capturedExtra);
                        }
                    });
                }
            }
        } else {
            keyboardInsetManager.reset(!transitioning);
        }
    }

    public void setPeekHeight(int peekHeight) {
        this.peekHeight = max(peekHeight, 0);
        if (contentView != null && layoutContentTop >= 0) {
            layoutChild();
        }
    }

    public void setDraggable(boolean draggable) {
        this.draggable = draggable;
        if (!draggable && status == DRAGGING) {
            interruptGesture();
            settleToStatus(contentView, requestedStatus);
        }
    }

    private void interruptGesture() {
        gestureInterrupted = true;
        if (viewDragHelper != null) viewDragHelper.cancel();
        reset();
        touchingScrollingChild = false;
        touchInsideTopOverscrollOwner = false;
        nestedTargetTopOverscrollOwner = false;
        didDragInNestedScroll = false;
        nestedScrollingChildRef = null;
        activeNestedTargetRef = null;
    }

    public void setStatus(BottomSheetStatus status) {
        requestState(status, requestId);
    }

    public void setRequestedStatus(BottomSheetStatus target) {
        nextRequestedStatus = target;
        pendingProps = true;
    }

    public void setRequestId(int id) {
        nextRequestId = id;
        pendingProps = true;
    }

    public void applyPendingProps() {
        if (!pendingProps) return;
        pendingProps = false;
        requestState(nextRequestedStatus, nextRequestId);
    }

    void requestState(BottomSheetStatus target, int id) {
        if (target != COLLAPSED && target != EXPANDED && target != HIDDEN) return;
        boolean sameTarget = requestedStatus == target;
        if (sameTarget && requestId == id && (pendingCommand || status == target)) return;
        if (status == DRAGGING) interruptGesture();
        requestedStatus = target;
        requestId = id;
        eventSource = "command";
        pendingCommand = true;
        // A request can arrive after the child is laid out but before the next draw.
        if (contentView != null && layoutContentTop < 0) layoutChild();
        if (contentView == null || layoutContentTop < 0 || motionController.hasPendingInitialSettle()) return;
        if (sameTarget && status == SETTLING) return;
        settleToStatus(contentView, target);
    }

    @Nullable
    @VisibleForTesting
    View findScrollingChild(View view) {
        if (view == null || view.getVisibility() != VISIBLE) {
            return null;
        }
        if (ScrollCoordination.getGestureClaimPolicy(view) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
            return null;
        }
        if (ScrollCoordination.isScrollCoordinator(view)) {
            if (isViewVisibleInViewport(view)) {
                return view;
            }
            return null;
        }
        if (ViewCompat.isNestedScrollingEnabled(view)) {
            if (!view.canScrollHorizontally(1) && !view.canScrollHorizontally(-1) &&
                (view.canScrollVertically(-1) || view.canScrollVertically(1)) &&
                isViewVisibleInViewport(view)) {
                return view;
            }
        }

        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int index = 0, count = group.getChildCount(); index < count; index++) {
                View child = group.getChildAt(index);
                if (child.getVisibility() == VISIBLE) {
                    View scrollingChild = findScrollingChild(child);
                    if (scrollingChild != null) {
                        return scrollingChild;
                    }
                }
            }
        }

        return null;
    }

    @Nullable
    private View findScrollingChildFromHitTarget(@Nullable View hitTarget) {
        View cursor = hitTarget;
        while (cursor != null && cursor != this) {
            if (ScrollCoordination.getGestureClaimPolicy(cursor) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
                return null;
            }
            if (ScrollCoordination.isScrollCoordinator(cursor)) {
                return cursor;
            }
            if (ViewCompat.isNestedScrollingEnabled(cursor)) {
                boolean scrollableVertically = cursor.canScrollVertically(-1) || cursor.canScrollVertically(1);
                boolean scrollableHorizontally = cursor.canScrollHorizontally(-1) || cursor.canScrollHorizontally(1);
                if (scrollableVertically && !scrollableHorizontally) {
                    return cursor;
                }
            }
            ViewParent parent = cursor.getParent();
            cursor = parent instanceof View ? (View) parent : null;
        }
        return null;
    }

    private boolean isDescendant(@Nullable View candidate) {
        return ScrollableLookup.isDescendant(this, candidate);
    }

    private boolean canAnyDescendantScrollUp(@NonNull View target) {
        View cursor = target;
        while (cursor != null && cursor != this) {
            if (ScrollCoordination.canScrollVertically(cursor, -1)) {
                return true;
            }
            ViewParent parent = cursor.getParent();
            cursor = parent instanceof View ? (View) parent : null;
        }
        return false;
    }

    @Override
    public boolean canContainerDragInDirection(int direction) {
        if (!draggable || contentView == null || status == HIDDEN || status == SETTLING) {
            return false;
        }
        int currentTop = contentView.getTop();
        if (direction > 0) {
            return currentTop > expandedOffset;
        }
        if (direction < 0) {
            return currentTop > expandedOffset && currentTop < collapsedOffset;
        }
        return false;
    }

    private boolean isViewVisibleInViewport(@NonNull View candidate) {
        if (!candidate.isAttachedToWindow() || !candidate.isShown()) {
            return false;
        }
        if (contentView != null && contentView.getWidth() > 0 && contentView.getHeight() > 0) {
            if (candidate.getWidth() <= 0 || candidate.getHeight() <= 0) {
                return false;
            }
            contentView.getLocationInWindow(viewportLocation);
            candidate.getLocationInWindow(candidateLocation);
            viewportRect.set(
                viewportLocation[0],
                viewportLocation[1],
                viewportLocation[0] + contentView.getWidth(),
                viewportLocation[1] + contentView.getHeight()
            );
            candidateRect.set(
                candidateLocation[0],
                candidateLocation[1],
                candidateLocation[0] + candidate.getWidth(),
                candidateLocation[1] + candidate.getHeight()
            );
            return Rect.intersects(viewportRect, candidateRect);
        }
        return true;
    }

    @Override
    @Nullable
    public View getActiveScrollableView() {
        View active = activeNestedTargetRef != null ? activeNestedTargetRef.get() : null;
        if (active != null && isDescendant(active) && isViewVisibleInViewport(active)) {
            return active;
        }
        View child = findScrollingChild(contentView);
        if (child != null) {
            View resolved = ScrollCoordination.resolveActiveScrollable(child);
            return resolved != null ? resolved : child;
        }
        return null;
    }

    @Override
    public boolean canCompositeScrollVertically(int direction) {
        if (canContainerDragInDirection(direction)) {
            return true;
        }
        View active = getActiveScrollableView();
        return active != null && ScrollCoordination.canScrollVertically(active, direction);
    }

    @Override
    public void scrollCompositeToTop(boolean animated) {
        View child = findScrollingChild(contentView);
        if (child != null) {
            ScrollCoordination.scrollToTop(child, animated);
        }
    }

    @Override
    public int ensureViewVisible(@NonNull View targetView, int extraBottomPx) {
        if (contentView == null || !isDescendant(targetView)) {
            return 0;
        }
        return FocusVisibilityHelper.ensureViewVisibleInContainer(this, targetView, extraBottomPx);
    }

	@NonNull
    public PointerEvents getPointerEvents() {
        return PointerEvents.BOX_NONE;
    }

    // Decide once per touch stream, before either interception or direct touch
    // handling can capture the sheet. A child pager keeps horizontal drags.
    private boolean isHorizontalGesture(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            gestureStartX = event.getX();
            gestureStartY = event.getY();
            dragAxisResolved = false;
            horizontalDrag = false;
        } else if (action == MotionEvent.ACTION_MOVE && !dragAxisResolved && viewDragHelper != null) {
            float dx = Math.abs(event.getX() - gestureStartX);
            float dy = Math.abs(event.getY() - gestureStartY);
            if (Math.max(dx, dy) > viewDragHelper.getTouchSlop()) {
                dragAxisResolved = true;
                horizontalDrag = dx > dy;
            }
        }
        if (horizontalDrag && (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL)) {
            reset();
            touchingScrollingChild = false;
        }
        return horizontalDrag;
    }

    @Override
    public boolean onInterceptTouchEvent(@NonNull MotionEvent event) {
        if (shouldInterceptTouchEvent(event)) {
            NativeGestureUtil.notifyNativeGestureStarted(this, event);
            return true;
        }
        return false;
    }

    private boolean shouldInterceptTouchEvent(MotionEvent event) {
        if (event.getActionMasked() == MotionEvent.ACTION_DOWN && draggable) gestureInterrupted = false;
        if (gestureInterrupted) return false;
        if (!draggable || status == SETTLING) {
            return false;
        }

        if (isHorizontalGesture(event)) {
            return false;
        }
        int action = event.getActionMasked();
        // Record the velocity
        if (action == MotionEvent.ACTION_DOWN) {
            reset();
        }
        if (velocityTracker == null) {
            velocityTracker = VelocityTracker.obtain();
        }
        velocityTracker.addMovement(event);
        switch (action) {
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                touchingScrollingChild = false;
                touchInsideTopOverscrollOwner = false;
                activePointerId = MotionEvent.INVALID_POINTER_ID;
                // Reset the ignore flag
                if (ignoreEvents) {
                    ignoreEvents = false;
                    return false;
                }
                break;
            case MotionEvent.ACTION_DOWN:
                int initialX = (int) event.getX();
                initialY = (int) event.getY();
                touchInsideTopOverscrollOwner = false;
                touchingScrollingChild = false;
                if (contentView == null || !isPointInChildBounds(contentView, initialX, initialY)) {
                    nestedScrollingChildRef = null;
                    ignoreEvents = true;
                    break;
                }
                if (!HitTestHelper.mapPointToChild(this, contentView, initialX, initialY, contentLocalPoint)) {
                    nestedScrollingChildRef = null;
                    ignoreEvents = true;
                    break;
                }
                float contentLocalX = contentLocalPoint[0];
                float contentLocalY = contentLocalPoint[1];
                View hitTarget = HitTestHelper.findHitTargetAt(contentView, contentLocalX, contentLocalY);
                if (hitTarget == null || ScrollCoordination.isDescendantOfExclusiveVertical(hitTarget, this)) {
                    nestedScrollingChildRef = null;
                    ignoreEvents = true;
                    break;
                }
                int overscrollOwnership = ScrollCoordination.findDescendantOverscrollOwnershipAt(
                    contentView,
                    contentLocalX,
                    contentLocalY
                );
                touchInsideTopOverscrollOwner = (overscrollOwnership & OverscrollOwner.OVERSCROLL_TOP) != 0;
                View hitScrollingChild = findScrollingChildFromHitTarget(hitTarget);
                nestedScrollingChildRef = new WeakReference<>(hitScrollingChild);
                if (status != SETTLING) {
                    if (hitScrollingChild != null && isPointInChildBounds(hitScrollingChild, initialX, initialY)) {
                        activePointerId = event.getPointerId(event.getActionIndex());
                        touchingScrollingChild = true;
                    }
                }

                ignoreEvents = activePointerId == MotionEvent.INVALID_POINTER_ID
                    && !isPointInChildBounds(contentView, initialX, initialY);
                break;
            default: // fall out
        }

        if (!ignoreEvents && viewDragHelper != null && viewDragHelper.shouldInterceptTouchEvent(event)) {
            return true;
        }

        // We have to handle cases that the ViewDragHelper does not capture the bottom sheet because
        // it is not the top most view of its parent. This is not necessary when the touch event is
        // happening over the scrolling content as nested scrolling logic handles that case.
        View scroll = nestedScrollingChildRef != null ? nestedScrollingChildRef.get() : null;
        return action == MotionEvent.ACTION_MOVE
            && scroll != null
            && !ignoreEvents
            && status != DRAGGING
            && !isPointInChildBounds(scroll, (int) event.getX(), (int) event.getY())
            && viewDragHelper != null
            && Math.abs(initialY - event.getY()) > viewDragHelper.getTouchSlop();
    }

    @SuppressLint("ClickableViewAccessibility")
	@Override
    public boolean onTouchEvent(@NonNull MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN && draggable) gestureInterrupted = false;
        if (gestureInterrupted) return false;
        if (!draggable || status == SETTLING) {
            if (action == MotionEvent.ACTION_DOWN) {
                reset();
            }
            return false;
        }

        if (isHorizontalGesture(event)) {
            return false;
        }
        if (status == DRAGGING && action == MotionEvent.ACTION_DOWN) {
            return true;
        }
        if (viewDragHelper != null) {
            viewDragHelper.processTouchEvent(event);
        }
        // Record the velocity
        if (action == MotionEvent.ACTION_DOWN) {
            reset();
        }
        if (velocityTracker == null) {
            velocityTracker = VelocityTracker.obtain();
        }
        velocityTracker.addMovement(event);
        if (viewDragHelper != null && action == MotionEvent.ACTION_MOVE && !ignoreEvents) {
            if (Math.abs(initialY - event.getY()) > viewDragHelper.getTouchSlop()) {
                viewDragHelper.captureChildView(contentView, event.getPointerId(event.getActionIndex()));
            }
        }

        return !ignoreEvents;
    }

    @Override
    public boolean onStartNestedScroll(@NonNull View child, @NonNull View target, int axes, int type) {
        if (type != ViewCompat.TYPE_TOUCH) {
            return false;
        }
        if (!draggable || gestureInterrupted || status == SETTLING || contentView == null) {
            return false;
        }
        if ((axes & ViewCompat.SCROLL_AXIS_VERTICAL) == 0) {
            return false;
        }
        if (ScrollCoordination.isDescendantOfExclusiveVertical(target, this)) {
            return false;
        }
        return isDescendant(target);
    }

    @Override
    public boolean onStartNestedScroll(@NonNull View child, @NonNull View target, int nestedScrollAxes) {
        return onStartNestedScroll(child, target, nestedScrollAxes, ViewCompat.TYPE_TOUCH);
    }

    @Override
    public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes, int type) {
        nestedScrollingParentHelper.onNestedScrollAccepted(child, target, axes, type);
        if (type == ViewCompat.TYPE_TOUCH) {
            lastNestedScrollDy = 0;
            didDragInNestedScroll = false;
            activeNestedTargetRef = new WeakReference<>(target);
            int ownership = ScrollCoordination.findAncestorOverscrollOwnershipBetween(target, this);
            nestedTargetTopOverscrollOwner = touchInsideTopOverscrollOwner
                || (ownership & OverscrollOwner.OVERSCROLL_TOP) != 0;
        }
    }

    @Override
    public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes) {
        onNestedScrollAccepted(child, target, axes, ViewCompat.TYPE_TOUCH);
    }

    @Override
    public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed, int type) {
        if (type != ViewCompat.TYPE_TOUCH || !draggable || gestureInterrupted || status == SETTLING || contentView == null) {
            return;
        }
        if (!isDescendant(target)) {
            return;
        }

        View child = contentView;
        int currentTop = child.getTop();
        int newTop = currentTop - dy;
        if (dy > 0) {
            if (currentTop > expandedOffset) {
                if (newTop < expandedOffset) {
                    int consumeY = currentTop - expandedOffset;
                    consumed[1] += consumeY;
                    ViewCompat.offsetTopAndBottom(child, -consumeY);
                    didDragInNestedScroll = true;
                    setStatusInternal(EXPANDED);
                } else {
                    consumed[1] += dy;
                    ViewCompat.offsetTopAndBottom(child, -dy);
                    didDragInNestedScroll = true;
                    setStatusInternal(DRAGGING);
                }
            }
        } else if (dy < 0) {
            boolean midDrag = currentTop > expandedOffset;
            boolean canStartCollapse = !nestedTargetTopOverscrollOwner && !canAnyDescendantScrollUp(target);
            if (midDrag || canStartCollapse) {
                if (newTop <= collapsedOffset) {
                    consumed[1] += dy;
                    ViewCompat.offsetTopAndBottom(child, -dy);
                    didDragInNestedScroll = true;
                    setStatusInternal(DRAGGING);
                } else {
                    int consumeY = currentTop - collapsedOffset;
                    if (consumeY != 0) {
                        consumed[1] += consumeY;
                        ViewCompat.offsetTopAndBottom(child, -consumeY);
                        didDragInNestedScroll = true;
                        setStatusInternal(COLLAPSED);
                    }
                }
            }
        }
        if (currentTop != child.getTop()) {
            dispatchOnSlide(child.getTop());
        }
        lastNestedScrollDy = dy;
    }

    @Override
    public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed) {
        onNestedPreScroll(target, dx, dy, consumed, ViewCompat.TYPE_TOUCH);
    }

    @Override
    public int getNestedScrollAxes() {
        return nestedScrollingParentHelper.getNestedScrollAxes();
    }

    @Override
    public void onStopNestedScroll(@NonNull View target, int type) {
        nestedScrollingParentHelper.onStopNestedScroll(target, type);
        if (type != ViewCompat.TYPE_TOUCH) {
            return;
        }
        boolean dragged = didDragInNestedScroll;
        didDragInNestedScroll = false;
        nestedTargetTopOverscrollOwner = false;
        activeNestedTargetRef = null;
        if (!draggable || gestureInterrupted || status == SETTLING || contentView == null) return;
        View child = contentView;

        if (!isDescendant(target)) {
            return;
        }

        if (child.getTop() == expandedOffset) {
            if (dragged) {
                setStatusInternal(EXPANDED);
            }
            return;
        }

        if (!dragged && child.getTop() == collapsedOffset) {
            return;
        }

        int top;
        BottomSheetStatus targetState;

        if (lastNestedScrollDy > 0) {
            top = expandedOffset;
            targetState = EXPANDED;
        } else if (lastNestedScrollDy == 0) {
            int currentTop = child.getTop();
            if (Math.abs(currentTop - collapsedOffset) < Math.abs(currentTop - expandedOffset)) {
                top = collapsedOffset;
                targetState = COLLAPSED;
            } else {
                top = expandedOffset;
                targetState = EXPANDED;
            }
        } else {
            top = collapsedOffset;
            targetState = COLLAPSED;
        }

        startSettlingAnimation(child, targetState, top, false);
    }

    @Override
    public void onStopNestedScroll(@NonNull View target) {
        onStopNestedScroll(target, ViewCompat.TYPE_TOUCH);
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
        if (type != ViewCompat.TYPE_TOUCH || dyUnconsumed >= 0) {
            return;
        }
        if (nestedTargetTopOverscrollOwner || !draggable || gestureInterrupted || status == SETTLING || contentView == null) {
            return;
        }
        if (!isDescendant(target)) {
            return;
        }
        int currentTop = contentView.getTop();
        if (currentTop >= collapsedOffset) {
            return;
        }
        int newTop = Math.min(collapsedOffset, currentTop - dyUnconsumed);
        int consumeY = currentTop - newTop;
        if (consumeY != 0) {
            consumed[1] += consumeY;
            ViewCompat.offsetTopAndBottom(contentView, -consumeY);
            didDragInNestedScroll = true;
            setStatusInternal(newTop >= collapsedOffset ? COLLAPSED : DRAGGING);
            dispatchOnSlide(contentView.getTop());
            lastNestedScrollDy = dyUnconsumed;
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
        int[] fallbackConsumed = new int[2];
        onNestedScroll(target, dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, type, fallbackConsumed);
    }

    @Override
    public void onNestedScroll(@NonNull View target, int dxConsumed, int dyConsumed, int dxUnconsumed, int dyUnconsumed) {
        onNestedScroll(target, dxConsumed, dyConsumed, dxUnconsumed, dyUnconsumed, ViewCompat.TYPE_TOUCH);
    }

    @Override
    public boolean onNestedPreFling(@NonNull View target, float velocityX, float velocityY) {
        if (!draggable || gestureInterrupted || status == SETTLING) return false;
        return contentView != null && isDescendant(target) && contentView.getTop() > expandedOffset && status != EXPANDED;
    }

    @Override
    public boolean onNestedFling(@NonNull View target, float velocityX, float velocityY, boolean consumed) {
        return false;
    }

    private void reset() {
        activePointerId = ViewDragHelper.INVALID_POINTER;
        if (velocityTracker != null) {
            velocityTracker.recycle();
            velocityTracker = null;
        }
    }

    private static final Pools.Pool<Rect> sRectPool = new Pools.SynchronizedPool<>(12);

    private static Rect acquireTempRect() {
        Rect rect = sRectPool.acquire();
        if (rect == null) {
            rect = new Rect();
        }
        return rect;
    }

    private static void releaseTempRect(@NonNull Rect rect) {
        rect.setEmpty();
        sRectPool.release(rect);
    }

    public boolean isPointInChildBounds(@NonNull View child, int x, int y) {
        final Rect r = acquireTempRect();
        child.getDrawingRect(r);
        offsetDescendantRectToMyCoords(child, r);
        try {
            return r.contains(x, y);
        } finally {
            releaseTempRect(r);
        }
    }

    private final ViewDragHelper.Callback dragCallback = new ViewDragHelper.Callback() {
        @Override
        public boolean tryCaptureView(@NonNull View child, int pointerId) {
            if (!draggable || gestureInterrupted || status == SETTLING) return false;
            if (status == DRAGGING) {
                return false;
            }
            if (touchingScrollingChild) {
                return false;
            }
            if (status == EXPANDED && activePointerId == pointerId) {
                View scroll = nestedScrollingChildRef != null ? nestedScrollingChildRef.get() : null;
                if (scroll != null && ScrollCoordination.canScrollVertically(scroll, -1)) {
                    return false;
                }
            }
            return contentView == child;
        }

        @Override
        public void onViewPositionChanged(@NonNull View changedView, int left, int top, int dx, int dy) {
            dispatchOnSlide(top);
        }

        @Override
        public void onViewDragStateChanged(int state) {
            if (state == ViewDragHelper.STATE_DRAGGING) {
                setStatusInternal(DRAGGING);
            }
        }

        @Override
        public void onViewReleased(@NonNull View releasedChild, float xvel, float yvel) {
            if (!draggable || gestureInterrupted) return;
            int top;
            BottomSheetStatus targetState;
            if (yvel < 0) { // Moving up
                top = expandedOffset;
                targetState = EXPANDED;
            } else if (yvel == 0.f || Math.abs(xvel) > Math.abs(yvel)) {
                // If the Y velocity is 0 or the swipe was mostly horizontal indicated by the X velocity
                // being greater than the Y velocity, settle to the nearest correct height.
                int currentTop = releasedChild.getTop();
                if (Math.abs(currentTop - collapsedOffset) < Math.abs(currentTop - expandedOffset)) {
                    top = collapsedOffset;
                    targetState = COLLAPSED;
                } else {
                    top = expandedOffset;
                    targetState = EXPANDED;
                }
            } else { // Moving Down
                top = collapsedOffset;
                targetState = COLLAPSED;
            }

            startSettlingAnimation(releasedChild, targetState, top, true);
        }

        @Override
        public int clampViewPositionVertical(@NonNull View child, int top, int dy) {
            return MathUtils.clamp(top, expandedOffset, collapsedOffset);
        }

        @Override
        public int clampViewPositionHorizontal(@NonNull View child, int left, int dx) {
            return child.getLeft();
        }

        @Override
        public int getViewVerticalDragRange(@NonNull View child) {
            return collapsedOffset;
        }
    };

    void dispatchOnSlide(int top) {
        boolean shouldSync = status != SETTLING && status != DRAGGING && !keyboardTransitioning;
        dispatchOnSlide(top, shouldSync, false);
    }

    void dispatchOnSlide(int top, boolean syncFabric, boolean forceSync) {
        lastTop = top;
        if (contentView != null) {
            if (syncFabric && contentView instanceof BottomSheetContentView && layoutContentTop >= 0) {
                int offsetY = top - layoutContentTop;
                ((BottomSheetContentView) contentView).updateContentOffset(offsetY, forceSync);
            }
            sentEvent(new OnSlideEvent(UIManagerHelper.getSurfaceId(reactContext), getId(), top, expandedOffset, collapsedOffset));
        }
    }

    void settleToStatus(@NonNull View child, BottomSheetStatus status) {
        int top;
        if (status == COLLAPSED) {
            top = collapsedOffset;
        } else if (status == EXPANDED) {
            top = expandedOffset;
        } else if (status == HIDDEN) {
            top = getHeight();
        } else {
            throw new IllegalArgumentException("Illegal status argument: " + status);
        }
        startSettlingAnimation(child, status, top, false);
    }

    void startSettlingAnimation(View child, BottomSheetStatus status, int top, boolean settleFromViewDragHelper) {
        motionController.startSettling(
            child,
            viewDragHelper,
            status,
            top,
            settleFromViewDragHelper,
            new BottomSheetMotionController.Listener() {
                @Override
                public void onSettleStarted(@NonNull BottomSheetStatus targetStatus) {
                    setStatusInternal(SETTLING);
                }

                @Override
                public void onSettledImmediately(@NonNull View settledChild, @NonNull BottomSheetStatus targetStatus) {
                    dispatchOnSlide(settledChild.getTop(), true, true);
                    setStatusInternal(targetStatus);
                }

                @Override
                public void onSettleCompleted(@NonNull BottomSheetStatus targetStatus) {
                    setStatusInternal(targetStatus);
                }
            }
        );
    }

    void setStatusInternal(BottomSheetStatus status) {
        if (this.status == status && !pendingCommand) {
            return;
        }
        this.status = status;

        if (status == DRAGGING) {
            eventSource = "gesture";
            pendingCommand = false;
        }

        if (status == COLLAPSED || status == EXPANDED || status == HIDDEN) {
            pendingCommand = false;
            if (contentView != null) {
                dispatchOnSlide(contentView.getTop(), true, true);
            }
            if (status == EXPANDED && liftOnKeyboard && keyboardInsetPx > 0) {
                updateKeyboardOverlapForExpandedState(keyboardTransitioning);
            } else if (status == EXPANDED && !liftOnKeyboard && isAttachedToWindow()) {
                ViewCompat.requestApplyInsets(this);
            } else if (status == HIDDEN) {
                keyboardInsetManager.reset(true);
            }
            sentEvent(new OnStateChangedEvent(UIManagerHelper.getSurfaceId(reactContext), getId(), status.name().toLowerCase(), requestId, eventSource));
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
