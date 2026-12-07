package com.reactnative.filesystem;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;

import java.util.HashMap;
import java.util.Map;

public class FileSystemPackage extends BaseReactPackage {

	@Nullable
	@Override
	public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext reactContext) {
		if (FileSystemModule.NAME.equals(name)) {
			return new FileSystemModule(reactContext);
		}
		return null;
	}

	@NonNull
	@Override
	public ReactModuleInfoProvider getReactModuleInfoProvider() {
		return () -> {
			Map<String, ReactModuleInfo> map = new HashMap<>();
			map.put(
				FileSystemModule.NAME,
				new ReactModuleInfo(
					FileSystemModule.NAME,
					FileSystemModule.class.getName(),
					false,
					false,
					false,
					true
				)
			);
			return map;
		};
	}
}
