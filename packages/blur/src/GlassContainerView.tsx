import React from 'react';
import { View } from 'react-native';
import { isLiquidGlassSupported } from './capabilities';
import GlassContainerViewNativeComponent from './GlassContainerViewNativeComponent';
import type { GlassContainerViewProps, GlassContainerViewRef } from './types';

export const GlassContainerView: React.ForwardRefExoticComponent<
	GlassContainerViewProps & React.RefAttributes<GlassContainerViewRef>
> = React.forwardRef<GlassContainerViewRef, GlassContainerViewProps>(
	({ spacing = 0, collapsable = false, ...rest }, ref) => {
		if (!isLiquidGlassSupported) {
			return <View {...rest} ref={ref} collapsable={collapsable} />;
		}

		const safeSpacing = Number.isFinite(spacing) ? Math.max(0, spacing) : 0;

		return (
			<GlassContainerViewNativeComponent
				{...rest}
				ref={ref as React.Ref<React.ComponentRef<typeof GlassContainerViewNativeComponent>>}
				spacing={safeSpacing}
				collapsable={collapsable}
			/>
		);
	},
);

GlassContainerView.displayName = 'GlassContainerView';
