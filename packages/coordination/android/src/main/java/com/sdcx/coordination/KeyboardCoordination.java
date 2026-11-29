package com.sdcx.coordination;

import android.view.View;
import android.view.ViewParent;

import androidx.annotation.Nullable;

public final class KeyboardCoordination {
	private KeyboardCoordination() {
	}

	@Nullable
	public static View findDelegatedHost(@Nullable View focusView, @Nullable View stopAtAncestor) {
		View cursor = focusView;
		while (cursor != null && cursor != stopAtAncestor) {
			if (cursor instanceof KeyboardInsetHost && ((KeyboardInsetHost) cursor).acceptsKeyboardInset()) {
				return cursor;
			}
			ViewParent parent = cursor.getParent();
			cursor = parent instanceof View ? (View) parent : null;
		}
		return null;
	}

	public static double getAccumulatedSettledVerticalOffsetDelta(
		@Nullable View focusView,
		@Nullable View stopAtAncestor
	) {
		double totalDelta = 0.0;
		View cursor = focusView;
		while (cursor != null && cursor != stopAtAncestor) {
			if (cursor instanceof KeyboardInsetHost) {
				totalDelta += ((KeyboardInsetHost) cursor).getSettledVerticalOffsetDelta();
			}
			ViewParent parent = cursor.getParent();
			cursor = parent instanceof View ? (View) parent : null;
		}
		return totalDelta;
	}

	public static void applyKeyboardInset(
		@Nullable View host,
		float insetPx,
		float keyboardHeightPx,
		float extraHeightPx,
		@Nullable View focusView,
		boolean transitioning
	) {
		if (host instanceof KeyboardInsetHost) {
			KeyboardInsetPayload payload = new KeyboardInsetPayload(
				insetPx,
				keyboardHeightPx,
				extraHeightPx,
				focusView,
				transitioning
			);
			((KeyboardInsetHost) host).applyKeyboardInset(payload);
		}
	}
}
