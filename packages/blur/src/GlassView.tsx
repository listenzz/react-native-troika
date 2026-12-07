import React, { useRef } from 'react';
import BlurViewNativeComponent from './BlurViewNativeComponent';
import { isLiquidGlassSupported } from './capabilities';
import type { BlurViewRef, GlassViewProps } from './types';
import { clamp, useBlurViewHandle, type NativeBlurViewHandle } from './utils';

export const GlassView: React.ForwardRefExoticComponent<
	GlassViewProps & React.RefAttributes<BlurViewRef>
> = React.forwardRef<BlurViewRef, GlassViewProps>(
	(
		{
			glassStyle = 'regular',
			interactive = false,
			tintColor,
			enabled = true,
			fallbackBlurType,
			fallbackIntensity,
			fallbackOverlayColor,
			reducedTransparencyFallbackColor,
			blurMode = 'realtime',
			downsampleFactor = 4,
			blurTargetId,
			collapsable = false,
			...rest
		},
		ref,
	) => {
		const nativeRef = useRef<NativeBlurViewHandle>(null);
		useBlurViewHandle(ref, nativeRef);

		const resolvedFallbackBlurType =
			fallbackBlurType ??
			(glassStyle === 'clear' ? 'systemUltraThinMaterial' : 'systemThinMaterial');
		const defaultIntensity = glassStyle === 'clear' ? 65 : 88;
		const resolvedFallbackIntensity = clamp(
			fallbackIntensity ?? defaultIntensity,
			0,
			100,
			defaultIntensity,
		);
		const resolvedFallbackOverlay = fallbackOverlayColor ?? tintColor;

		return (
			<BlurViewNativeComponent
				{...rest}
				ref={nativeRef}
				effect={isLiquidGlassSupported ? 'glass' : 'blur'}
				glassStyle={glassStyle}
				interactive={interactive}
				tintColor={tintColor}
				blurType={resolvedFallbackBlurType}
				intensity={resolvedFallbackIntensity}
				overlayColor={resolvedFallbackOverlay}
				reducedTransparencyFallbackColor={reducedTransparencyFallbackColor}
				enabled={enabled}
				blurMode={blurMode}
				blurRadius={0}
				downsampleFactor={clamp(downsampleFactor, 1, 16, 4)}
				saturation={1.35}
				blurTargetId={blurTargetId}
				collapsable={collapsable}
			/>
		);
	},
);

GlassView.displayName = 'GlassView';
