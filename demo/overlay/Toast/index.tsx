import React, { useEffect } from 'react';
import {
	ActivityIndicator,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import Animated, {
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated';
import {
	createOverlayChannel,
	OverlayZIndex,
	type OverlayChannelComponentProps,
} from '@sdcx/overlay';

interface ToastConfig {
	message: string;
	duration?: number;
	position?: 'top' | 'center' | 'bottom';
	onPress?: () => void;
}

interface ToastState {
	id: number;
	message: string;
	position: 'top' | 'center' | 'bottom';
	onPress?: () => void;
}

interface LoadingState {
	message?: string;
}

function ToastView({ state, metrics }: OverlayChannelComponentProps<ToastState>) {
	const opacity = useSharedValue(0);

	useEffect(() => {
		opacity.value = 0;
		opacity.value = withTiming(1, { duration: 160 });
		return () => cancelAnimation(opacity);
	}, [opacity, state.id]);

	const animatedStyle = useAnimatedStyle(() => ({
		opacity: opacity.value,
	}));

	const { insets } = metrics;
	const alignStyle =
		state.position === 'top'
			? { justifyContent: 'flex-start' as const, paddingTop: (insets.top || 44) + 18 }
			: state.position === 'bottom'
			? { justifyContent: 'flex-end' as const, paddingBottom: (insets.bottom || 24) + 32 }
			: { justifyContent: 'center' as const };

	const pill = (
		<Animated.View style={[styles.box, animatedStyle]}>
			<View style={styles.dot} />
			<Text style={styles.message}>{state.message}</Text>
		</Animated.View>
	);

	return (
		<View style={[styles.container, alignStyle]} pointerEvents="box-none" collapsable={false}>
			{state.onPress ? (
				<Pressable onPress={state.onPress}>{pill}</Pressable>
			) : (
				<View pointerEvents="none" collapsable={false}>
					{pill}
				</View>
			)}
		</View>
	);
}

function LoadingView({ state }: OverlayChannelComponentProps<LoadingState>) {
	return (
		<View style={styles.loadingContainer} pointerEvents="auto" collapsable={false}>
			<View style={styles.loadingCard}>
				<ActivityIndicator size="large" color="#FFFFFF" />
				{state.message ? <Text style={styles.loadingText}>{state.message}</Text> : null}
			</View>
		</View>
	);
}

const toastShadow = Platform.select({
	ios: {
		shadowColor: '#0F172A',
		shadowOpacity: 0.24,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 8 },
	},
	android: {
		elevation: 8,
	},
	default: {},
});

const styles = StyleSheet.create({
	container: {
		flex: 1,
		alignItems: 'center',
		paddingHorizontal: 24,
	},
	box: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: 'rgba(24, 24, 27, 0.94)',
		paddingVertical: 11,
		paddingHorizontal: 18,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.12)',
		gap: 8,
		...toastShadow,
	},
	dot: {
		width: 6,
		height: 6,
		borderRadius: 3,
		backgroundColor: '#60A5FA',
	},
	message: {
		color: '#FFFFFF',
		fontSize: 14,
		fontWeight: '600',
	},
	loadingContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(15, 23, 42, 0.24)',
	},
	loadingCard: {
		minWidth: 112,
		maxWidth: 240,
		paddingHorizontal: 22,
		paddingVertical: 20,
		borderRadius: 18,
		backgroundColor: 'rgba(24, 24, 27, 0.92)',
		alignItems: 'center',
		gap: 10,
		...toastShadow,
	},
	loadingText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
		textAlign: 'center',
	},
});

const toastChannel = createOverlayChannel<ToastState>({
	key: '__overlay_toast__',
	component: ToastView,
	passThroughTouches: true,
	zIndex: OverlayZIndex.TOAST,
});

const loadingChannel = createOverlayChannel<LoadingState>({
	key: '__overlay_toast_loading__',
	component: LoadingView,
	passThroughTouches: false,
	zIndex: OverlayZIndex.BLOCKING,
	interceptBack: true,
});

let toastSerial = 0;
let hideTimer: ReturnType<typeof setTimeout> | undefined;

function clearToastTimer() {
	if (hideTimer !== undefined) {
		clearTimeout(hideTimer);
		hideTimer = undefined;
	}
}

function show(config: ToastConfig) {
	clearToastTimer();
	const id = ++toastSerial;
	const onPress = config.onPress
		? () => {
				clearToastTimer();
				toastChannel.hide();
				config.onPress?.();
		  }
		: undefined;

	toastChannel.show({
		id,
		message: config.message,
		position: config.position ?? 'center',
		onPress,
	});

	if (config.duration !== 0) {
		hideTimer = setTimeout(() => {
			if (toastChannel.getState()?.id === id) {
				toastChannel.hide();
			}
		}, config.duration ?? 2000);
	}
}

function text(message: string, duration = 2000) {
	loadingChannel.hide();
	show({ message, duration, position: 'center' });
}

function info(message: string, duration = 2000) {
	text(message, duration);
}

function loading(message?: string) {
	clearToastTimer();
	toastChannel.hide();
	loadingChannel.show({ message });
}

function hide() {
	clearToastTimer();
	toastChannel.hide();
	loadingChannel.hide();
}

const Toast = { show, text, info, loading, hide };

export function useToast() {
	return Toast;
}

export default Toast;
