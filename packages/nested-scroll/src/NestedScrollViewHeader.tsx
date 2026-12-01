import React from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, ViewProps } from 'react-native';
import NestedScrollViewHeaderNativeComponent from './NestedScrollViewHeaderNativeComponent';

interface NestedScrollEventData {
	contentOffset: NativeScrollEvent['contentOffset'];
}

export type NestedScrollEvent = NativeSyntheticEvent<NestedScrollEventData>;

export interface NestedScrollViewHeaderProps extends ViewProps {
	stickyHeaderHeight?: number;
	stickyHeaderBeginIndex?: number;
	onScroll?: (event: NestedScrollEvent) => void;
}

export type NativeNestedScrollViewHeaderInstance = React.ComponentRef<
	typeof NestedScrollViewHeaderNativeComponent
>;

const NestedScrollViewHeader: React.ForwardRefExoticComponent<
	NestedScrollViewHeaderProps & React.RefAttributes<NativeNestedScrollViewHeaderInstance>
> = React.forwardRef<NativeNestedScrollViewHeaderInstance, NestedScrollViewHeaderProps>(
	(props, ref) => {
		return <NestedScrollViewHeaderNativeComponent {...props} ref={ref} />;
	},
);

export default NestedScrollViewHeader;
