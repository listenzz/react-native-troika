package com.sdcx.coordination;

import android.graphics.Rect;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ScrollingView;

public final class FocusVisibilityHelper {
	private FocusVisibilityHelper() {
	}

	public static int ensureViewVisibleInContainer(
		@Nullable View stopAtAncestor,
		@Nullable View targetView,
		int extraBottomPx
	) {
		if (targetView == null) {
			return 0;
		}
		if (stopAtAncestor != null && !ScrollableLookup.isDescendant(stopAtAncestor, targetView)) {
			return 0;
		}
		ScrollableComposite coordinator = ScrollCoordination.findOutermostEnsureVisibleAncestor(targetView, stopAtAncestor);
		if (coordinator != null) {
			return Math.max(0, coordinator.ensureViewVisible(targetView, extraBottomPx));
		}
		return scrollStandardAncestorToReveal(stopAtAncestor, targetView, extraBottomPx, -1);
	}

	public static int scrollStandardAncestorByNeeded(
		@Nullable View stopAtAncestor,
		@NonNull View targetView,
		int neededPx
	) {
		if (neededPx <= 0) {
			return 0;
		}
		return scrollStandardAncestorToReveal(stopAtAncestor, targetView, 0, neededPx);
	}

	private static int scrollStandardAncestorToReveal(
		@Nullable View stopAtAncestor,
		@NonNull View targetView,
		int extraBottomPx,
		int explicitNeededPx
	) {
		ViewParent parent = targetView.getParent();
		while (parent instanceof View && parent != stopAtAncestor) {
			View ancestor = (View) parent;
			if (ancestor instanceof ScrollView) {
				ScrollView scrollView = (ScrollView) ancestor;
				int needed = explicitNeededPx;
				if (needed < 0) {
					Rect rect = new Rect();
					targetView.getDrawingRect(rect);
					scrollView.offsetDescendantRectToMyCoords(targetView, rect);
					needed = rect.bottom + extraBottomPx - (scrollView.getScrollY() + scrollView.getHeight());
				}
				if (needed <= 0) {
					return 0;
				}
				View childContent = scrollView.getChildCount() > 0 ? scrollView.getChildAt(0) : null;
				int maxScroll = childContent != null
					? Math.max(0, childContent.getHeight() - (scrollView.getHeight() - scrollView.getPaddingTop() - scrollView.getPaddingBottom()))
					: 0;
				int available = Math.max(0, maxScroll - scrollView.getScrollY());
				int delta = Math.min(needed, available);
				if (delta > 0) {
					scrollView.scrollBy(0, delta);
					return delta;
				}
				return 0;
			}
			if (ancestor instanceof ScrollingView && ancestor instanceof ViewGroup && ancestor.canScrollVertically(1)) {
				ViewGroup group = (ViewGroup) ancestor;
				ScrollingView scrollingView = (ScrollingView) ancestor;
				int needed = explicitNeededPx;
				if (needed < 0) {
					Rect rect = new Rect();
					targetView.getDrawingRect(rect);
					group.offsetDescendantRectToMyCoords(targetView, rect);
					needed = rect.bottom + extraBottomPx - ancestor.getHeight();
				}
				if (needed <= 0) {
					return 0;
				}
				int maxScroll = Math.max(0, scrollingView.computeVerticalScrollRange() - scrollingView.computeVerticalScrollExtent());
				int available = Math.max(0, maxScroll - scrollingView.computeVerticalScrollOffset());
				int delta = Math.min(needed, available);
				if (delta > 0) {
					ancestor.scrollBy(0, delta);
					return delta;
				}
				return 0;
			}
			parent = ancestor.getParent();
		}
		return 0;
	}
}
