package com.reactnative.mediapicker;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

public class MediaPickerException extends Exception {
	private final String code;

	public MediaPickerException(@NonNull String code, @NonNull String message) {
		super(message);
		this.code = code;
	}

	public MediaPickerException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
		super(message, cause);
		this.code = code;
	}

	@NonNull
	public String getCode() {
		return code;
	}
}
