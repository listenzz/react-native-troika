import { useSyncExternalStore } from 'react';
import type { EventSubscription } from 'react-native';
import NativeOverlay, { type OverlayMetricsEvent } from './NativeOverlay';
import type { OverlayFrame, OverlayInsets, OverlayMetrics } from './types';

const ZERO_METRICS: OverlayMetrics = {
	frame: { x: 0, y: 0, width: 0, height: 0 },
	insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

let currentMetrics: OverlayMetrics | null = null;
let nativeSubscription: EventSubscription | null = null;
const listeners = new Set<() => void>();

function fromEvent(event: OverlayMetricsEvent | null | undefined): OverlayMetrics | null {
	if (!event) {
		return null;
	}
	return {
		frame: {
			x: event.frameX ?? 0,
			y: event.frameY ?? 0,
			width: event.frameWidth ?? 0,
			height: event.frameHeight ?? 0,
		},
		insets: {
			top: event.insetTop ?? 0,
			right: event.insetRight ?? 0,
			bottom: event.insetBottom ?? 0,
			left: event.insetLeft ?? 0,
		},
	};
}

function isSameMetrics(a: OverlayMetrics | null, b: OverlayMetrics | null): boolean {
	if (a === b) {
		return true;
	}
	if (!a || !b) {
		return false;
	}
	return (
		a.frame.x === b.frame.x &&
		a.frame.y === b.frame.y &&
		a.frame.width === b.frame.width &&
		a.frame.height === b.frame.height &&
		a.insets.top === b.insets.top &&
		a.insets.right === b.insets.right &&
		a.insets.bottom === b.insets.bottom &&
		a.insets.left === b.insets.left
	);
}

function isNonEmptyMetrics(metrics: OverlayMetrics | null): metrics is OverlayMetrics {
	return metrics != null && metrics.frame.width > 0 && metrics.frame.height > 0;
}

function publishMetrics(next: OverlayMetrics) {
	if (!isNonEmptyMetrics(next) && isNonEmptyMetrics(currentMetrics)) {
		return;
	}
	if (isSameMetrics(currentMetrics, next)) {
		return;
	}
	currentMetrics = next;
	listeners.forEach(listener => listener());
}

function ensureNativeSubscription() {
	if (nativeSubscription) {
		return;
	}
	if (typeof NativeOverlay.onMetricsChange === 'function') {
		nativeSubscription = NativeOverlay.onMetricsChange(event => {
			const next = fromEvent(event);
			if (next) {
				publishMetrics(next);
			}
		});
	}
}

function syncFromNative(): OverlayMetrics {
	if (typeof NativeOverlay.getMetrics === 'function') {
		const latest = fromEvent(NativeOverlay.getMetrics());
		if (latest) {
			if (isNonEmptyMetrics(latest) || !isNonEmptyMetrics(currentMetrics)) {
				if (!isSameMetrics(currentMetrics, latest)) {
					currentMetrics = latest;
				}
			}
			return currentMetrics ?? latest;
		}
	}
	return currentMetrics ?? ZERO_METRICS;
}

export function seedOverlayMetrics(frame?: OverlayFrame, insets?: Partial<OverlayInsets>) {
	if (!frame || frame.width <= 0 || frame.height <= 0) {
		return;
	}
	if (isNonEmptyMetrics(currentMetrics)) {
		return;
	}
	currentMetrics = {
		frame: {
			x: frame.x ?? 0,
			y: frame.y ?? 0,
			width: frame.width,
			height: frame.height,
		},
		insets: {
			top: insets?.top ?? 0,
			right: insets?.right ?? 0,
			bottom: insets?.bottom ?? 0,
			left: insets?.left ?? 0,
		},
	};
}

export function getOverlayMetrics(): OverlayMetrics {
	if (nativeSubscription && isNonEmptyMetrics(currentMetrics)) {
		return currentMetrics;
	}
	return syncFromNative();
}

export function subscribeOverlayMetrics(listener: () => void): () => void {
	const wasSubscribed = nativeSubscription !== null;
	ensureNativeSubscription();
	if (!wasSubscribed) {
		const prev = currentMetrics;
		syncFromNative();
		if (prev !== currentMetrics && listeners.size > 0) {
			listeners.forEach(existing => existing());
		}
	}
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0 && nativeSubscription) {
			nativeSubscription.remove();
			nativeSubscription = null;
		}
	};
}

export function useOverlayMetrics(): OverlayMetrics {
	return useSyncExternalStore(subscribeOverlayMetrics, getOverlayMetrics, getOverlayMetrics);
}
