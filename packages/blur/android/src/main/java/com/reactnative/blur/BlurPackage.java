package com.reactnative.blur;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import com.facebook.react.uimanager.ViewManager;

import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class BlurPackage extends BaseReactPackage {

	@Nullable
	@Override
	public NativeModule getModule(@NonNull String name, @NonNull ReactApplicationContext reactContext) {
		if (BlurModule.NAME.equals(name)) {
			return new BlurModule(reactContext);
		}
		return null;
	}

	@NonNull
	@Override
	public ReactModuleInfoProvider getReactModuleInfoProvider() {
		return () -> {
			Map<String, ReactModuleInfo> map = new HashMap<>();
			map.put(
				BlurModule.NAME,
				new ReactModuleInfo(
					BlurModule.NAME,
					BlurModule.class.getName(),
					false,
					false,
					false,
					true
				)
			);
			return map;
		};
	}

	@NonNull
	@Override
	public List<ViewManager> createViewManagers(@NonNull ReactApplicationContext reactContext) {
		return Collections.singletonList(new BlurViewManager());
	}
}
