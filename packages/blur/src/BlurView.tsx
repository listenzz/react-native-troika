import React, { useRef } from 'react';
import BlurViewNativeComponent from './BlurViewNativeComponent';
import type { BlurViewProps, BlurViewRef } from './types';
import { clamp, useBlurViewHandle, type NativeBlurViewHandle } from './utils';

export const BlurView: React.ForwardRefExoticComponent<
	BlurViewProps & React.RefAttributes<BlurViewRef>
> = React.forwardRef<BlurViewRef, BlurViewProps>(
	(
		{
			blurType = 'systemMaterial',
			intensity = 100,
			overlayColor,
			reducedTransparencyFallbackColor,
			enabled = true,
			blurMode = 'realtime',
			blurRadius = 0,
			downsampleFactor = 4,
			saturation = 1.25,
			blurTargetId,
			collapsable = false,
			...rest
		},
		ref,
	) => {
		const nativeRef = useRef<NativeBlurViewHandle>(null);
		useBlurViewHandle(ref, nativeRef);

		return (
			<BlurViewNativeComponent
				{...rest}
				ref={nativeRef}
				effect="blur"
				blurType={blurType}
				intensity={clamp(intensity, 0, 100, 100)}
				overlayColor={overlayColor}
				reducedTransparencyFallbackColor={reducedTransparencyFallbackColor}
				enabled={enabled}
				blurMode={blurMode}
				blurRadius={clamp(blurRadius, 0, 100, 0)}
				downsampleFactor={clamp(downsampleFactor, 1, 16, 4)}
				saturation={clamp(saturation, 0, 3, 1.25)}
				blurTargetId={blurTargetId}
				collapsable={collapsable}
			/>
		);
	},
);

BlurView.displayName = 'BlurView';
