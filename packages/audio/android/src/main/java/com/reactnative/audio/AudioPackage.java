package com.reactnative.audio;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;

import java.util.HashMap;
import java.util.Map;

public class AudioPackage extends BaseReactPackage {

	@Nullable
	@Override
	public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext reactContext) {
		if (AudioModule.NAME.equals(name)) {
			return new AudioModule(reactContext);
		}
		return null;
	}

	@NonNull
	@Override
	public ReactModuleInfoProvider getReactModuleInfoProvider() {
		return () -> {
			Map<String, ReactModuleInfo> map = new HashMap<>();
			map.put(
				AudioModule.NAME,
				new ReactModuleInfo(
					AudioModule.NAME,
					AudioModule.class.getName(),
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
