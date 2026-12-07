package com.reactnative.blur;

import android.os.Build;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.ReactApplicationContext;

import java.util.HashMap;
import java.util.Map;

public class BlurModule extends NativeBlurSpec {

	public static final String NAME = "RNBlur";

	public BlurModule(@NonNull ReactApplicationContext reactContext) {
		super(reactContext);
	}

	@NonNull
	@Override
	public String getName() {
		return NAME;
	}

	@Override
	protected Map<String, Object> getTypedExportedConstants() {
		Map<String, Object> constants = new HashMap<>();
		constants.put("isLiquidGlassSupported", false);
		constants.put("isNativeBlurSupported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S);
		return constants;
	}

	@Override
	public boolean isReduceTransparencyEnabled() {
		return false;
	}
}
