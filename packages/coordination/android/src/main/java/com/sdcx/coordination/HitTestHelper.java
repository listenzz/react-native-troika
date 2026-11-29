package com.sdcx.coordination;

import android.graphics.Matrix;
import android.view.View;
import android.view.ViewGroup;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactPointerEventsView;

public final class HitTestHelper {
	private HitTestHelper() {
	}

	public static boolean mapPointToChild(
		@NonNull ViewGroup parent,
		@NonNull View child,
		float xInParent,
		float yInParent,
		@NonNull float[] outPoint
	) {
		float localX = xInParent + parent.getScrollX() - child.getLeft();
		float localY = yInParent + parent.getScrollY() - child.getTop();
		Matrix childMatrix = child.getMatrix();
		if (!childMatrix.isIdentity()) {
			Matrix inverse = new Matrix();
			if (!childMatrix.invert(inverse)) {
				return false;
			}
			outPoint[0] = localX;
			outPoint[1] = localY;
			inverse.mapPoints(outPoint);
			localX = outPoint[0];
			localY = outPoint[1];
		}
		outPoint[0] = localX;
		outPoint[1] = localY;
		return localX >= 0f && localX <= child.getWidth() && localY >= 0f && localY <= child.getHeight();
	}

	@Nullable
	public static View findHitTargetAt(@Nullable View root, float xInRoot, float yInRoot) {
		if (root == null || root.getVisibility() != View.VISIBLE) {
			return null;
		}
		if (xInRoot < 0f || xInRoot > root.getWidth() || yInRoot < 0f || yInRoot > root.getHeight()) {
			return null;
		}
		PointerEvents pointerEvents = root instanceof ReactPointerEventsView
			? ((ReactPointerEventsView) root).getPointerEvents()
			: PointerEvents.AUTO;
		if (pointerEvents == PointerEvents.NONE) {
			return null;
		}
		if (pointerEvents == PointerEvents.BOX_ONLY) {
			return root;
		}
		if (root instanceof ViewGroup) {
			ViewGroup group = (ViewGroup) root;
			float[] childPoint = new float[2];
			for (int index = group.getChildCount() - 1; index >= 0; index--) {
				View child = group.getChildAt(index);
				if (child.getVisibility() != View.VISIBLE) {
					continue;
				}
				if (mapPointToChild(group, child, xInRoot, yInRoot, childPoint)) {
					View hit = findHitTargetAt(child, childPoint[0], childPoint[1]);
					if (hit != null) {
						return hit;
					}
				}
			}
		}
		return pointerEvents == PointerEvents.BOX_NONE ? null : root;
	}
}
