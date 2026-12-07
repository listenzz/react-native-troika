import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
	cancelAnimation,
	Easing,
	Extrapolation,
	interpolate,
	interpolateColor,
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated';
import { useOverlayMetrics } from '@sdcx/overlay';
import { Anchor } from './types';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const MENU_RADIUS = 16;
const OPEN_DURATION = 220;
const CLOSE_DURATION = 200;
const ANCHOR_BG = '#181A20';
const MENU_BG = '#FFFFFF';

interface MenuProps {
	anchor: Anchor;
	menuHeight?: number;
	renderAnchor?: () => React.ReactNode;
	renderMenuContent?: (collapse: () => void) => React.ReactNode;
	onClose?: () => void;
}

export default function Menu({
	anchor,
	onClose,
	renderAnchor,
	renderMenuContent,
	menuHeight = 144,
}: MenuProps) {
	const { frame, insets } = useOverlayMetrics();
	const dims = useWindowDimensions();
	const windowWidth = frame.width > 0 ? frame.width : dims.width;
	const windowHeight = frame.height > 0 ? frame.height : dims.height;

	const menuWidth = Math.min(Math.max(280, windowWidth - 120), Math.max(anchor.size, windowWidth - 32));
	const menuLeft = (windowWidth - menuWidth) / 2;
	const minMenuTop = insets.top + 16;
	const maxMenuTop = Math.max(
		minMenuTop,
		windowHeight - menuHeight - Math.max(insets.bottom, 16) - 16,
	);
	const menuTop = Math.min(Math.max(anchor.y + 16, minMenuTop), maxMenuTop);
	const anchorRadius = anchor.size / 2;

	// 使用单一进度值驱动所有属性，确保位置、尺寸、圆角、遮罩与内容淡入淡出严格同帧同步
	const progress = useSharedValue(0);
	const closingRef = useRef(false);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	const maskAnimatedStyle = useAnimatedStyle(() => {
		return {
			opacity: progress.value,
		};
	}, [progress]);

	const cardAnimatedStyle = useAnimatedStyle(() => {
		const p = progress.value;
		return {
			position: 'absolute',
			left: interpolate(p, [0, 1], [anchor.x, menuLeft]),
			top: interpolate(p, [0, 1], [anchor.y, menuTop]),
			width: interpolate(p, [0, 1], [anchor.size, menuWidth]),
			height: interpolate(p, [0, 1], [anchor.size, menuHeight]),
			borderRadius: interpolate(p, [0, 1], [anchorRadius, MENU_RADIUS]),
		};
	}, [progress, anchor.x, anchor.y, anchor.size, anchorRadius, menuLeft, menuTop, menuWidth, menuHeight]);

	const contentAnimatedStyle = useAnimatedStyle(() => {
		const p = progress.value;
		return {
			borderRadius: interpolate(p, [0, 1], [anchorRadius, MENU_RADIUS]),
			backgroundColor: interpolateColor(p, [0, 0.45], [ANCHOR_BG, MENU_BG]),
		};
	}, [progress, anchorRadius]);

	const menuContentAnimatedStyle = useAnimatedStyle(() => {
		return {
			opacity: interpolate(progress.value, [0.28, 0.85], [0, 1], Extrapolation.CLAMP),
		};
	}, [progress]);

	const anchorAnimatedStyle = useAnimatedStyle(() => {
		const p = progress.value;
		return {
			opacity: interpolate(p, [0, 0.35], [1, 0], Extrapolation.CLAMP),
			borderRadius: interpolate(p, [0, 1], [anchorRadius, MENU_RADIUS]),
		};
	}, [progress, anchorRadius]);

	const finishClose = useCallback(() => {
		onCloseRef.current?.();
	}, []);

	// 收起
	const collapse = useCallback(() => {
		if (closingRef.current) {
			return;
		}
		closingRef.current = true;
		progress.value = withTiming(
			0,
			{
				duration: CLOSE_DURATION,
				easing: Easing.out(Easing.cubic),
			},
			finished => {
				if (finished) {
					runOnJS(finishClose)();
				}
			},
		);
	}, [finishClose, progress]);

	useEffect(() => {
		closingRef.current = false;
		progress.value = withTiming(1, {
			duration: OPEN_DURATION,
			easing: Easing.out(Easing.cubic),
		});
		return () => {
			cancelAnimation(progress);
		};
	}, [progress]);

	const _renderMenuContent = () => {
		if (renderMenuContent) {
			return renderMenuContent(collapse);
		}

		return null;
	};

	const _renderAnchor = () => {
		if (renderAnchor) {
			return renderAnchor();
		}

		return null;
	};

	return (
		<View style={styles.fill}>
			<AnimatedPressable style={[styles.mask, maskAnimatedStyle]} onPress={collapse} />
			<Animated.View style={[styles.shadow, cardAnimatedStyle]}>
				<Animated.View style={[StyleSheet.absoluteFill, styles.content, contentAnimatedStyle]}>
					<Animated.View
						style={[
							styles.menuContent,
							{ width: menuWidth, height: menuHeight },
							menuContentAnimatedStyle,
						]}
					>
						{_renderMenuContent()}
					</Animated.View>
					<Animated.View
						style={[StyleSheet.absoluteFill, styles.anchorOverlay, anchorAnimatedStyle]}
						pointerEvents="none"
					>
						{_renderAnchor()}
					</Animated.View>
				</Animated.View>
			</Animated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	mask: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		backgroundColor: 'rgba(15, 23, 42, 0.32)',
	},
	shadow: {
		boxShadow: '2px 2px 16px rgba(0, 0, 0, 0.15)',
	},
	content: {
		overflow: 'hidden',
	},
	menuContent: {
		position: 'absolute',
		top: 0,
		left: 0,
	},
	anchorOverlay: {
		borderWidth: 1,
		borderColor: 'rgba(255, 255, 255, 0.16)',
	},
});
