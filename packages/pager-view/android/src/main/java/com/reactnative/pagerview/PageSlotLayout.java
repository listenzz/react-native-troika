package com.reactnative.pagerview;

import android.content.Context;
import android.view.View;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

/**
 * Lightweight native slot hosting a single Fabric-managed page child at (0, 0, W, H).
 * Using View.NO_ID keeps React Native's TouchTargetHelper resolving coordinates transparently
 * through PagerView.scrollX/Y and slot.left/top without Fabric layout commits overwriting slot positions.
 */
final class PageSlotLayout extends FrameLayout {

	PageSlotLayout(@NonNull Context context) {
		super(context);
		setId(View.NO_ID);
		setClipChildren(false);
		setClipToPadding(false);
	}

	@Nullable
	View getPageChild() {
		return getChildCount() > 0 ? getChildAt(0) : null;
	}

	@Override
	protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
		// Fabric owns the direct React child's layout at (0, 0, W, H) via StyleSheet.absoluteFill.
	}
}
