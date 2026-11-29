package com.sdcx.coordination;

import android.view.View;

import androidx.annotation.Nullable;

public final class KeyboardInsetPayload {
	public final float insetPx;
	public final float keyboardHeightPx;
	public final float extraHeightPx;
	@Nullable
	public final View focusView;
	public final boolean transitioning;

	public KeyboardInsetPayload(
		float insetPx,
		float keyboardHeightPx,
		float extraHeightPx,
		@Nullable View focusView,
		boolean transitioning
	) {
		this.insetPx = insetPx;
		this.keyboardHeightPx = keyboardHeightPx;
		this.extraHeightPx = extraHeightPx;
		this.focusView = focusView;
		this.transitioning = transitioning;
	}
}
