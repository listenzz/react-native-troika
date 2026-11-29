package com.reactnative.pulltorefresh;

final class RefreshDamping {
	private static final float DRAG_RATE = 0.55f;
	private static final float MAX_VISUAL_RATIO = 0.985f;

	private RefreshDamping() {
	}

	static float computeMaxDrag(int containerHeightPx, int triggerHeightPx) {
		float triggerBased = Math.max(triggerHeightPx, 1) * 2.2f;
		float containerBased = containerHeightPx > 0 ? containerHeightPx * 0.35f : 0f;
		return Math.max(triggerBased, containerBased);
	}

	static float damp(float rawDistance, float maxDrag) {
		if (rawDistance <= 0f || maxDrag <= 0f) {
			return 0f;
		}
		float scaled = rawDistance * DRAG_RATE;
		return (maxDrag * scaled) / (maxDrag + scaled);
	}

	static float inverseDamp(float visualOffset, float maxDrag) {
		if (visualOffset <= 0f || maxDrag <= 0f) {
			return 0f;
		}
		float clamped = Math.min(visualOffset, maxDrag * MAX_VISUAL_RATIO);
		return (maxDrag * clamped) / (DRAG_RATE * (maxDrag - clamped));
	}
}
