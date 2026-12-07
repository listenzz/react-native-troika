package com.reactnative.blur;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class BlurCaptureGuard {

	@Nullable
	private static BlurView sCapturingView = null;

	private BlurCaptureGuard() {}

	static boolean beginCapture(@NonNull BlurView view) {
		if (sCapturingView != null) {
			return false;
		}
		sCapturingView = view;
		return true;
	}

	static void endCapture(@NonNull BlurView view) {
		if (sCapturingView == view) {
			sCapturingView = null;
		}
	}

	static boolean isSelfCapturing(@NonNull BlurView view) {
		return sCapturingView == view;
	}

	static boolean isAnyCapturing() {
		return sCapturingView != null;
	}
}
