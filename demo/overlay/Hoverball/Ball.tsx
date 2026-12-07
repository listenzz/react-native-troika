import React, { PropsWithChildren, useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
	cancelAnimation,
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated';
import { useOverlayMetrics } from '@sdcx/overlay';
import { BallProps } from './types';

const GAP = 8;
const SPRING_CONFIG = {
	stiffness: 500,
	overshootClamping: true,
};

export default function Ball({
	anchor,
	children,
	onOffsetChanged,
}: PropsWithChildren<BallProps>) {
	const { insets, frame } = useOverlayMetrics();
	const dims = useWindowDimensions();
	const windowWidth = frame.width > 0 ? frame.width : dims.width;
	const windowHeight = frame.height > 0 ? frame.height : dims.height;

	const minY = Math.max(insets.top, GAP);
	const maxY = Math.max(minY, windowHeight - anchor.size - Math.max(insets.bottom, GAP));

	const x = useSharedValue(anchor.x);
	const y = useSharedValue(anchor.y);
	const offsetX = useSharedValue(0);
	const offsetY = useSharedValue(0);
	const dragging = useSharedValue(false);

	const onOffsetChangedRef = useRef(onOffsetChanged);
	onOffsetChangedRef.current = onOffsetChanged;

	const notifyOffsetChanged = useCallback((finalX: number, finalY: number) => {
		onOffsetChangedRef.current?.(finalX, finalY);
	}, []);

	useEffect(() => {
		return () => {
			cancelAnimation(x);
			cancelAnimation(y);
		};
	}, [x, y]);

	const positionStyle = useAnimatedStyle(() => {
		return {
			position: 'absolute',
			left: x.value,
			top: y.value,
		};
	}, [x, y]);

	const shadowTransformStyle = useAnimatedStyle(() => {
		return {
			transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }],
		};
	}, [offsetX, offsetY]);

	const circleSizeStyle: StyleProp<ViewStyle> = useMemo(
		() => ({
			width: anchor.size,
			height: anchor.size,
			borderRadius: anchor.size / 2,
		}),
		[anchor.size],
	);

	const ballStyle: StyleProp<ViewStyle> = useMemo(
		() => ({
			width: anchor.size,
			height: anchor.size,
			borderRadius: anchor.size / 2,
			backgroundColor: '#181A20',
			overflow: 'hidden',
		}),
		[anchor.size],
	);

	const borderRingStyle: StyleProp<ViewStyle> = useMemo(
		() => ({
			borderRadius: anchor.size / 2,
			borderWidth: 1,
			borderColor: 'rgba(255, 255, 255, 0.16)',
		}),
		[anchor.size],
	);

	const dragGesture = useMemo(
		() =>
			Gesture.Pan()
				.minDistance(6)
				.onStart(() => {
					cancelAnimation(x);
					cancelAnimation(y);
					dragging.value = true;
				})
				.onUpdate(e => {
					offsetX.value = e.translationX;
					offsetY.value = e.translationY;
				})
				.onFinalize(() => {
					if (!dragging.value) {
						return;
					}
					dragging.value = false;

					const currentX = x.value + offsetX.value;
					const currentY = y.value + offsetY.value;
					const finalX =
						currentX > (windowWidth - anchor.size) / 2
							? windowWidth - anchor.size - GAP
							: GAP;
					const finalY = Math.min(Math.max(minY, currentY), maxY);

					x.value = currentX;
					y.value = currentY;
					offsetX.value = 0;
					offsetY.value = 0;
					x.value = withSpring(finalX, SPRING_CONFIG);
					y.value = withSpring(finalY, SPRING_CONFIG);

					runOnJS(notifyOffsetChanged)(finalX, finalY);
				}),
		[anchor.size, dragging, maxY, minY, notifyOffsetChanged, offsetX, offsetY, windowWidth, x, y],
	);

	return (
		<Animated.View style={positionStyle}>
			<GestureHandlerRootView>
				<GestureDetector gesture={dragGesture}>
					<Animated.View style={[styles.shadow, circleSizeStyle, shadowTransformStyle]}>
						<View style={ballStyle}>
							{children}
							<View
								style={[StyleSheet.absoluteFill, borderRingStyle]}
								pointerEvents="none"
							/>
						</View>
					</Animated.View>
				</GestureDetector>
			</GestureHandlerRootView>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	shadow: {
		boxShadow: '2px 2px 16px rgba(0, 0, 0, 0.4)',
	},
});
