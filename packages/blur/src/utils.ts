import type React from 'react';
import { useImperativeHandle } from 'react';
import BlurViewNativeComponent, { Commands } from './BlurViewNativeComponent';
import type { BlurViewRef } from './types';

export type NativeBlurViewHandle = React.ComponentRef<typeof BlurViewNativeComponent>;

interface InternalAnimatableBlurViewRef extends BlurViewRef {
	getAnimatableRef: () => NativeBlurViewHandle | null;
}

export function clamp(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, value));
}

export function useBlurViewHandle(
	ref: React.ForwardedRef<BlurViewRef>,
	nativeRef: React.RefObject<NativeBlurViewHandle | null>,
): void {
	useImperativeHandle<BlurViewRef, InternalAnimatableBlurViewRef>(
		ref,
		() => ({
			update: () => {
				if (nativeRef.current) {
					Commands.update(nativeRef.current);
				}
			},
			// Exposes the underlying Fabric host instance for Reanimated `createAnimatedComponent`
			// without leaking internal plumbing onto the public `BlurViewRef` type.
			getAnimatableRef: () => nativeRef.current,
		}),
		[nativeRef],
	);
}
