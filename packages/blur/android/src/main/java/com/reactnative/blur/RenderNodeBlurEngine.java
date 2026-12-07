package com.reactnative.blur;

import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.RecordingCanvas;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.widget.HorizontalScrollView;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;

import com.facebook.react.uimanager.BackgroundStyleApplicator;
import com.facebook.react.views.view.ReactViewGroup;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

@RequiresApi(api = Build.VERSION_CODES.S)
final class RenderNodeBlurEngine {

	private static final float MIN_SCALED_RADIUS_PX = 0.5f;
	private static final float MAX_SCALED_RADIUS_PX = 150f;

	private final RenderNode mRenderNode = new RenderNode("SDCXBlurNode");
	private final Matrix mBlurToGlobal = new Matrix();
	private final Matrix mGlobalToBlur = new Matrix();
	private final Matrix mRootToGlobal = new Matrix();
	private final Matrix mRootToBlur = new Matrix();
	private final Matrix mWindowToGlobal = new Matrix();
	private final Matrix mWindowToBlur = new Matrix();

	@Nullable
	private RenderEffect mCachedEffect = null;
	private float mCachedScaledRadius = -1f;
	private float mCachedSaturation = -1f;
	private int mScaledWidth = 0;
	private int mScaledHeight = 0;

	boolean capture(
		@NonNull BlurView blurView,
		@NonNull View windowRoot,
		@NonNull View captureRoot,
		float radiusDp,
		float downsampleFactor,
		float saturation
	) {
		int width = blurView.getWidth();
		int height = blurView.getHeight();
		if (width <= 0 || height <= 0) {
			return false;
		}

		float scale = Float.isFinite(downsampleFactor)
			? Math.max(1f, Math.min(16f, downsampleFactor))
			: 4f;
		int scaledWidth = Math.max(1, (int) Math.ceil(width / scale));
		int scaledHeight = Math.max(1, (int) Math.ceil(height / scale));
		float exactScaleX = (float) scaledWidth / (float) width;
		float exactScaleY = (float) scaledHeight / (float) height;

		mBlurToGlobal.reset();
		blurView.transformMatrixToGlobal(mBlurToGlobal);
		if (!mBlurToGlobal.invert(mGlobalToBlur)) {
			return false;
		}

		mRootToGlobal.reset();
		captureRoot.transformMatrixToGlobal(mRootToGlobal);
		mRootToBlur.set(mGlobalToBlur);
		mRootToBlur.preConcat(mRootToGlobal);

		// Build the ancestor spine from captureRoot down to blurView if blurView is inside captureRoot.
		// Walking the spine without invoking ancestor.draw() guarantees the recorded HWUI RenderNode
		// graph is strictly acyclic (never referencing any ancestor RenderNode that contains blurView)
		// and automatically excludes all siblings drawn above blurView in z-order.
		List<View> spine = buildSpine(captureRoot, blurView);

		if (!BlurCaptureGuard.beginCapture(blurView)) {
			return false;
		}

		boolean recording = false;
		boolean success = false;
		try {
			mScaledWidth = scaledWidth;
			mScaledHeight = scaledHeight;
			mRenderNode.setPosition(0, 0, scaledWidth, scaledHeight);

			RecordingCanvas canvas = mRenderNode.beginRecording(scaledWidth, scaledHeight);
			recording = true;
			canvas.clipRect(0, 0, scaledWidth, scaledHeight);

			// When capturing an explicit target view without its own background, paint windowRoot's
			// background in windowRoot's own coordinate space so transparent regions do not blur black.
			Drawable windowBg = windowRoot.getBackground();
			if (captureRoot != windowRoot && windowBg != null && captureRoot.getBackground() == null) {
				mWindowToGlobal.reset();
				windowRoot.transformMatrixToGlobal(mWindowToGlobal);
				mWindowToBlur.set(mGlobalToBlur);
				mWindowToBlur.preConcat(mWindowToGlobal);
				int bgSave = canvas.save();
				canvas.scale(exactScaleX, exactScaleY);
				canvas.concat(mWindowToBlur);
				ensureDrawableBounds(windowBg, windowRoot);
				windowBg.draw(canvas);
				canvas.restoreToCount(bgSave);
			}

			int rootSave = canvas.save();
			canvas.scale(exactScaleX, exactScaleY);
			canvas.concat(mRootToBlur);

			if (spine != null && captureRoot instanceof ViewGroup) {
				drawSpineBehindBlur(canvas, (ViewGroup) captureRoot, spine, 0, false);
			} else if (captureRoot.getVisibility() == View.VISIBLE && captureRoot.getAlpha() > 0f) {
				// captureRoot is disjoint from blurView (explicit sibling blurTargetId).
				// Let captureRoot.draw(canvas) handle its own drawBackground() + dispatchDraw() padding clipping.
				if (isScrollContainerView(captureRoot)) {
					canvas.clipRect(0, 0, captureRoot.getWidth(), captureRoot.getHeight());
				}
				int rootScrollX = captureRoot.getScrollX();
				int rootScrollY = captureRoot.getScrollY();
				if (rootScrollX != 0 || rootScrollY != 0) {
					canvas.translate(-rootScrollX, -rootScrollY);
				}
				float rootAlpha = captureRoot.getAlpha();
				if (rootAlpha < 0.999f) {
					canvas.saveLayerAlpha(
						rootScrollX,
						rootScrollY,
						rootScrollX + captureRoot.getWidth(),
						rootScrollY + captureRoot.getHeight(),
						Math.round(rootAlpha * 255f)
					);
				}
				captureRoot.draw(canvas);
			}
			canvas.restoreToCount(rootSave);
			success = true;
		} catch (Throwable ignored) {
			success = false;
		} finally {
			if (recording) {
				mRenderNode.endRecording();
			}
			BlurCaptureGuard.endCapture(blurView);
		}

		if (!success) {
			discardDisplayList();
			return false;
		}

		float density = blurView.getResources().getDisplayMetrics().density;
		float safeRadiusDp = Float.isFinite(radiusDp) ? Math.max(0.5f, radiusDp) : 0.5f;
		float radiusPx = Math.max(MIN_SCALED_RADIUS_PX, safeRadiusDp * density);
		float scaledRadius = Math.max(
			MIN_SCALED_RADIUS_PX,
			Math.min(MAX_SCALED_RADIUS_PX, radiusPx / scale)
		);
		float safeSaturation = Float.isFinite(saturation)
			? Math.max(0f, Math.min(3f, saturation))
			: 1.25f;
		if (!updateRenderEffectIfNeeded(scaledRadius, safeSaturation)) {
			discardDisplayList();
			return false;
		}
		return true;
	}

	@Nullable
	private static List<View> buildSpine(@NonNull View root, @NonNull View target) {
		ArrayList<View> reversed = new ArrayList<>();
		View current = target;
		while (current != null) {
			reversed.add(current);
			if (current == root) {
				Collections.reverse(reversed);
				return reversed;
			}
			ViewParent parent = current.getParent();
			if (parent instanceof View) {
				current = (View) parent;
			} else {
				return null;
			}
		}
		return null;
	}

	/**
	 * Invariant: on entry, {@code canvas} is in {@code ancestor}'s unscrolled local coordinate
	 * space {@code [0, ancestor.width] x [0, ancestor.height]}.
	 */
	private void drawSpineBehindBlur(
		@NonNull RecordingCanvas canvas,
		@NonNull ViewGroup ancestor,
		@NonNull List<View> spine,
		int depth,
		boolean forceClip
	) {
		int outerSave = -1;
		if (forceClip) {
			outerSave = canvas.save();
			canvas.clipRect(0, 0, ancestor.getWidth(), ancestor.getHeight());
		}

		Drawable bg = ancestor.getBackground();
		if (bg != null) {
			ensureDrawableBounds(bg, ancestor);
			bg.draw(canvas);
		}
		if (ancestor instanceof BlurView) {
			((BlurView) ancestor).drawNestedCaptureScrim(canvas);
		}

		if (depth + 1 >= spine.size()) {
			if (outerSave >= 0) {
				canvas.restoreToCount(outerSave);
			}
			return;
		}

		View nextSpineChild = spine.get(depth + 1);
		int childCount = ancestor.getChildCount();
		if (childCount == 0) {
			if (outerSave >= 0) {
				canvas.restoreToCount(outerSave);
			}
			return;
		}

		boolean clipAncestorContent = shouldClipAncestorContent(ancestor);
		int sx = ancestor.getScrollX();
		int sy = ancestor.getScrollY();
		int scopeSave = -1;
		if (clipAncestorContent || sx != 0 || sy != 0) {
			scopeSave = canvas.save();
			if (sx != 0 || sy != 0) {
				canvas.translate(-sx, -sy);
			}
			if (clipAncestorContent) {
				if (ancestor instanceof ReactViewGroup) {
					// Canvas is now in ancestor's scrolled coordinate space and bg bounds are initialized,
					// matching ReactViewGroup.dispatchDraw()'s precondition for clipToPaddingBox().
					BackgroundStyleApplicator.clipToPaddingBox(ancestor, canvas);
				} else {
					canvas.clipRect(sx, sy, sx + ancestor.getWidth(), sy + ancestor.getHeight());
				}
			}
		}

		boolean clipChildren = ancestor.getClipChildren();
		View[] orderedChildren = getOrderedChildren(ancestor, childCount);
		for (int i = 0; i < childCount; i++) {
			View child = orderedChildren[i];
			if (child == null) {
				continue;
			}
			if (child == nextSpineChild) {
				if (depth + 1 == spine.size() - 1) {
					// Reached blurView itself; stop so neither blurView nor higher siblings are captured.
					break;
				}
				if (child instanceof ViewGroup && child.getVisibility() == View.VISIBLE && child.getAlpha() > 0f) {
					int childSave = canvas.save();
					canvas.translate(child.getLeft(), child.getTop());
					Matrix childMatrix = child.getMatrix();
					if (!childMatrix.isIdentity()) {
						canvas.concat(childMatrix);
					}
					drawSpineBehindBlur(canvas, (ViewGroup) child, spine, depth + 1, clipChildren);
					canvas.restoreToCount(childSave);
				}
				break;
			}

			if (child.getVisibility() != View.VISIBLE || child.getAlpha() <= 0f) {
				continue;
			}

			int childSave = canvas.save();
			canvas.translate(child.getLeft(), child.getTop());
			Matrix childMatrix = child.getMatrix();
			if (!childMatrix.isIdentity()) {
				canvas.concat(childMatrix);
			}
			// Only apply outer viewport clip here; ReactViewGroup.draw() runs drawBackground() first
			// and applies its own clipToPaddingBox() inside dispatchDraw() when overflow != visible.
			if (clipChildren || isScrollContainerView(child)) {
				canvas.clipRect(0, 0, child.getWidth(), child.getHeight());
			}
			int csx = child.getScrollX();
			int csy = child.getScrollY();
			if (csx != 0 || csy != 0) {
				canvas.translate(-csx, -csy);
			}
			float alpha = child.getAlpha();
			if (alpha < 0.999f) {
				canvas.saveLayerAlpha(
					csx,
					csy,
					csx + child.getWidth(),
					csy + child.getHeight(),
					Math.round(alpha * 255f)
				);
			}
			child.draw(canvas);
			canvas.restoreToCount(childSave);
		}

		if (scopeSave >= 0) {
			canvas.restoreToCount(scopeSave);
		}
		if (outerSave >= 0) {
			canvas.restoreToCount(outerSave);
		}
	}

	private static void ensureDrawableBounds(@NonNull Drawable drawable, @NonNull View view) {
		int w = view.getWidth();
		int h = view.getHeight();
		if (w <= 0 || h <= 0) {
			return;
		}
		Rect bounds = drawable.getBounds();
		if (bounds.left != 0 || bounds.top != 0 || bounds.right != w || bounds.bottom != h) {
			drawable.setBounds(0, 0, w, h);
		}
	}

	private static View[] getOrderedChildren(@NonNull ViewGroup parent, int childCount) {
		View[] children = new View[childCount];
		boolean hasNonZeroZ = false;
		for (int i = 0; i < childCount; i++) {
			View c = parent.getChildAt(i);
			children[i] = c;
			if (c != null && c.getZ() != 0f) {
				hasNonZeroZ = true;
			}
		}
		if (!hasNonZeroZ) {
			return children;
		}
		Arrays.sort(children, (a, b) -> {
			if (a == b) {
				return 0;
			}
			if (a == null) {
				return -1;
			}
			if (b == null) {
				return 1;
			}
			return Float.compare(a.getZ(), b.getZ());
		});
		return children;
	}

	private static boolean isScrollContainerView(@NonNull View view) {
		return view instanceof ScrollView || view instanceof HorizontalScrollView || view.isScrollContainer();
	}

	private static boolean shouldClipAncestorContent(@NonNull View view) {
		if (isScrollContainerView(view)) {
			return true;
		}
		if (view instanceof ReactViewGroup) {
			String overflow = ((ReactViewGroup) view).getOverflow();
			return overflow != null && !"visible".equals(overflow);
		}
		return false;
	}

	private boolean updateRenderEffectIfNeeded(float scaledRadius, float saturation) {
		if (mCachedEffect != null &&
			Math.abs(scaledRadius - mCachedScaledRadius) < 0.05f &&
			Math.abs(saturation - mCachedSaturation) < 0.01f) {
			return true;
		}
		try {
			RenderEffect blurEffect = RenderEffect.createBlurEffect(
				scaledRadius,
				scaledRadius,
				Shader.TileMode.CLAMP
			);
			RenderEffect nextEffect;
			if (Math.abs(saturation - 1.0f) > 0.01f) {
				ColorMatrix colorMatrix = new ColorMatrix();
				colorMatrix.setSaturation(saturation);
				RenderEffect saturationEffect = RenderEffect.createColorFilterEffect(
					new ColorMatrixColorFilter(colorMatrix)
				);
				nextEffect = RenderEffect.createChainEffect(saturationEffect, blurEffect);
			} else {
				nextEffect = blurEffect;
			}
			mRenderNode.setRenderEffect(nextEffect);
			mCachedEffect = nextEffect;
			mCachedScaledRadius = scaledRadius;
			mCachedSaturation = saturation;
			return true;
		} catch (Throwable ignored) {
			return false;
		}
	}

	boolean draw(@NonNull Canvas canvas, int width, int height) {
		if (!canvas.isHardwareAccelerated() ||
			!mRenderNode.hasDisplayList() ||
			mScaledWidth <= 0 ||
			mScaledHeight <= 0 ||
			width <= 0 ||
			height <= 0) {
			return false;
		}
		canvas.save();
		canvas.scale((float) width / (float) mScaledWidth, (float) height / (float) mScaledHeight);
		canvas.drawRenderNode(mRenderNode);
		canvas.restore();
		return true;
	}

	void discardDisplayList() {
		mRenderNode.discardDisplayList();
		mScaledWidth = 0;
		mScaledHeight = 0;
	}

	void release() {
		mRenderNode.setRenderEffect(null);
		discardDisplayList();
		mCachedEffect = null;
		mCachedScaledRadius = -1f;
		mCachedSaturation = -1f;
	}
}
