package com.reactnative.overlay;

import android.util.DisplayMetrics;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.PixelUtil;

final class OverlayMetrics {

	static final OverlayMetrics ZERO = new OverlayMetrics(0, 0, 0, 0, 0, 0, 0, 0);

	final double frameX;
	final double frameY;
	final double frameWidth;
	final double frameHeight;
	final double insetTop;
	final double insetRight;
	final double insetBottom;
	final double insetLeft;

	OverlayMetrics(
		double frameX,
		double frameY,
		double frameWidth,
		double frameHeight,
		double insetTop,
		double insetRight,
		double insetBottom,
		double insetLeft
	) {
		this.frameX = frameX;
		this.frameY = frameY;
		this.frameWidth = frameWidth;
		this.frameHeight = frameHeight;
		this.insetTop = insetTop;
		this.insetRight = insetRight;
		this.insetBottom = insetBottom;
		this.insetLeft = insetLeft;
	}

	@NonNull
	static OverlayMetrics fromView(@NonNull View view, @Nullable WindowInsetsCompat providedInsets) {
		int widthPx = view.getWidth();
		int heightPx = view.getHeight();
		if (widthPx <= 0 || heightPx <= 0) {
			View root = view.getRootView();
			if (root != null && root.getWidth() > 0 && root.getHeight() > 0) {
				widthPx = root.getWidth();
				heightPx = root.getHeight();
			} else {
				DisplayMetrics dm = view.getResources().getDisplayMetrics();
				widthPx = dm.widthPixels;
				heightPx = dm.heightPixels;
			}
		}

		WindowInsetsCompat windowInsets = providedInsets != null
			? providedInsets
			: ViewCompat.getRootWindowInsets(view);
		if (windowInsets == null && view.getRootView() != null) {
			windowInsets = ViewCompat.getRootWindowInsets(view.getRootView());
		}

		double top = 0;
		double right = 0;
		double bottom = 0;
		double left = 0;

		if (windowInsets != null) {
			int mask = WindowInsetsCompat.Type.statusBars()
				| WindowInsetsCompat.Type.navigationBars()
				| WindowInsetsCompat.Type.displayCutout()
				| WindowInsetsCompat.Type.captionBar();
			Insets safe = windowInsets.getInsets(mask);
			top = toDip(safe.top);
			right = toDip(safe.right);
			bottom = toDip(safe.bottom);
			left = toDip(safe.left);
		}

		return new OverlayMetrics(
			0,
			0,
			toDip(widthPx),
			toDip(heightPx),
			top,
			right,
			bottom,
			left
		);
	}

	private static double toDip(int px) {
		if (px <= 0) {
			return 0;
		}
		return PixelUtil.toDIPFromPixel(px);
	}

	@NonNull
	WritableMap toEventMap() {
		WritableMap map = Arguments.createMap();
		map.putDouble("frameX", frameX);
		map.putDouble("frameY", frameY);
		map.putDouble("frameWidth", frameWidth);
		map.putDouble("frameHeight", frameHeight);
		map.putDouble("insetTop", insetTop);
		map.putDouble("insetRight", insetRight);
		map.putDouble("insetBottom", insetBottom);
		map.putDouble("insetLeft", insetLeft);
		return map;
	}

	@NonNull
	WritableMap toInsetsMap() {
		WritableMap map = Arguments.createMap();
		map.putDouble("top", insetTop);
		map.putDouble("right", insetRight);
		map.putDouble("bottom", insetBottom);
		map.putDouble("left", insetLeft);
		return map;
	}

	@NonNull
	WritableMap toFrameMap() {
		WritableMap map = Arguments.createMap();
		map.putDouble("x", frameX);
		map.putDouble("y", frameY);
		map.putDouble("width", frameWidth);
		map.putDouble("height", frameHeight);
		return map;
	}

	@Override
	public boolean equals(@Nullable Object o) {
		if (this == o) {
			return true;
		}
		if (!(o instanceof OverlayMetrics)) {
			return false;
		}
		OverlayMetrics that = (OverlayMetrics) o;
		return Double.compare(that.frameX, frameX) == 0
			&& Double.compare(that.frameY, frameY) == 0
			&& Double.compare(that.frameWidth, frameWidth) == 0
			&& Double.compare(that.frameHeight, frameHeight) == 0
			&& Double.compare(that.insetTop, insetTop) == 0
			&& Double.compare(that.insetRight, insetRight) == 0
			&& Double.compare(that.insetBottom, insetBottom) == 0
			&& Double.compare(that.insetLeft, insetLeft) == 0;
	}

	@Override
	public int hashCode() {
		int result = Double.hashCode(frameX);
		result = 31 * result + Double.hashCode(frameY);
		result = 31 * result + Double.hashCode(frameWidth);
		result = 31 * result + Double.hashCode(frameHeight);
		result = 31 * result + Double.hashCode(insetTop);
		result = 31 * result + Double.hashCode(insetRight);
		result = 31 * result + Double.hashCode(insetBottom);
		result = 31 * result + Double.hashCode(insetLeft);
		return result;
	}
}
