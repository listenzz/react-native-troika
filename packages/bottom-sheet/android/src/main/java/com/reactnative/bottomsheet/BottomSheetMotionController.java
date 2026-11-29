package com.reactnative.bottomsheet;

import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;
import androidx.customview.widget.ViewDragHelper;

final class BottomSheetMotionController {
    interface Listener {
        void onSettleStarted(@NonNull BottomSheetStatus targetStatus);
        void onSettledImmediately(@NonNull View child, @NonNull BottomSheetStatus targetStatus);
        void onSettleCompleted(@NonNull BottomSheetStatus targetStatus);
    }

    private int motionGeneration = 0;
    private BottomSheetStatus settleTarget = BottomSheetStatus.COLLAPSED;
    @Nullable
    private Runnable initialSettle;
    @Nullable
    private SettleRunnable settleRunnable;

    BottomSheetStatus getSettleTarget() {
        return settleTarget;
    }

    boolean hasPendingInitialSettle() {
        return initialSettle != null;
    }

    boolean isSettling() {
        return settleRunnable != null;
    }

    @Nullable
    BottomSheetStatus getActiveSettleTarget() {
        return settleRunnable != null ? settleRunnable.targetStatus : null;
    }

    void scheduleInitialSettle(@NonNull View child, @NonNull Runnable action) {
        final int scheduledGeneration = ++motionGeneration;
        initialSettle = () -> {
            initialSettle = null;
            if (scheduledGeneration == motionGeneration) {
                action.run();
            }
        };
        ViewCompat.postOnAnimation(child, initialSettle);
    }

    void startSettling(
        @NonNull View child,
        @Nullable ViewDragHelper dragHelper,
        @NonNull BottomSheetStatus targetStatus,
        int targetTop,
        boolean settleFromViewDragHelper,
        @NonNull Listener listener
    ) {
        settleTarget = targetStatus;
        cancelSettle();
        final int generation = ++motionGeneration;
        boolean startedSettling =
            dragHelper != null
                && (settleFromViewDragHelper
                ? dragHelper.settleCapturedViewAt(child.getLeft(), targetTop)
                : dragHelper.smoothSlideViewTo(child, child.getLeft(), targetTop));
        if (startedSettling) {
            listener.onSettleStarted(targetStatus);
            settleRunnable = new SettleRunnable(child, dragHelper, targetStatus, generation, listener);
            settleRunnable.isPosted = true;
            ViewCompat.postOnAnimation(child, settleRunnable);
        } else {
            listener.onSettledImmediately(child, targetStatus);
        }
    }

    void cancelMotion(@Nullable View contentView, @Nullable ViewDragHelper dragHelper) {
        motionGeneration += 1;
        if (contentView != null && initialSettle != null) {
            contentView.removeCallbacks(initialSettle);
        }
        initialSettle = null;
        cancelSettle();
        if (dragHelper != null) {
            dragHelper.cancel();
        }
    }

    void cancelSettle() {
        if (settleRunnable != null) {
            settleRunnable.isPosted = false;
            settleRunnable.view.removeCallbacks(settleRunnable);
            settleRunnable = null;
        }
    }

    private final class SettleRunnable implements Runnable {
        private final View view;
        @Nullable
        private final ViewDragHelper dragHelper;
        private boolean isPosted;
        private final BottomSheetStatus targetStatus;
        private final int generation;
        private final Listener listener;

        SettleRunnable(
            @NonNull View view,
            @Nullable ViewDragHelper dragHelper,
            @NonNull BottomSheetStatus targetStatus,
            int generation,
            @NonNull Listener listener
        ) {
            this.view = view;
            this.dragHelper = dragHelper;
            this.targetStatus = targetStatus;
            this.generation = generation;
            this.listener = listener;
        }

        @Override
        public void run() {
            if (settleRunnable != this || !isPosted || generation != motionGeneration) {
                return;
            }
            if (dragHelper != null && dragHelper.continueSettling(true)) {
                ViewCompat.postOnAnimation(view, this);
            } else {
                this.isPosted = false;
                settleRunnable = null;
                listener.onSettleCompleted(targetStatus);
            }
        }
    }
}
