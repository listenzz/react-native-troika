package com.reactnative.pulltorefresh;

import android.os.SystemClock;
import android.view.View;

import androidx.annotation.NonNull;
import androidx.core.view.ViewCompat;

import com.facebook.react.uimanager.PixelUtil;

final class PullToRefreshMotionDriver {
	interface Listener {
		void onFrame(float spinnerY);
		void onComplete(float targetY);
	}

	private static final float SPINNER_EPSILON = 0.5f;
	private static final int MIN_SETTLE_DURATION_MS = 180;
	private static final int MAX_SETTLE_DURATION_MS = 300;

	private int mMotionGeneration = 0;
	private boolean mAnimating = false;
	private float mAnimStartY = 0f;
	private float mAnimTargetY = 0f;
	private long mAnimStartTimeMs = 0L;
	private int mAnimDurationMs = MIN_SETTLE_DURATION_MS;
	private int mAnimGeneration = 0;
	private View mHost;
	private Listener mListener;

	private final Runnable mFrameRunnable = new Runnable() {
		@Override
		public void run() {
			if (!mAnimating || mAnimGeneration != mMotionGeneration || mHost == null || mListener == null) {
				return;
			}
			long elapsed = SystemClock.uptimeMillis() - mAnimStartTimeMs;
			float fraction = mAnimDurationMs <= 0 ? 1f : Math.min(1f, Math.max(0f, elapsed / (float) mAnimDurationMs));
			float inv = 1f - fraction;
			float eased = 1f - inv * inv * inv;
			float nextSpinner = mAnimStartY + (mAnimTargetY - mAnimStartY) * eased;
			if (fraction >= 1f || Math.abs(mAnimTargetY - nextSpinner) < SPINNER_EPSILON) {
				float target = mAnimTargetY;
				Listener listener = mListener;
				mAnimating = false;
				listener.onComplete(target);
				return;
			}
			mListener.onFrame(nextSpinner);
			ViewCompat.postOnAnimation(mHost, this);
		}
	};

	boolean isAnimating() {
		return mAnimating;
	}

	float getTargetY() {
		return mAnimTargetY;
	}

	void cancel(@NonNull View host) {
		mMotionGeneration++;
		if (mAnimating) {
			mAnimating = false;
			host.removeCallbacks(mFrameRunnable);
		}
	}

	void animateTo(@NonNull View host, float currentY, float targetY, @NonNull Listener listener) {
		cancel(host);
		if (Math.abs(targetY - currentY) < SPINNER_EPSILON) {
			listener.onComplete(targetY);
			return;
		}
		mHost = host;
		mListener = listener;
		mAnimating = true;
		mAnimStartY = currentY;
		mAnimTargetY = targetY;
		mAnimStartTimeMs = SystemClock.uptimeMillis();
		float distanceDp = PixelUtil.toDIPFromPixel(Math.abs(targetY - currentY));
		mAnimDurationMs = Math.round(Math.max(MIN_SETTLE_DURATION_MS, Math.min(MAX_SETTLE_DURATION_MS, 180f + distanceDp * 0.6f)));
		mAnimGeneration = mMotionGeneration;
		ViewCompat.postOnAnimation(host, mFrameRunnable);
	}
}
