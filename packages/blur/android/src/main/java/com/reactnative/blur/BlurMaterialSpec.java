package com.reactnative.blur;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;

import androidx.annotation.ColorInt;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

final class BlurMaterialSpec {

	enum AppearanceMode {
		ADAPTIVE,
		FORCE_LIGHT,
		FORCE_DARK
	}

	final float baseRadiusDp;
	@ColorInt final int lightOverlayColor;
	@ColorInt final int darkOverlayColor;
	@ColorInt final int lightFallbackColor;
	@ColorInt final int darkFallbackColor;
	@NonNull final AppearanceMode appearanceMode;

	private BlurMaterialSpec(
		float baseRadiusDp,
		@ColorInt int lightOverlayColor,
		@ColorInt int darkOverlayColor,
		@ColorInt int lightFallbackColor,
		@ColorInt int darkFallbackColor,
		@NonNull AppearanceMode appearanceMode
	) {
		this.baseRadiusDp = baseRadiusDp;
		this.lightOverlayColor = lightOverlayColor;
		this.darkOverlayColor = darkOverlayColor;
		this.lightFallbackColor = lightFallbackColor;
		this.darkFallbackColor = darkFallbackColor;
		this.appearanceMode = appearanceMode;
	}

	boolean isDark(@NonNull Context context) {
		if (appearanceMode == AppearanceMode.FORCE_DARK) {
			return true;
		}
		if (appearanceMode == AppearanceMode.FORCE_LIGHT) {
			return false;
		}
		int nightMode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
		return nightMode == Configuration.UI_MODE_NIGHT_YES;
	}

	@ColorInt
	int resolveOverlayColor(@NonNull Context context) {
		return isDark(context) ? darkOverlayColor : lightOverlayColor;
	}

	@ColorInt
	int resolveFallbackColor(@NonNull Context context) {
		return isDark(context) ? darkFallbackColor : lightFallbackColor;
	}

	@ColorInt
	static int scaleAlpha(@ColorInt int color, float factor) {
		float clamped = Math.max(0f, Math.min(1f, factor));
		int alpha = Math.round(Color.alpha(color) * clamped);
		return Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color));
	}

	@NonNull
	static BlurMaterialSpec fromBlurType(@Nullable String blurType) {
		if (blurType == null || blurType.isEmpty()) {
			return SYSTEM_MATERIAL;
		}
		switch (blurType) {
			case "systemUltraThinMaterial":
				return SYSTEM_ULTRA_THIN;
			case "systemThinMaterial":
				return SYSTEM_THIN;
			case "systemMaterial":
			case "regular":
				return SYSTEM_MATERIAL;
			case "systemThickMaterial":
			case "prominent":
				return SYSTEM_THICK;
			case "systemChromeMaterial":
				return SYSTEM_CHROME;
			case "light":
				return LIGHT;
			case "extraLight":
				return EXTRA_LIGHT;
			case "dark":
				return DARK;
			case "ultraThinLight":
				return ULTRA_THIN_LIGHT;
			case "thinLight":
				return THIN_LIGHT;
			case "materialLight":
				return MATERIAL_LIGHT;
			case "thickLight":
				return THICK_LIGHT;
			case "chromeLight":
				return CHROME_LIGHT;
			case "ultraThinDark":
				return ULTRA_THIN_DARK;
			case "thinDark":
				return THIN_DARK;
			case "materialDark":
				return MATERIAL_DARK;
			case "thickDark":
				return THICK_DARK;
			case "chromeDark":
				return CHROME_DARK;
			default:
				return SYSTEM_MATERIAL;
		}
	}

	private static final BlurMaterialSpec SYSTEM_ULTRA_THIN = new BlurMaterialSpec(
		12f, 0x3DFFFFFF, 0x451C1C1E, 0xCCFAFAFC, 0xCC1C1C1E, AppearanceMode.ADAPTIVE
	);
	private static final BlurMaterialSpec SYSTEM_THIN = new BlurMaterialSpec(
		18f, 0x5CFFFFFF, 0x6B1C1C1E, 0xD9F7F7F9, 0xD91C1C1E, AppearanceMode.ADAPTIVE
	);
	private static final BlurMaterialSpec SYSTEM_MATERIAL = new BlurMaterialSpec(
		24f, 0x7AF7F7F9, 0x8C1C1C1E, 0xE6F5F5F7, 0xE61C1C1E, AppearanceMode.ADAPTIVE
	);
	private static final BlurMaterialSpec SYSTEM_THICK = new BlurMaterialSpec(
		32f, 0xA8F5F5F7, 0xB318181B, 0xF2F4F4F6, 0xF218181B, AppearanceMode.ADAPTIVE
	);
	private static final BlurMaterialSpec SYSTEM_CHROME = new BlurMaterialSpec(
		22f, 0xB5FFFFFF, 0xB8141416, 0xF2FAFAFC, 0xF2141416, AppearanceMode.ADAPTIVE
	);

	private static final BlurMaterialSpec LIGHT = new BlurMaterialSpec(
		22f, 0x6EFFFFFF, 0x6EFFFFFF, 0xE6F6F6F8, 0xE6F6F6F8, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec EXTRA_LIGHT = new BlurMaterialSpec(
		24f, 0xA3FFFFFF, 0xA3FFFFFF, 0xF2FAFAFC, 0xF2FAFAFC, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec DARK = new BlurMaterialSpec(
		22f, 0x8A18181B, 0x8A18181B, 0xE618181B, 0xE618181B, AppearanceMode.FORCE_DARK
	);

	private static final BlurMaterialSpec ULTRA_THIN_LIGHT = new BlurMaterialSpec(
		12f, 0x3DFFFFFF, 0x3DFFFFFF, 0xCCFAFAFC, 0xCCFAFAFC, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec THIN_LIGHT = new BlurMaterialSpec(
		18f, 0x5CFFFFFF, 0x5CFFFFFF, 0xD9F7F7F9, 0xD9F7F7F9, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec MATERIAL_LIGHT = new BlurMaterialSpec(
		24f, 0x7AF7F7F9, 0x7AF7F7F9, 0xE6F5F5F7, 0xE6F5F5F7, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec THICK_LIGHT = new BlurMaterialSpec(
		32f, 0xA8F5F5F7, 0xA8F5F5F7, 0xF2F4F4F6, 0xF2F4F4F6, AppearanceMode.FORCE_LIGHT
	);
	private static final BlurMaterialSpec CHROME_LIGHT = new BlurMaterialSpec(
		22f, 0xB5FFFFFF, 0xB5FFFFFF, 0xF2FAFAFC, 0xF2FAFAFC, AppearanceMode.FORCE_LIGHT
	);

	private static final BlurMaterialSpec ULTRA_THIN_DARK = new BlurMaterialSpec(
		12f, 0x451C1C1E, 0x451C1C1E, 0xCC1C1C1E, 0xCC1C1C1E, AppearanceMode.FORCE_DARK
	);
	private static final BlurMaterialSpec THIN_DARK = new BlurMaterialSpec(
		18f, 0x6B1C1C1E, 0x6B1C1C1E, 0xD91C1C1E, 0xD91C1C1E, AppearanceMode.FORCE_DARK
	);
	private static final BlurMaterialSpec MATERIAL_DARK = new BlurMaterialSpec(
		24f, 0x8C1C1C1E, 0x8C1C1C1E, 0xE61C1C1E, 0xE61C1C1E, AppearanceMode.FORCE_DARK
	);
	private static final BlurMaterialSpec THICK_DARK = new BlurMaterialSpec(
		32f, 0xB318181B, 0xB318181B, 0xF218181B, 0xF218181B, AppearanceMode.FORCE_DARK
	);
	private static final BlurMaterialSpec CHROME_DARK = new BlurMaterialSpec(
		22f, 0xB8141416, 0xB8141416, 0xF2141416, 0xF2141416, AppearanceMode.FORCE_DARK
	);
}
