package com.sdcx.coordination;

import android.graphics.Rect;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.WebView;
import android.widget.AbsListView;
import android.widget.HorizontalScrollView;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ScrollingView;
import androidx.core.widget.NestedScrollView;

public final class ScrollableLookup {
	private ScrollableLookup() {
	}

	public static boolean isDescendant(@Nullable View ancestor, @Nullable View candidate) {
		if (ancestor == null || candidate == null) {
			return false;
		}
		ViewParent parent = candidate.getParent();
		while (parent != null) {
			if (parent == ancestor) {
				return true;
			}
			parent = parent.getParent();
		}
		return false;
	}

	public static boolean isViewVisibleInViewport(@Nullable View viewport, @Nullable View candidate) {
		if (viewport == null || candidate == null || !candidate.isAttachedToWindow() || !candidate.isShown()) {
			return false;
		}
		if (!isDescendant(viewport, candidate)) {
			return false;
		}
		if (viewport.getWidth() > 0 && viewport.getHeight() > 0) {
			Rect viewportRect = new Rect();
			Rect candidateRect = new Rect();
			if (!viewport.getGlobalVisibleRect(viewportRect) || !candidate.getGlobalVisibleRect(candidateRect)) {
				return false;
			}
			return Rect.intersects(viewportRect, candidateRect);
		}
		return true;
	}

	public static boolean intersectsLocalBounds(@NonNull ViewGroup container, @NonNull View candidate) {
		if (container.getWidth() <= 0 || container.getHeight() <= 0
			|| candidate.getWidth() <= 0 || candidate.getHeight() <= 0) {
			return true;
		}
		Rect boundsRect = new Rect(0, 0, container.getWidth(), container.getHeight());
		Rect candidateRect = new Rect(0, 0, candidate.getWidth(), candidate.getHeight());
		try {
			container.offsetDescendantRectToMyCoords(candidate, candidateRect);
		} catch (IllegalArgumentException ignored) {
			return false;
		}
		return Rect.intersects(boundsRect, candidateRect);
	}

	@Nullable
	public static View findVisibleVerticalScrollable(
		@NonNull View viewport,
		@Nullable View root,
		boolean resolveComposites,
		@Nullable View excludeSelf
	) {
		if (root == null || root.getVisibility() != View.VISIBLE) {
			return null;
		}
		if (ScrollCoordination.getGestureClaimPolicy(root) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
			return null;
		}
		if (root != excludeSelf && root instanceof ScrollableComposite) {
			if (resolveComposites) {
				View protocolActive = ((ScrollableComposite) root).getActiveScrollableView();
				if (protocolActive != null && protocolActive != excludeSelf
					&& isViewVisibleInViewport(viewport, protocolActive)) {
					return protocolActive;
				}
			} else if (viewport instanceof ViewGroup
				? intersectsLocalBounds((ViewGroup) viewport, root)
				: isViewVisibleInViewport(viewport, root)) {
				return root;
			}
		}
		if (root instanceof HorizontalScrollView) {
			return null;
		}
		if (root instanceof ScrollView
			|| root instanceof NestedScrollView
			|| root instanceof WebView
			|| root instanceof AbsListView) {
			if (root != excludeSelf && isCandidateVisible(viewport, root, !resolveComposites)) {
				return root;
			}
		}
		if (root instanceof ScrollingView && root != excludeSelf) {
			boolean horizontalOnly = (root.canScrollHorizontally(-1) || root.canScrollHorizontally(1))
				&& !root.canScrollVertically(-1)
				&& !root.canScrollVertically(1);
			if (!horizontalOnly && isCandidateVisible(viewport, root, !resolveComposites)) {
				if (root instanceof ViewGroup) {
					View nested = searchChildren((ViewGroup) root, viewport, resolveComposites, excludeSelf);
					if (nested != null) {
						return nested;
					}
				}
				ScrollingView scrollingView = (ScrollingView) root;
				if (scrollingView.computeHorizontalScrollRange() <= root.getWidth()
					|| root.canScrollVertically(-1)
					|| root.canScrollVertically(1)) {
					return root;
				}
				return null;
			}
		}
		if (root instanceof ViewGroup) {
			return searchChildren((ViewGroup) root, viewport, resolveComposites, excludeSelf);
		}
		return null;
	}

	@Nullable
	public static View findVerticalScrollableAncestor(@Nullable View targetView, @Nullable View stopAtAncestor) {
		if (targetView == null) {
			return null;
		}
		if (stopAtAncestor != null && !isDescendant(stopAtAncestor, targetView)) {
			return null;
		}
		ViewParent parent = targetView.getParent();
		while (parent instanceof View && parent != stopAtAncestor) {
			View ancestor = (View) parent;
			if (ScrollCoordination.getGestureClaimPolicy(ancestor) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
				return null;
			}
			if (!(ancestor instanceof HorizontalScrollView)) {
				if (ancestor instanceof ScrollView || ancestor instanceof NestedScrollView) {
					return ancestor;
				}
				if (ancestor instanceof ScrollingView) {
					boolean horizontalOnly = (ancestor.canScrollHorizontally(-1) || ancestor.canScrollHorizontally(1))
						&& !ancestor.canScrollVertically(-1)
						&& !ancestor.canScrollVertically(1);
					if (!horizontalOnly) {
						return ancestor;
					}
				}
			}
			parent = ancestor.getParent();
		}
		return null;
	}

	private static boolean isCandidateVisible(@NonNull View viewport, @NonNull View candidate, boolean useLocalBounds) {
		if (useLocalBounds && viewport instanceof ViewGroup) {
			return intersectsLocalBounds((ViewGroup) viewport, candidate);
		}
		return isViewVisibleInViewport(viewport, candidate);
	}

	@Nullable
	private static View searchChildren(
		@NonNull ViewGroup group,
		@NonNull View viewport,
		boolean resolveComposites,
		@Nullable View excludeSelf
	) {
		for (int index = group.getChildCount() - 1; index >= 0; index--) {
			View found = findVisibleVerticalScrollable(viewport, group.getChildAt(index), resolveComposites, excludeSelf);
			if (found != null) {
				return found;
			}
		}
		return null;
	}
}
