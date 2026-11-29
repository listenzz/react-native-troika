package com.sdcx.coordination;

import android.view.View;
import android.view.ViewParent;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ScrollingView;
import androidx.core.widget.NestedScrollView;

public final class ScrollCoordination {
	private ScrollCoordination() {
	}

	public static boolean isScrollCoordinator(@Nullable View view) {
		return view instanceof OverscrollOwner || view instanceof ScrollableComposite;
	}

	public static int getOverscrollOwnership(@Nullable View view) {
		if (view instanceof OverscrollOwner) {
			return ((OverscrollOwner) view).getOverscrollOwnership();
		}
		return OverscrollOwner.OVERSCROLL_NONE;
	}

	public static int findAncestorOverscrollOwnership(@Nullable View view) {
		if (view == null) {
			return OverscrollOwner.OVERSCROLL_NONE;
		}
		ViewParent cursor = view.getParent();
		while (cursor instanceof View) {
			View parentView = (View) cursor;
			if (parentView instanceof OverscrollOwner) {
				return ((OverscrollOwner) parentView).getOverscrollOwnership();
			}
			if (parentView instanceof ScrollView || parentView instanceof ScrollingView) {
				break;
			}
			cursor = parentView.getParent();
		}
		return OverscrollOwner.OVERSCROLL_NONE;
	}

	public static int findAncestorOverscrollOwnershipBetween(@Nullable View descendant, @Nullable View ancestorExclusive) {
		int ownership = OverscrollOwner.OVERSCROLL_NONE;
		View cursor = descendant;
		while (cursor != null && cursor != ancestorExclusive) {
			ownership |= getOverscrollOwnership(cursor);
			ViewParent parent = cursor.getParent();
			cursor = parent instanceof View ? (View) parent : null;
		}
		return ownership;
	}

	public static int findDescendantOverscrollOwnershipAt(@Nullable View root, float xInRoot, float yInRoot) {
		if (root == null || root.getVisibility() != View.VISIBLE) {
			return OverscrollOwner.OVERSCROLL_NONE;
		}
		View hit = HitTestHelper.findHitTargetAt(root, xInRoot, yInRoot);
		int ownership = getOverscrollOwnership(root);
		if (hit != null) {
			ownership |= findAncestorOverscrollOwnershipBetween(hit, root);
		}
		return ownership;
	}

	public static int getGestureClaimPolicy(@Nullable View view) {
		if (view instanceof GestureClaimParticipant) {
			return ((GestureClaimParticipant) view).getGestureClaimPolicy();
		}
		return GestureClaimParticipant.POLICY_DEFAULT;
	}

	public static boolean isDescendantOfExclusiveVertical(@Nullable View descendant, @Nullable View ancestorExclusive) {
		View cursor = descendant;
		while (cursor != null && cursor != ancestorExclusive) {
			if (getGestureClaimPolicy(cursor) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
				return true;
			}
			ViewParent parent = cursor.getParent();
			cursor = parent instanceof View ? (View) parent : null;
		}
		return false;
	}

	public static boolean containsExclusiveVerticalAt(@Nullable View root, float xInRoot, float yInRoot) {
		if (root == null || root.getVisibility() != View.VISIBLE) {
			return false;
		}
		if (getGestureClaimPolicy(root) == GestureClaimParticipant.POLICY_EXCLUSIVE_VERTICAL) {
			return true;
		}
		View hit = HitTestHelper.findHitTargetAt(root, xInRoot, yInRoot);
		return hit != null && isDescendantOfExclusiveVertical(hit, root);
	}

	public static boolean canAncestorContainerDrag(@Nullable View view, int direction) {
		if (view == null) {
			return false;
		}
		ViewParent cursor = view.getParent();
		while (cursor instanceof View) {
			View parentView = (View) cursor;
			if (parentView instanceof DragPriorityContainer
				&& ((DragPriorityContainer) parentView).canContainerDragInDirection(direction)) {
				return true;
			}
			cursor = parentView.getParent();
		}
		return false;
	}

	@Nullable
	public static View resolveActiveScrollable(@Nullable View view) {
		if (view instanceof ScrollableComposite) {
			return ((ScrollableComposite) view).getActiveScrollableView();
		}
		return null;
	}

	public static boolean canScrollVertically(@Nullable View view, int direction) {
		if (view == null) {
			return false;
		}
		if (view instanceof ScrollableComposite) {
			return ((ScrollableComposite) view).canCompositeScrollVertically(direction);
		}
		return view.canScrollVertically(direction);
	}

	public static boolean isContentFillViewport(@Nullable View view) {
		if (view == null) {
			return false;
		}
		if (view instanceof ScrollableComposite) {
			return ((ScrollableComposite) view).isCompositeContentFillViewport();
		}
		if (view instanceof ScrollingView) {
			ScrollingView scrollingView = (ScrollingView) view;
			return scrollingView.computeVerticalScrollRange() >= scrollingView.computeVerticalScrollExtent();
		}
		return view.canScrollVertically(-1) || view.canScrollVertically(1);
	}

	public static boolean scrollToTop(@Nullable View view, boolean animated) {
		if (view == null) {
			return false;
		}
		if (view instanceof ScrollableComposite) {
			((ScrollableComposite) view).scrollCompositeToTop(animated);
			return true;
		}
		if (view instanceof NestedScrollView) {
			NestedScrollView nestedScrollView = (NestedScrollView) view;
			if (animated) {
				nestedScrollView.smoothScrollTo(0, 0);
			} else {
				nestedScrollView.scrollTo(0, 0);
			}
			return true;
		}
		if (view instanceof ScrollView) {
			ScrollView scrollView = (ScrollView) view;
			if (animated) {
				scrollView.smoothScrollTo(0, 0);
			} else {
				scrollView.scrollTo(0, 0);
			}
			return true;
		}
		if (view instanceof ScrollingView) {
			int offset = ((ScrollingView) view).computeVerticalScrollOffset();
			if (offset != 0) {
				view.scrollBy(0, -offset);
			}
			return true;
		}
		view.scrollTo(0, 0);
		return true;
	}

	@Nullable
	public static ScrollableComposite findOutermostEnsureVisibleAncestor(
		@Nullable View targetView,
		@Nullable View stopAtAncestor
	) {
		if (targetView == null) {
			return null;
		}
		ScrollableComposite outermost = null;
		ViewParent parent = targetView.getParent();
		while (parent instanceof View && parent != stopAtAncestor) {
			View ancestor = (View) parent;
			if (ancestor instanceof ScrollableComposite) {
				outermost = (ScrollableComposite) ancestor;
			}
			parent = ancestor.getParent();
		}
		return outermost;
	}

	public static int ensureViewVisible(
		@Nullable ScrollableComposite container,
		@NonNull View targetView,
		int extraBottomPx
	) {
		if (container == null) {
			return 0;
		}
		return Math.max(0, container.ensureViewVisible(targetView, extraBottomPx));
	}
}
