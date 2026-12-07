package com.reactnative.share;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class ShareException extends Exception {

	@NonNull
	private final String code;

	ShareException(@NonNull String code, @NonNull String message) {
		super(message);
		this.code = code;
	}

	ShareException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
		super(message, cause);
		this.code = code;
	}

	@NonNull
	String getCode() {
		return code;
	}
}
