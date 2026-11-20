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
import android.view.ViewTreeObserver;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.VisibleForTesting;
import androidx.core.math.MathUtils;
import androidx.core.util.Pools;
import androidx.core.view.NestedScrollingParent;
import androidx.core.view.NestedScrollingParentHelper;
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

import java.lang.ref.WeakReference;

@SuppressLint("ViewConstructor")
public class BottomSheet extends ReactViewGroup implements NestedScrollingParent, ReactPointerEventsView {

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
    private Runnable initialSettle;
    private BottomSheetStatus settleTarget = COLLAPSED;

    private SettleRunnable settleRunnable = null;

    private boolean draggable;

    private int peekHeight;

    private int expandedOffset;

    private int collapsedOffset;

    private View contentView;

    @Nullable
    private WeakReference<View> nestedScrollingChildRef;

    private boolean touchingScrollingChild;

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
            if (isFirstLayout || isContentHeightChanged || isParentHeightChanged) {
                if (status == COLLAPSED || status == EXPANDED || status == HIDDEN) {
                    int targetTop = status == COLLAPSED
                        ? collapsedOffset
                        : (status == EXPANDED ? expandedOffset : getHeight());
                    if (Math.abs(top - targetTop) > 1) {
                        layoutContentTop = top;
                    } else {
                        // 无法区分时按 expanded 位作为布局基准，避免初始 collapsed + peekHeight 0 误判
                        layoutContentTop = expandedOffset;
                    }
                } else {
                    layoutContentTop = top;
                }
            }
            if (isFirstLayout) {
                child.offsetTopAndBottom(collapsedOffset - top);
                if (pendingCommand) {
                    initialSettle = () -> {
                        initialSettle = null;
                        if (contentView == child && pendingCommand) settleToStatus(child, requestedStatus);
                    };
                    ViewCompat.postOnAnimation(child, initialSettle);
                }
            } else if (status == COLLAPSED) {
                child.offsetTopAndBottom(collapsedOffset - top);
            } else if (status == EXPANDED) {
                child.offsetTopAndBottom(expandedOffset - top);
            } else if (status == HIDDEN) {
                child.offsetTopAndBottom(getHeight() - top);
            } else if (status == SETTLING) {
                // Fabric can lay out the same geometry again during an animation.
                // Restore the visible position without aborting to the old endpoint.
                if (lastTop != Integer.MIN_VALUE) {
                    int currentTop = MathUtils.clamp(lastTop, expandedOffset, collapsedOffset);
                    child.offsetTopAndBottom(currentTop - top);
                }
                if ((isContentHeightChanged || isParentHeightChanged || offsetsChanged) && settleRunnable != null) {
                    settleToStatus(child, settleRunnable.targetStatus);
                }
            } else if (status == DRAGGING) {
                // Layout 中断了拖拽，恢复到最近一次的拖拽位置
                if (lastTop != Integer.MIN_VALUE) {
                    int clampedTop = Math.max(expandedOffset, Math.min(lastTop, collapsedOffset));
                    child.offsetTopAndBottom(clampedTop - top);
                }
            }
            dispatchOnSlide(child.getTop());
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        getViewTreeObserver().removeOnPreDrawListener(preDrawListener);
        cancelMotion();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        // Android merges a detached view's listeners into the window observer on attach.
        getViewTreeObserver().addOnPreDrawListener(preDrawListener);
        if ((pendingCommand || status == SETTLING || status == DRAGGING) && contentView != null && layoutContentTop >= 0) {
            settleToStatus(contentView, pendingCommand || status == DRAGGING ? requestedStatus : settleTarget);
        }
    }

    @Override
    public void onViewRemoved(View child) {
        if (child == contentView) {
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
        if (contentView != null && initialSettle != null) contentView.removeCallbacks(initialSettle);
        initialSettle = null;
        cancelSettle();
        if (viewDragHelper != null) viewDragHelper.cancel();
    }

    private void cancelSettle() {
        if (settleRunnable != null) {
            settleRunnable.isPosted = false;
            settleRunnable.view.removeCallbacks(settleRunnable);
            settleRunnable = null;
        }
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
        expandedOffset = Math.max(0, getHeight() - contentView.getHeight());
        collapsedOffset = Math.max(getHeight() - peekHeight, expandedOffset);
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
        nestedScrollingChildRef = null;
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
        if (contentView == null || layoutContentTop < 0 || initialSettle != null) return;
        if (sameTarget && status == SETTLING) return;
        settleToStatus(contentView, target);
    }

    @Nullable
    @VisibleForTesting
    View findScrollingChild(View view) {
        if (ViewCompat.isNestedScrollingEnabled(view)) {
            if (!view.canScrollHorizontally(1) && !view.canScrollHorizontally(-1) &&
                (view.canScrollVertically(-1) || view.canScrollVertically(1))) {
                return view;
            }
        }

        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0, count = group.getChildCount(); i < count; i++) {
                View child = group.getChildAt(i);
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
                activePointerId = MotionEvent.INVALID_POINTER_ID;
                // Reset the ignore flag
                if (ignoreEvents) {
                    ignoreEvents = false;
                    return false;
                }
                break;
            case MotionEvent.ACTION_DOWN:
                nestedScrollingChildRef = new WeakReference<>(findScrollingChild(contentView));
                int initialX = (int) event.getX();
                initialY = (int) event.getY();
                // Only intercept nested scrolling events here if the view not being moved by the
                // ViewDragHelper.
                if (status != SETTLING) {
                    View scroll = nestedScrollingChildRef != null ? nestedScrollingChildRef.get() : null;
                    if (scroll != null && isPointInChildBounds(scroll, initialX, initialY)) {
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
    public boolean onStartNestedScroll(@NonNull View child, @NonNull View target, int nestedScrollAxes) {
        return draggable && !gestureInterrupted && status != SETTLING
            && (nestedScrollAxes & ViewCompat.SCROLL_AXIS_VERTICAL) != 0;
    }

    @Override
    public void onNestedScrollAccepted(@NonNull View child, @NonNull View target, int axes) {
        lastNestedScrollDy = 0;
        nestedScrollingParentHelper.onNestedScrollAccepted(child, target, axes);
    }

    @Override
    public void onNestedPreScroll(@NonNull View target, int dx, int dy, @NonNull int[] consumed) {
        if (!draggable || gestureInterrupted || status == SETTLING || contentView == null) return;
        View scrollingChild = nestedScrollingChildRef != null ? nestedScrollingChildRef.get() : null;
        if (target != scrollingChild) {
            return;
        }

        View child = contentView;
        int currentTop = child.getTop();
        int newTop = currentTop - dy;
        if (dy > 0) { // Upward
            if (newTop < expandedOffset) {
                consumed[1] = currentTop - expandedOffset;
                ViewCompat.offsetTopAndBottom(child, -consumed[1]);
                setStatusInternal(EXPANDED);
            } else {
                consumed[1] = dy;
                ViewCompat.offsetTopAndBottom(child, -dy);
                setStatusInternal(DRAGGING);
            }
        } else if (dy < 0) { // Downward
            if (!target.canScrollVertically(-1)) {
                if (newTop <= collapsedOffset) {
                    consumed[1] = dy;
                    ViewCompat.offsetTopAndBottom(child, -dy);
                    setStatusInternal(DRAGGING);
                } else {
                    consumed[1] = currentTop - collapsedOffset;
                    ViewCompat.offsetTopAndBottom(child, -consumed[1]);
                    setStatusInternal(COLLAPSED);
                }
            }
        }
        if (currentTop != child.getTop()) {
            dispatchOnSlide(child.getTop());
        }
        lastNestedScrollDy = dy;
    }

    @Override
    public int getNestedScrollAxes() {
        return nestedScrollingParentHelper.getNestedScrollAxes();
    }

    @Override
    public void onStopNestedScroll(@NonNull View target) {
        nestedScrollingParentHelper.onStopNestedScroll(target);
        if (!draggable || gestureInterrupted || status == SETTLING || contentView == null) return;
        View child = contentView;

        if (child.getTop() == expandedOffset) {
            setStatusInternal(EXPANDED);
            return;
        }

        if (nestedScrollingChildRef == null || target != nestedScrollingChildRef.get()) {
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
    public void onNestedScroll(@NonNull View target, int dxConsumed, int dyConsumed, int dxUnconsumed, int dyUnconsumed) {
        // Overridden to prevent the default consumption of the entire scroll distance.
    }

    @Override
    public boolean onNestedPreFling(@NonNull View target, float velocityX, float velocityY) {
        if (!draggable || gestureInterrupted || status == SETTLING) return false;
        if (nestedScrollingChildRef != null) {
            return target == nestedScrollingChildRef.get() && (status != EXPANDED);
        } else {
            return false;
        }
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
                if (scroll != null && scroll.canScrollVertically(-1)) {
                    // Let the content scroll up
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
        lastTop = top;
        if (contentView != null) {
            if (contentView instanceof BottomSheetContentView && layoutContentTop >= 0) {
                int offsetY = top - layoutContentTop;
                ((BottomSheetContentView) contentView).updateContentOffset(offsetY);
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
        settleTarget = status;
        cancelSettle();
        boolean startedSettling =
            viewDragHelper != null
                && (settleFromViewDragHelper
                ? viewDragHelper.settleCapturedViewAt(child.getLeft(), top)
                : viewDragHelper.smoothSlideViewTo(child, child.getLeft(), top));
        if (startedSettling) {
            setStatusInternal(SETTLING);
            // STATE_SETTLING won't animate the material shape, so do that here with the target status.
            // updateDrawableForTargetState(status);
            settleRunnable = new SettleRunnable(child, status);
            settleRunnable.isPosted = true;
            ViewCompat.postOnAnimation(child, settleRunnable);
        } else {
            dispatchOnSlide(child.getTop());
            setStatusInternal(status);
        }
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
            sentEvent(new OnStateChangedEvent(UIManagerHelper.getSurfaceId(reactContext), getId(), status.name().toLowerCase(), requestId, eventSource));
        }
    }

    private class SettleRunnable implements Runnable {

        private final View view;

        private boolean isPosted;

        BottomSheetStatus targetStatus;

        SettleRunnable(View view, BottomSheetStatus targetStatus) {
            this.view = view;
            this.targetStatus = targetStatus;
        }

        @Override
        public void run() {
            if (settleRunnable != this || !isPosted) return;
            if (viewDragHelper != null && viewDragHelper.continueSettling(true)) {
                ViewCompat.postOnAnimation(view, this);
            } else {
                this.isPosted = false;
                setStatusInternal(targetStatus);
            }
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
