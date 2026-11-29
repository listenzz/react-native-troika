package com.reactnative.bottomsheet;

import android.view.View;
import android.view.ViewGroup;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.lang.ref.WeakReference;

final class BottomSheetKeyboardInsetManager {
    @Nullable
    private WeakReference<View> paddingTargetRef;
    private int appliedBottomPaddingPx = 0;
    private boolean savedClipToPadding = true;
    private boolean hasSavedClipToPadding = false;

    @Nullable
    View getTrackedTarget() {
        return paddingTargetRef != null ? paddingTargetRef.get() : null;
    }

    void reset(boolean clampOffset) {
        applyDesiredBottomPadding(null, 0, clampOffset);
    }

    boolean applyDesiredBottomPadding(@Nullable View target, int desiredPaddingPx, boolean clampOffset) {
        int clampedDesired = Math.max(0, desiredPaddingPx);
        View previous = paddingTargetRef != null ? paddingTargetRef.get() : null;
        if (previous != null && previous != target) {
            restoreBottomPaddingOnView(previous, true);
            paddingTargetRef = null;
            appliedBottomPaddingPx = 0;
            hasSavedClipToPadding = false;
        }

        if (target == null) {
            return false;
        }

        int delta = clampedDesired - appliedBottomPaddingPx;
        boolean changed = delta != 0;
        if (changed) {
            if (clampedDesired > 0 && target instanceof ViewGroup && !hasSavedClipToPadding) {
                ViewGroup group = (ViewGroup) target;
                savedClipToPadding = group.getClipToPadding();
                hasSavedClipToPadding = true;
                group.setClipToPadding(false);
            }
            int nextBottom = Math.max(0, target.getPaddingBottom() + delta);
            target.setPadding(target.getPaddingLeft(), target.getPaddingTop(), target.getPaddingRight(), nextBottom);
            appliedBottomPaddingPx = clampedDesired;
        }

        if (clampedDesired > 0) {
            paddingTargetRef = new WeakReference<>(target);
        } else {
            if (target instanceof ViewGroup && hasSavedClipToPadding) {
                ((ViewGroup) target).setClipToPadding(savedClipToPadding);
                hasSavedClipToPadding = false;
            }
            if (clampOffset) {
                clampScrollOffsetAfterPaddingRestore(target);
            }
            paddingTargetRef = null;
            appliedBottomPaddingPx = 0;
        }
        return changed;
    }

    private void restoreBottomPaddingOnView(@NonNull View target, boolean clampOffset) {
        if (appliedBottomPaddingPx > 0) {
            int nextBottom = Math.max(0, target.getPaddingBottom() - appliedBottomPaddingPx);
            target.setPadding(target.getPaddingLeft(), target.getPaddingTop(), target.getPaddingRight(), nextBottom);
        }
        if (target instanceof ViewGroup && hasSavedClipToPadding) {
            ((ViewGroup) target).setClipToPadding(savedClipToPadding);
        }
        if (clampOffset) {
            clampScrollOffsetAfterPaddingRestore(target);
        }
    }

    private static void clampScrollOffsetAfterPaddingRestore(@NonNull View target) {
        if (target instanceof ScrollView) {
            ScrollView scrollView = (ScrollView) target;
            View child = scrollView.getChildCount() > 0 ? scrollView.getChildAt(0) : null;
            if (child != null) {
                int maxScroll = Math.max(
                    0,
                    child.getHeight() - (scrollView.getHeight() - scrollView.getPaddingTop() - scrollView.getPaddingBottom())
                );
                if (scrollView.getScrollY() > maxScroll) {
                    scrollView.scrollTo(scrollView.getScrollX(), maxScroll);
                }
            }
        }
    }
}
