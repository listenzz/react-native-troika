package com.reactnative.imagecrop;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;

import java.util.HashMap;
import java.util.Map;

public class ImageCropPackage extends BaseReactPackage {

	@Nullable
	@Override
	public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext reactContext) {
		if (ImageCropModule.NAME.equals(name)) {
			return new ImageCropModule(reactContext);
		}
		return null;
	}

	@NonNull
	@Override
	public ReactModuleInfoProvider getReactModuleInfoProvider() {
		return () -> {
			Map<String, ReactModuleInfo> map = new HashMap<>();
			map.put(
				ImageCropModule.NAME,
				new ReactModuleInfo(
					ImageCropModule.NAME,
					ImageCropModule.class.getName(),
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
