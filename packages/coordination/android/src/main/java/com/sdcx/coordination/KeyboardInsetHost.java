package com.sdcx.coordination;

import androidx.annotation.NonNull;

public interface KeyboardInsetHost {
	boolean acceptsKeyboardInset();

	double getSettledVerticalOffsetDelta();

	void applyKeyboardInset(@NonNull KeyboardInsetPayload payload);
}
