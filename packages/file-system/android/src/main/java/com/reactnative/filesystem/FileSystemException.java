package com.reactnative.filesystem;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class FileSystemException extends Exception {

	@NonNull
	private final String code;

	FileSystemException(@NonNull String code, @NonNull String message) {
		super(message);
		this.code = code;
	}

	FileSystemException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
		super(message, cause);
		this.code = code;
	}

	@NonNull
	String getCode() {
		return code;
	}
}
