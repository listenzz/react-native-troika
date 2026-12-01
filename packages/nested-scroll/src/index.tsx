import React, { PropsWithChildren, useImperativeHandle, useRef } from 'react';
import { Platform, StyleProp, StyleSheet, ViewProps, ViewStyle } from 'react-native';
import NestedScrollViewNativeComponent, {
	Commands as NestedScrollViewCommands,
} from './NestedScrollViewNativeComponent';
import NestedScrollViewContent from './NestedScrollViewContent';
import NestedScrollViewChild from './NestedScrollViewChild';
import NestedScrollViewHeader from './NestedScrollViewHeader';

export type NestedScrollViewProps = PropsWithChildren<
	ViewProps & {
		//Android Only
		contentContainerStyle?: StyleProp<ViewStyle>;
		//iOS Only
		bounces?: boolean;
	}
>;

export interface NestedScrollViewRef {
	scrollToTop: (options?: { animated?: boolean }) => void;
}

export type NativeNestedScrollViewInstance = React.ComponentRef<
	typeof NestedScrollViewNativeComponent
>;

const NestedScrollView = React.forwardRef<NestedScrollViewRef, NestedScrollViewProps>(
	function NestedScrollView({ children, style, ...props }, ref) {
		const nativeRef = useRef<NativeNestedScrollViewInstance>(null);

		useImperativeHandle(
			ref,
			() => ({
				scrollToTop(options?: { animated?: boolean }) {
					if (nativeRef.current) {
						NestedScrollViewCommands.scrollToTop(
							nativeRef.current,
							options?.animated ?? true,
						);
					}
				},
			}),
			[],
		);

		if (React.Children.count(children) > 2) {
			console.error('NestedScrollView can only accept two child views.');
		}

		if (Platform.OS === 'android') {
			return (
				<NestedScrollViewAndroid ref={nativeRef} style={[styles.fill, style]} {...props}>
					{children}
				</NestedScrollViewAndroid>
			);
		}

		return (
			<NestedScrollViewNativeComponent
				ref={nativeRef}
				style={[styles.fill, style]}
				{...props}
			>
				{React.Children.map(children, (child, index) => {
					if (index === 0) {
						return child;
					}
					return (
						<NestedScrollViewChild pointerEvents="box-none" collapsable={false}>
							{child}
						</NestedScrollViewChild>
					);
				})}
			</NestedScrollViewNativeComponent>
		);
	},
);

export const NestedScrollViewAndroid: React.ForwardRefExoticComponent<
	NestedScrollViewProps & React.RefAttributes<NativeNestedScrollViewInstance>
> = React.forwardRef<NativeNestedScrollViewInstance, NestedScrollViewProps>(
	function NestedScrollViewAndroid({ children, contentContainerStyle, ...props }, ref) {
		return (
			<NestedScrollViewNativeComponent ref={ref} {...props}>
				<NestedScrollViewContent
					style={[styles.content, contentContainerStyle]}
					pointerEvents="box-none"
					collapsable={false}
				>
					{React.Children.map(children, (child, index) => {
						if (index === 0) {
							return child;
						}
						return (
							<NestedScrollViewChild pointerEvents="box-none" collapsable={false}>
								{child}
							</NestedScrollViewChild>
						);
					})}
				</NestedScrollViewContent>
			</NestedScrollViewNativeComponent>
		);
	},
);

const styles = StyleSheet.create({
	fill: {
		flex: 1,
	},
	content: {
		flex: 1,
	},
});

export { NestedScrollView, NestedScrollViewHeader };

export type { NestedScrollEvent, NestedScrollViewHeaderProps } from './NestedScrollViewHeader';
