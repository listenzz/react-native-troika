package com.reactnative.audio;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class AudioException extends Exception {

	private final String code;

	AudioException(@NonNull String code, @NonNull String message) {
		super(message);
		this.code = code;
	}

	AudioException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
		super(message, cause);
		this.code = code;
	}

	@NonNull
	String getCode() {
		return code;
	}
}
