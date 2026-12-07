import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import NativeBlur from './NativeBlur';
import type { BlurCapabilities } from './types';

const constants = NativeBlur.getConstants();

/** Whether native iOS 26+ Liquid Glass (`UIGlassEffect`) is available on this device & build. */
export const isLiquidGlassSupported: boolean = Boolean(constants.isLiquidGlassSupported);

/** Whether native real-time hardware backdrop blur is available (iOS always; Android API 31+). */
export const isNativeBlurSupported: boolean = Boolean(constants.isNativeBlurSupported);

/** Synchronously queries the current blur & accessibility capabilities. */
export function getBlurCapabilities(): BlurCapabilities {
	return {
		isLiquidGlassSupported,
		isNativeBlurSupported,
		isReduceTransparencyEnabled: Boolean(NativeBlur.isReduceTransparencyEnabled()),
	};
}

/** Subscribes to system Reduce Transparency accessibility changes (iOS). */
export function useReduceTransparency(): boolean {
	const [reduced, setReduced] = useState<boolean>(() =>
		Boolean(NativeBlur.isReduceTransparencyEnabled()),
	);

	useEffect(() => {
		if (Platform.OS !== 'ios') {
			return;
		}
		const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', value => {
			setReduced(Boolean(value));
		});
		setReduced(Boolean(NativeBlur.isReduceTransparencyEnabled()));
		return () => {
			subscription.remove();
		};
	}, []);

	return reduced;
}
