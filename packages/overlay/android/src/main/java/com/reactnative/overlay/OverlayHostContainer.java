package com.reactnative.overlay;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;

import android.content.Context;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

final class OverlayHostContainer extends FrameLayout {

	interface MetricsListener {
		void onMetricsChanged(@NonNull OverlayMetrics metrics);
	}

	@Nullable
	private MetricsListener metricsListener;

	@Nullable
	private WindowInsetsCompat latestInsets;

	@Nullable
	private OverlayMetrics lastEmitted;

	OverlayHostContainer(@NonNull Context context) {
		super(context);
		setClipChildren(false);
		setClipToPadding(false);

		ViewCompat.setOnApplyWindowInsetsListener(this, (v, insets) -> {
			latestInsets = insets;
			emitMetricsIfChanged(insets);
			// 不消费 insets，确保底层页面和导航容器继续正常接收窗口安全区。
			return insets;
		});

		addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
			if (left != oldLeft || top != oldTop || right != oldRight || bottom != oldBottom) {
				emitMetricsIfChanged(latestInsets);
			}
		});
	}

	void setMetricsListener(@Nullable MetricsListener listener) {
		this.metricsListener = listener;
	}

	void attachToDecorView(@NonNull ViewGroup decorView) {
		if (getParent() != decorView) {
			detachFromParent();
			decorView.addView(this, new ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT));
			ViewCompat.requestApplyInsets(this);
		} else {
			ensureOnTop(decorView);
		}
	}

	void detachFromParent() {
		if (getParent() instanceof ViewGroup) {
			((ViewGroup) getParent()).removeView(this);
		}
	}

	void ensureOnTop(@NonNull ViewGroup decorView) {
		int count = decorView.getChildCount();
		if (count > 0 && decorView.getChildAt(count - 1) != this) {
			bringToFront();
		}
	}

	@NonNull
	OverlayMetrics readCurrentMetrics() {
		return OverlayMetrics.fromView(this, latestInsets);
	}

	private void emitMetricsIfChanged(@Nullable WindowInsetsCompat insets) {
		OverlayMetrics next = OverlayMetrics.fromView(this, insets);
		if (next.frameWidth <= 0 || next.frameHeight <= 0 || next.equals(lastEmitted)) {
			return;
		}
		lastEmitted = next;
		if (metricsListener != null) {
			metricsListener.onMetricsChanged(next);
		}
	}
}
