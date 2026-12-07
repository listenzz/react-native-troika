import type React from 'react';
import type { ColorValue, View, ViewProps } from 'react-native';

/**
 * Visual material preset supported on both iOS (`UIBlurEffectStyle`) and Android
 * (calibrated `RenderNode` + `RenderEffect` presets).
 *
 * - Adaptive (follows system Light/Dark): `'systemUltraThinMaterial'`, `'systemThinMaterial'`,
 *   `'systemMaterial'`, `'systemThickMaterial'`, `'systemChromeMaterial'`, `'regular'`, `'prominent'`
 * - Fixed Light: `'light'`, `'extraLight'`, `'ultraThinLight'`, `'thinLight'`, `'materialLight'`,
 *   `'thickLight'`, `'chromeLight'`
 * - Fixed Dark: `'dark'`, `'ultraThinDark'`, `'thinDark'`, `'materialDark'`, `'thickDark'`, `'chromeDark'`
 */
export type BlurType =
	| 'systemUltraThinMaterial'
	| 'systemThinMaterial'
	| 'systemMaterial'
	| 'systemThickMaterial'
	| 'systemChromeMaterial'
	| 'regular'
	| 'prominent'
	| 'light'
	| 'extraLight'
	| 'ultraThinLight'
	| 'thinLight'
	| 'materialLight'
	| 'thickLight'
	| 'chromeLight'
	| 'dark'
	| 'ultraThinDark'
	| 'thinDark'
	| 'materialDark'
	| 'thickDark'
	| 'chromeDark';

export type BlurMode = 'realtime' | 'static';

export type GlassStyle = 'regular' | 'clear';

export interface BlurCapabilities {
	/** Whether native iOS 26+ Liquid Glass (`UIGlassEffect`) is available at runtime. */
	isLiquidGlassSupported: boolean;
	/** Whether real-time hardware backdrop blur is available (iOS always; Android API 31+). */
	isNativeBlurSupported: boolean;
	/** Whether the system Reduce Transparency accessibility preference is currently enabled. */
	isReduceTransparencyEnabled: boolean;
}

export interface BlurViewRef {
	/** Manually refresh the captured backdrop (primarily for Android `blurMode="static"`). */
	update: () => void;
}

export type GlassContainerViewRef = React.ComponentRef<typeof View>;

export interface BlurViewProps extends ViewProps {
	/**
	 * Visual material preset. Adaptive presets (`system*Material`, `regular`, `prominent`)
	 * automatically follow the system Light/Dark appearance on both iOS and Android.
	 * Defaults to `'systemMaterial'`.
	 */
	blurType?: BlurType;
	/**
	 * Blur intensity in `[0, 100]`.
	 * - `0`: no blur (transparent, skips blur work).
	 * - `100`: full native material blur (zero animator overhead on iOS).
	 * Defaults to `100`.
	 */
	intensity?: number;
	/**
	 * Optional custom tint/scrim color composited above the blurred material layer and below children.
	 * Avoid setting an opaque `style.backgroundColor`, which paints behind the blur layer.
	 */
	overlayColor?: ColorValue;
	/**
	 * Explicit solid/translucent fallback color replacing the default material fallback when iOS
	 * Reduce Transparency is active, on Android API < 31, or on non-hardware software canvases.
	 */
	reducedTransparencyFallbackColor?: ColorValue;
	/**
	 * Enables or disables the blur effect without unmounting children.
	 * Defaults to `true`.
	 */
	enabled?: boolean;
	/**
	 * Android backdrop update strategy:
	 * - `'realtime'`: updates continuously as underlying content moves or scrolls.
	 * - `'static'`: captures once on layout/prop change or when `ref.update()` is called.
	 * Defaults to `'realtime'`.
	 */
	blurMode?: BlurMode;
	/**
	 * Android optional override for the maximum blur radius in dp (`0` = automatic preset radius;
	 * values in `(0, 100]` override the preset's calibrated base radius). Defaults to `0`.
	 */
	blurRadius?: number;
	/**
	 * Android offscreen `RenderNode` downsampling factor (`1`–`16`). Defaults to `4`.
	 */
	downsampleFactor?: number;
	/**
	 * Android API 31+ color saturation multiplier chained into `RenderEffect` to match
	 * iOS frosted vibrancy (`1.0` = neutral, clamped to `[0, 3]`). Defaults to `1.25`.
	 */
	saturation?: number;
	/**
	 * Android optional `nativeID` of a specific background view to capture instead of
	 * the default window content root. Useful for isolating z-order or optimizing cost.
	 */
	blurTargetId?: string;
}

export interface GlassViewProps extends ViewProps {
	/**
	 * iOS 26+ `UIGlassEffectStyle`. Defaults to `'regular'`.
	 */
	glassStyle?: GlassStyle;
	/**
	 * Enables native iOS 26+ interactive press glow and spring glass feedback.
	 * Defaults to `false`.
	 */
	interactive?: boolean;
	/**
	 * Tint color applied to `UIGlassEffect.tintColor` on iOS 26+, and used as the
	 * default tint scrim on fallback platforms unless `fallbackOverlayColor` is provided.
	 */
	tintColor?: ColorValue;
	/**
	 * Enables or disables the glass/blur effect without unmounting children.
	 * Defaults to `true`.
	 */
	enabled?: boolean;
	/**
	 * Fallback `blurType` on iOS < 26 and Android.
	 * Defaults to `'systemThinMaterial'` for `'regular'` and `'systemUltraThinMaterial'` for `'clear'`.
	 */
	fallbackBlurType?: BlurType;
	/**
	 * Fallback `intensity` (`0`–`100`) on iOS < 26 and Android.
	 * Defaults to `88` for `'regular'` and `65` for `'clear'`.
	 */
	fallbackIntensity?: number;
	/**
	 * Fallback `overlayColor` on iOS < 26, Android, and iOS 26+ Reduce Transparency.
	 * Defaults to `tintColor`.
	 */
	fallbackOverlayColor?: ColorValue;
	/**
	 * Explicit solid/translucent fallback color when Reduce Transparency is enabled or on Android API < 31.
	 */
	reducedTransparencyFallbackColor?: ColorValue;
	/** Android backdrop update mode passed through to the fallback blur engine. */
	blurMode?: BlurMode;
	/** Android optional `downsampleFactor` (`1`–`16`) passed through to the fallback blur engine. */
	downsampleFactor?: number;
	/** Android optional `blurTargetId` passed through to the fallback blur engine. */
	blurTargetId?: string;
}

export interface GlassContainerViewProps extends ViewProps {
	/**
	 * Distance in points at which nested `<GlassView>` elements begin to merge on iOS 26+
	 * (`UIGlassContainerEffect.spacing`). Defaults to `0`.
	 */
	spacing?: number;
}
