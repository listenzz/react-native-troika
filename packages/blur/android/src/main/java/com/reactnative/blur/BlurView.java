package com.reactnative.blur;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.ViewTreeObserver;

import androidx.annotation.ColorInt;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.R;
import com.facebook.react.uimanager.BackgroundStyleApplicator;
import com.facebook.react.views.view.ReactViewGroup;

import java.lang.ref.WeakReference;

public class BlurView extends ReactViewGroup {

	private static final float MAX_BLUR_RADIUS_DP = 100f;

	@Nullable
	private final RenderNodeBlurEngine mEngine;
	private final Paint mOverlayPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
	private final Rect mVisibleRect = new Rect();

	// Props state
	@NonNull
	private BlurMaterialSpec mMaterialSpec = BlurMaterialSpec.fromBlurType("systemMaterial");
	private float mIntensity = 100f;
	@Nullable
	@ColorInt
	private Integer mOverlayColor = null;
	@Nullable
	@ColorInt
	private Integer mReducedTransparencyFallbackColor = null;
	private boolean mEnabled = true;
	private boolean mStaticMode = false;
	private float mBlurRadiusOverrideDp = 0f;
	private float mDownsampleFactor = 4f;
	private float mSaturation = 1.25f;
	@Nullable
	private String mBlurTargetId = null;

	// Runtime capture state
	@Nullable
	private WeakReference<View> mCachedTargetView = null;
	@Nullable
	private ViewTreeObserver mObservedTree = null;
	private boolean mPreDrawRegistered = false;
	private boolean mStaticDirty = true;
	private boolean mHasCapturedOnce = false;
	private boolean mHasDrawnHardwareBlur = false;
	private boolean mReleased = false;
	private int mLastCapturedWidth = 0;
	private int mLastCapturedHeight = 0;
	private int mLastNightMode;

	private final ViewTreeObserver.OnPreDrawListener mPreDrawListener = () -> {
		onPreDrawFrame();
		return true;
	};

	public BlurView(@NonNull Context context) {
		super(context);
		setWillNotDraw(false);
		mLastNightMode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
			mEngine = new RenderNodeBlurEngine();
		} else {
			mEngine = null;
		}
	}

	public void setBlurType(@Nullable String blurType) {
		BlurMaterialSpec next = BlurMaterialSpec.fromBlurType(blurType);
		if (next != mMaterialSpec) {
			mMaterialSpec = next;
			markBlurDirty();
		}
	}

	public void setIntensity(float intensity) {
		float finite = Float.isFinite(intensity) ? intensity : 100f;
		float clamped = Math.max(0f, Math.min(100f, finite));
		if (Math.abs(clamped - mIntensity) > 1e-4f) {
			mIntensity = clamped;
			if (mIntensity <= 0.5f) {
				clearCaptureCache();
			}
			markBlurDirty();
		}
	}

	public void setOverlayColor(@Nullable @ColorInt Integer overlayColor) {
		if (!equalsNullable(mOverlayColor, overlayColor)) {
			mOverlayColor = overlayColor;
			invalidate();
		}
	}

	public void setReducedTransparencyFallbackColor(@Nullable @ColorInt Integer fallbackColor) {
		if (!equalsNullable(mReducedTransparencyFallbackColor, fallbackColor)) {
			mReducedTransparencyFallbackColor = fallbackColor;
			invalidate();
		}
	}

	public void setBlurEnabled(boolean enabled) {
		if (mEnabled != enabled) {
			mEnabled = enabled;
			if (!enabled) {
				clearCaptureCache();
			}
			markBlurDirty();
		}
	}

	public void setBlurMode(@Nullable String blurMode) {
		boolean nextStatic = "static".equals(blurMode);
		if (mStaticMode != nextStatic) {
			mStaticMode = nextStatic;
			markBlurDirty();
		}
	}

	public void setBlurRadius(float blurRadius) {
		float finite = Float.isFinite(blurRadius) ? blurRadius : 0f;
		float clamped = Math.max(0f, Math.min(MAX_BLUR_RADIUS_DP, finite));
		if (Math.abs(clamped - mBlurRadiusOverrideDp) > 1e-4f) {
			mBlurRadiusOverrideDp = clamped;
			markBlurDirty();
		}
	}

	public void setDownsampleFactor(float downsampleFactor) {
		float finite = Float.isFinite(downsampleFactor) ? downsampleFactor : 4f;
		float clamped = Math.max(1f, Math.min(16f, finite));
		if (Math.abs(clamped - mDownsampleFactor) > 1e-4f) {
			mDownsampleFactor = clamped;
			markBlurDirty();
		}
	}

	public void setSaturation(float saturation) {
		float finite = Float.isFinite(saturation) ? saturation : 1.25f;
		float clamped = Math.max(0f, Math.min(3f, finite));
		if (Math.abs(clamped - mSaturation) > 1e-4f) {
			mSaturation = clamped;
			markBlurDirty();
		}
	}

	public void setBlurTargetId(@Nullable String blurTargetId) {
		String normalized = (blurTargetId == null || blurTargetId.isEmpty()) ? null : blurTargetId;
		if (!equalsNullable(mBlurTargetId, normalized)) {
			mBlurTargetId = normalized;
			mCachedTargetView = null;
			markBlurDirty();
		}
	}

	public void forceUpdate() {
		mHasDrawnHardwareBlur = false;
		markBlurDirty();
	}

	public void release() {
		mReleased = true;
		unregisterPreDrawListener();
		mCachedTargetView = null;
		mHasDrawnHardwareBlur = false;
		mHasCapturedOnce = false;
		mStaticDirty = true;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && mEngine != null) {
			mEngine.release();
		}
	}

	private void clearCaptureCache() {
		mHasDrawnHardwareBlur = false;
		mHasCapturedOnce = false;
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && mEngine != null) {
			mEngine.discardDisplayList();
		}
	}

	private void markBlurDirty() {
		mStaticDirty = true;
		updatePreDrawRegistration();
		invalidate();
	}

	@Override
	protected void onAttachedToWindow() {
		super.onAttachedToWindow();
		mReleased = false;
		mCachedTargetView = null;
		mHasDrawnHardwareBlur = false;
		mHasCapturedOnce = false;
		markBlurDirty();
	}

	@Override
	protected void onDetachedFromWindow() {
		unregisterPreDrawListener();
		mCachedTargetView = null;
		clearCaptureCache();
		mStaticDirty = true;
		super.onDetachedFromWindow();
	}

	@Override
	protected void onSizeChanged(int w, int h, int oldw, int oldh) {
		super.onSizeChanged(w, h, oldw, oldh);
		if (w != oldw || h != oldh) {
			mHasDrawnHardwareBlur = false;
			markBlurDirty();
		}
	}

	@Override
	protected void onConfigurationChanged(Configuration newConfig) {
		super.onConfigurationChanged(newConfig);
		int nightMode = newConfig.uiMode & Configuration.UI_MODE_NIGHT_MASK;
		if (nightMode != mLastNightMode) {
			mLastNightMode = nightMode;
			markBlurDirty();
		}
	}

	private boolean shouldObservePreDraw() {
		if (mEngine == null || mReleased || !isAttachedToWindow() || !mEnabled || mIntensity <= 0.5f) {
			return false;
		}
		return !mStaticMode || mStaticDirty || !mHasCapturedOnce;
	}

	private void updatePreDrawRegistration() {
		if (shouldObservePreDraw()) {
			registerPreDrawListener();
		} else {
			unregisterPreDrawListener();
		}
	}

	private void registerPreDrawListener() {
		if (mPreDrawRegistered) {
			return;
		}
		ViewTreeObserver vto = getViewTreeObserver();
		if (vto != null && vto.isAlive()) {
			vto.addOnPreDrawListener(mPreDrawListener);
			mObservedTree = vto;
			mPreDrawRegistered = true;
		}
	}

	private void unregisterPreDrawListener() {
		if (!mPreDrawRegistered) {
			return;
		}
		ViewTreeObserver vto = mObservedTree;
		if (vto != null && vto.isAlive()) {
			vto.removeOnPreDrawListener(mPreDrawListener);
		} else {
			ViewTreeObserver current = getViewTreeObserver();
			if (current != null && current.isAlive()) {
				current.removeOnPreDrawListener(mPreDrawListener);
			}
		}
		mObservedTree = null;
		mPreDrawRegistered = false;
	}

	private void onPreDrawFrame() {
		if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
			mEngine == null ||
			!shouldObservePreDraw() ||
			!isShown() ||
			getWidth() <= 0 ||
			getHeight() <= 0 ||
			getAlpha() <= 0.001f ||
			BlurCaptureGuard.isAnyCapturing()) {
			return;
		}

		if (!getGlobalVisibleRect(mVisibleRect)) {
			return;
		}

		if (mStaticMode && !mStaticDirty && mHasCapturedOnce &&
			mLastCapturedWidth == getWidth() && mLastCapturedHeight == getHeight()) {
			unregisterPreDrawListener();
			return;
		}

		View rootView = getRootView();
		if (rootView == null) {
			return;
		}

		View captureRoot = resolveCaptureRoot(rootView);
		if (captureRoot == null || captureRoot == this) {
			return;
		}

		float baseRadius = (mBlurRadiusOverrideDp > 0.01f) ? mBlurRadiusOverrideDp : mMaterialSpec.baseRadiusDp;
		float effectiveRadiusDp = Math.max(0.5f, baseRadius * (mIntensity / 100f));

		boolean captured = mEngine.capture(
			this,
			rootView,
			captureRoot,
			effectiveRadiusDp,
			mDownsampleFactor,
			mSaturation
		);

		if (captured) {
			boolean sizeChanged = (mLastCapturedWidth != getWidth() || mLastCapturedHeight != getHeight());
			mLastCapturedWidth = getWidth();
			mLastCapturedHeight = getHeight();
			mHasCapturedOnce = true;

			if (mStaticMode) {
				mStaticDirty = false;
				unregisterPreDrawListener();
				invalidate();
			} else if (!mHasDrawnHardwareBlur || sizeChanged || mStaticDirty) {
				mStaticDirty = false;
				invalidate();
			}
		}
	}

	@Nullable
	private View resolveCaptureRoot(@NonNull View windowRoot) {
		if (mBlurTargetId != null) {
			View cached = (mCachedTargetView != null) ? mCachedTargetView.get() : null;
			if (cached != null && cached.isAttachedToWindow() && !isDescendantOfSelf(cached)) {
				Object tag = cached.getTag(R.id.view_tag_native_id);
				if (mBlurTargetId.equals(tag)) {
					return cached;
				}
			}
			View found = findViewByNativeId(windowRoot, mBlurTargetId);
			if (found != null && found != this && !isDescendantOfSelf(found)) {
				mCachedTargetView = new WeakReference<>(found);
				return found;
			}
		}
		return windowRoot;
	}

	private boolean isDescendantOfSelf(@NonNull View candidate) {
		ViewParent parent = candidate.getParent();
		while (parent instanceof View) {
			if (parent == this) {
				return true;
			}
			parent = parent.getParent();
		}
		return false;
	}

	@Nullable
	private static View findViewByNativeId(@NonNull View view, @NonNull String nativeId) {
		Object tag = view.getTag(R.id.view_tag_native_id);
		if (nativeId.equals(tag)) {
			return view;
		}
		if (view instanceof ViewGroup) {
			ViewGroup group = (ViewGroup) view;
			int count = group.getChildCount();
			for (int i = 0; i < count; i++) {
				View child = group.getChildAt(i);
				if (child != null) {
					View match = findViewByNativeId(child, nativeId);
					if (match != null) {
						return match;
					}
				}
			}
		}
		return null;
	}

	/**
	 * Paints this BlurView's material + custom scrim when another nested child BlurView
	 * walks through this ancestor along the capture spine.
	 */
	void drawNestedCaptureScrim(@NonNull Canvas canvas) {
		if (!mEnabled || mIntensity <= 0.5f) {
			return;
		}
		int width = getWidth();
		int height = getHeight();
		if (width <= 0 || height <= 0) {
			return;
		}
		float intensityRatio = Math.max(0f, Math.min(1f, mIntensity / 100f));
		int saveCount = canvas.save();
		BackgroundStyleApplicator.clipToPaddingBox(this, canvas);
		drawActiveOverlay(canvas, width, height, intensityRatio);
		canvas.restoreToCount(saveCount);
	}

	private void drawActiveOverlay(@NonNull Canvas canvas, int width, int height, float intensityRatio) {
		int materialScrim = mMaterialSpec.resolveOverlayColor(getContext());
		mOverlayPaint.setColor(BlurMaterialSpec.scaleAlpha(materialScrim, intensityRatio));
		canvas.drawRect(0f, 0f, width, height, mOverlayPaint);

		if (mOverlayColor != null) {
			int customTint = BlurMaterialSpec.scaleAlpha(mOverlayColor, intensityRatio);
			if ((customTint >>> 24) > 0) {
				mOverlayPaint.setColor(customTint);
				canvas.drawRect(0f, 0f, width, height, mOverlayPaint);
			}
		}
	}

	private void drawFallbackSurface(@NonNull Canvas canvas, int width, int height, float intensityRatio) {
		if (mReducedTransparencyFallbackColor != null) {
			mOverlayPaint.setColor(mReducedTransparencyFallbackColor);
			canvas.drawRect(0f, 0f, width, height, mOverlayPaint);
			return;
		}

		int materialFallback = mMaterialSpec.resolveFallbackColor(getContext());
		mOverlayPaint.setColor(BlurMaterialSpec.scaleAlpha(materialFallback, intensityRatio));
		canvas.drawRect(0f, 0f, width, height, mOverlayPaint);

		if (mOverlayColor != null) {
			int customTint = BlurMaterialSpec.scaleAlpha(mOverlayColor, intensityRatio);
			if ((customTint >>> 24) > 0) {
				mOverlayPaint.setColor(customTint);
				canvas.drawRect(0f, 0f, width, height, mOverlayPaint);
			}
		}
	}

	@Override
	public void draw(@NonNull Canvas canvas) {
		if (BlurCaptureGuard.isSelfCapturing(this)) {
			return;
		}
		super.draw(canvas);
	}

	@Override
	protected void onDraw(@NonNull Canvas canvas) {
		super.onDraw(canvas);

		if (!mEnabled || mIntensity <= 0.5f) {
			return;
		}

		int width = getWidth();
		int height = getHeight();
		if (width <= 0 || height <= 0) {
			return;
		}

		float intensityRatio = Math.max(0f, Math.min(1f, mIntensity / 100f));
		int saveCount = canvas.save();
		BackgroundStyleApplicator.clipToPaddingBox(this, canvas);

		if (BlurCaptureGuard.isAnyCapturing()) {
			// Another higher-layer BlurView (e.g. an Overlay) is capturing this screen.
			// Skip nested RenderNode drawing, paint a gentle scrim, and let dispatchDraw render children.
			drawActiveOverlay(canvas, width, height, intensityRatio);
			canvas.restoreToCount(saveCount);
			return;
		}

		boolean drewHardwareBlur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
			&& mEngine != null
			&& mEngine.draw(canvas, width, height);
		if (drewHardwareBlur) {
			mHasDrawnHardwareBlur = true;
			drawActiveOverlay(canvas, width, height, intensityRatio);
		} else {
			mHasDrawnHardwareBlur = false;
			drawFallbackSurface(canvas, width, height, intensityRatio);
		}

		canvas.restoreToCount(saveCount);
	}

	private static boolean equalsNullable(@Nullable Object a, @Nullable Object b) {
		return a == b || (a != null && a.equals(b));
	}
}
