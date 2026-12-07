package com.reactnative.blur;

import android.graphics.Rect;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ColorPropConverter;
import com.facebook.react.bridge.DynamicFromObject;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.uimanager.BackgroundStyleApplicator;
import com.facebook.react.uimanager.LengthPercentage;
import com.facebook.react.uimanager.LengthPercentageType;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewGroupManager;
import com.facebook.react.uimanager.ViewManagerDelegate;
import com.facebook.react.uimanager.ViewProps;
import com.facebook.react.uimanager.style.BorderRadiusProp;
import com.facebook.react.uimanager.style.BorderStyle;
import com.facebook.react.uimanager.style.LogicalEdge;
import com.facebook.react.viewmanagers.SDCXBlurViewManagerDelegate;
import com.facebook.react.viewmanagers.SDCXBlurViewManagerInterface;
import com.facebook.yoga.YogaConstants;

public class BlurViewManager extends ViewGroupManager<BlurView>
	implements SDCXBlurViewManagerInterface<BlurView> {

	public static final String REACT_CLASS = "SDCXBlurView";

	private final SDCXBlurViewManagerDelegate<BlurView, BlurViewManager> mDelegate =
		new SDCXBlurViewManagerDelegate<BlurView, BlurViewManager>(this) {
			@Override
			public void setProperty(BlurView view, String propName, @Nullable Object value) {
				switch (propName) {
					case "accessible":
						view.setFocusable(Boolean.TRUE.equals(value));
						return;
					case ViewProps.OVERFLOW:
						view.setOverflow((String) value);
						return;
					case ViewProps.POINTER_EVENTS:
						view.setPointerEvents(PointerEvents.parsePointerEvents((String) value));
						return;
					case "hitSlop":
						applyHitSlop(view, value);
						return;
					case ViewProps.BORDER_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_RADIUS, value);
						return;
					case ViewProps.BORDER_TOP_LEFT_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_TOP_LEFT_RADIUS, value);
						return;
					case ViewProps.BORDER_TOP_RIGHT_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_TOP_RIGHT_RADIUS, value);
						return;
					case ViewProps.BORDER_BOTTOM_RIGHT_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_BOTTOM_RIGHT_RADIUS, value);
						return;
					case ViewProps.BORDER_BOTTOM_LEFT_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_BOTTOM_LEFT_RADIUS, value);
						return;
					case ViewProps.BORDER_TOP_START_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_TOP_START_RADIUS, value);
						return;
					case ViewProps.BORDER_TOP_END_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_TOP_END_RADIUS, value);
						return;
					case ViewProps.BORDER_BOTTOM_START_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_BOTTOM_START_RADIUS, value);
						return;
					case ViewProps.BORDER_BOTTOM_END_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_BOTTOM_END_RADIUS, value);
						return;
					case ViewProps.BORDER_START_START_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_START_START_RADIUS, value);
						return;
					case ViewProps.BORDER_START_END_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_START_END_RADIUS, value);
						return;
					case ViewProps.BORDER_END_START_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_END_START_RADIUS, value);
						return;
					case ViewProps.BORDER_END_END_RADIUS:
						applyBorderRadius(view, BorderRadiusProp.BORDER_END_END_RADIUS, value);
						return;
					case ViewProps.BORDER_WIDTH:
						applyBorderWidth(view, LogicalEdge.ALL, value);
						return;
					case ViewProps.BORDER_LEFT_WIDTH:
						applyBorderWidth(view, LogicalEdge.LEFT, value);
						return;
					case ViewProps.BORDER_RIGHT_WIDTH:
						applyBorderWidth(view, LogicalEdge.RIGHT, value);
						return;
					case ViewProps.BORDER_TOP_WIDTH:
						applyBorderWidth(view, LogicalEdge.TOP, value);
						return;
					case ViewProps.BORDER_BOTTOM_WIDTH:
						applyBorderWidth(view, LogicalEdge.BOTTOM, value);
						return;
					case ViewProps.BORDER_START_WIDTH:
						applyBorderWidth(view, LogicalEdge.START, value);
						return;
					case ViewProps.BORDER_END_WIDTH:
						applyBorderWidth(view, LogicalEdge.END, value);
						return;
					case ViewProps.BORDER_COLOR:
						applyBorderColor(view, LogicalEdge.ALL, value);
						return;
					case ViewProps.BORDER_LEFT_COLOR:
						applyBorderColor(view, LogicalEdge.LEFT, value);
						return;
					case ViewProps.BORDER_RIGHT_COLOR:
						applyBorderColor(view, LogicalEdge.RIGHT, value);
						return;
					case ViewProps.BORDER_TOP_COLOR:
						applyBorderColor(view, LogicalEdge.TOP, value);
						return;
					case ViewProps.BORDER_BOTTOM_COLOR:
						applyBorderColor(view, LogicalEdge.BOTTOM, value);
						return;
					case ViewProps.BORDER_START_COLOR:
						applyBorderColor(view, LogicalEdge.START, value);
						return;
					case ViewProps.BORDER_END_COLOR:
						applyBorderColor(view, LogicalEdge.END, value);
						return;
					case "borderStyle":
						BorderStyle parsedStyle = (value instanceof String)
							? BorderStyle.fromString((String) value)
							: null;
						BackgroundStyleApplicator.setBorderStyle(view, parsedStyle);
						return;
					default:
						super.setProperty(view, propName, value);
				}
			}
		};

	@Override
	protected ViewManagerDelegate<BlurView> getDelegate() {
		return mDelegate;
	}

	@NonNull
	@Override
	public String getName() {
		return REACT_CLASS;
	}

	@NonNull
	@Override
	protected BlurView createViewInstance(@NonNull ThemedReactContext reactContext) {
		return new BlurView(reactContext);
	}

	@Override
	public void onDropViewInstance(@NonNull BlurView view) {
		view.release();
		view.cleanUpAxOrderListener();
		super.onDropViewInstance(view);
	}

	@Override
	public void setBorderRadius(BlurView view, float borderRadius) {
		applyBorderRadiusFloat(view, BorderRadiusProp.BORDER_RADIUS, borderRadius);
	}

	@Override
	public void setBorderTopLeftRadius(BlurView view, float borderRadius) {
		applyBorderRadiusFloat(view, BorderRadiusProp.BORDER_TOP_LEFT_RADIUS, borderRadius);
	}

	@Override
	public void setBorderTopRightRadius(BlurView view, float borderRadius) {
		applyBorderRadiusFloat(view, BorderRadiusProp.BORDER_TOP_RIGHT_RADIUS, borderRadius);
	}

	@Override
	public void setBorderBottomLeftRadius(BlurView view, float borderRadius) {
		applyBorderRadiusFloat(view, BorderRadiusProp.BORDER_BOTTOM_LEFT_RADIUS, borderRadius);
	}

	@Override
	public void setBorderBottomRightRadius(BlurView view, float borderRadius) {
		applyBorderRadiusFloat(view, BorderRadiusProp.BORDER_BOTTOM_RIGHT_RADIUS, borderRadius);
	}

	// SDCXBlurViewManagerInterface

	@Override
	public void setEffect(BlurView view, @Nullable String value) {
		// Android renders both classic blur and glass fallback through BlurView's engine.
	}

	@Override
	public void setBlurType(BlurView view, @Nullable String value) {
		view.setBlurType(value);
	}

	@Override
	public void setIntensity(BlurView view, float value) {
		view.setIntensity(value);
	}

	@Override
	public void setOverlayColor(BlurView view, @Nullable Integer value) {
		view.setOverlayColor(value);
	}

	@Override
	public void setReducedTransparencyFallbackColor(BlurView view, @Nullable Integer value) {
		view.setReducedTransparencyFallbackColor(value);
	}

	@Override
	public void setEnabled(BlurView view, boolean value) {
		view.setBlurEnabled(value);
	}

	@Override
	public void setBlurMode(BlurView view, @Nullable String value) {
		view.setBlurMode(value);
	}

	@Override
	public void setBlurRadius(BlurView view, float value) {
		view.setBlurRadius(value);
	}

	@Override
	public void setDownsampleFactor(BlurView view, float value) {
		view.setDownsampleFactor(value);
	}

	@Override
	public void setSaturation(BlurView view, float value) {
		view.setSaturation(value);
	}

	@Override
	public void setBlurTargetId(BlurView view, @Nullable String value) {
		view.setBlurTargetId(value);
	}

	@Override
	public void setGlassStyle(BlurView view, @Nullable String value) {
		// iOS 26+ UIGlassEffectStyle; Android fallback style is resolved in GlassView.tsx.
	}

	@Override
	public void setInteractive(BlurView view, boolean value) {
		// iOS 26+ UIGlassEffect.interactive; no-op on Android.
	}

	@Override
	public void setTintColor(BlurView view, @Nullable Integer value) {
		// iOS 26+ UIGlassEffect.tintColor; Android fallback passes overlayColor from GlassView.tsx.
	}

	@Override
	public void update(BlurView view) {
		view.forceUpdate();
	}

	private static void applyBorderRadiusFloat(
		@NonNull BlurView view,
		@NonNull BorderRadiusProp property,
		float rawRadius
	) {
		LengthPercentage lp = YogaConstants.isUndefined(rawRadius)
			? null
			: new LengthPercentage(rawRadius, LengthPercentageType.POINT);
		BackgroundStyleApplicator.setBorderRadius(view, property, lp);
		view.invalidate();
	}

	private static void applyBorderRadius(
		@NonNull BlurView view,
		@NonNull BorderRadiusProp property,
		@Nullable Object value
	) {
		LengthPercentage lp = null;
		if (value instanceof Number) {
			float f = ((Number) value).floatValue();
			if (!YogaConstants.isUndefined(f)) {
				lp = new LengthPercentage(f, LengthPercentageType.POINT);
			}
		} else if (value != null) {
			lp = LengthPercentage.setFromDynamic(new DynamicFromObject(value), false);
		}
		BackgroundStyleApplicator.setBorderRadius(view, property, lp);
		view.invalidate();
	}

	private static void applyBorderWidth(
		@NonNull BlurView view,
		@NonNull LogicalEdge edge,
		@Nullable Object value
	) {
		Float width = (value instanceof Number) ? ((Number) value).floatValue() : null;
		BackgroundStyleApplicator.setBorderWidth(view, edge, width);
		view.invalidate();
	}

	private static void applyBorderColor(
		@NonNull BlurView view,
		@NonNull LogicalEdge edge,
		@Nullable Object value
	) {
		Integer color = (value == null) ? null : ColorPropConverter.getColor(value, view.getContext());
		BackgroundStyleApplicator.setBorderColor(view, edge, color);
		view.invalidate();
	}

	private static void applyHitSlop(@NonNull BlurView view, @Nullable Object value) {
		if (value == null) {
			view.setHitSlopRect(null);
			return;
		}
		if (value instanceof Number) {
			int px = (int) PixelUtil.toPixelFromDIP(((Number) value).floatValue());
			view.setHitSlopRect(new Rect(px, px, px, px));
		} else if (value instanceof ReadableMap) {
			ReadableMap map = (ReadableMap) value;
			int left = readHitSlopEdgePx(map, "left");
			int top = readHitSlopEdgePx(map, "top");
			int right = readHitSlopEdgePx(map, "right");
			int bottom = readHitSlopEdgePx(map, "bottom");
			view.setHitSlopRect(new Rect(left, top, right, bottom));
		}
	}

	private static int readHitSlopEdgePx(@NonNull ReadableMap map, @NonNull String key) {
		if (!map.hasKey(key) || map.isNull(key)) {
			return 0;
		}
		return (int) PixelUtil.toPixelFromDIP((float) map.getDouble(key));
	}
}
