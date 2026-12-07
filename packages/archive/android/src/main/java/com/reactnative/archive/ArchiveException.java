package com.reactnative.archive;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class ArchiveException extends Exception {

	private final String code;

	ArchiveException(@NonNull String code, @NonNull String message) {
		super(message);
		this.code = code;
	}

	ArchiveException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
		super(message, cause);
		this.code = code;
	}

	@NonNull
	String getCode() {
		return code;
	}
}
