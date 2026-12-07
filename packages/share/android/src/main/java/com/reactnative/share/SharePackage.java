package com.reactnative.share;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;

import java.util.HashMap;
import java.util.Map;

public class SharePackage extends BaseReactPackage {

	@Nullable
	@Override
	public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext reactContext) {
		if (ShareModule.NAME.equals(name)) {
			return new ShareModule(reactContext);
		}
		return null;
	}

	@NonNull
	@Override
	public ReactModuleInfoProvider getReactModuleInfoProvider() {
		return () -> {
			Map<String, ReactModuleInfo> map = new HashMap<>();
			map.put(
				ShareModule.NAME,
				new ReactModuleInfo(
					ShareModule.NAME,
					ShareModule.class.getName(),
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
