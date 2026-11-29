package com.sdcx.coordination;

import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

public interface ScrollableComposite {
	@Nullable
	View getActiveScrollableView();

	boolean canCompositeScrollVertically(int direction);

	default boolean isCompositeContentFillViewport() {
		View active = getActiveScrollableView();
		return active != null && ScrollCoordination.isContentFillViewport(active);
	}

	void scrollCompositeToTop(boolean animated);

	int ensureViewVisible(@NonNull View targetView, int extraBottomPx);
}
