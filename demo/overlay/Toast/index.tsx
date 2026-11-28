import React from 'react';
import { AppRegistry, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Overlay, OverlayProps } from '@sdcx/overlay';

interface ToastProps {
	message: string;
	duration?: number;
	position?: 'top' | 'center' | 'bottom';
	onPress: () => void;
}

function ToastView({ overlayId, passThroughTouches, insets }: OverlayProps) {
	const props = propsMap.get(overlayId);
	const { message, position = 'center', onPress } = props || {};
	const alignStyle =
		position === 'top'
			? { justifyContent: 'flex-start' as const, paddingTop: (insets?.top || 44) + 18 }
			: position === 'bottom'
			? { justifyContent: 'flex-end' as const, paddingBottom: (insets?.bottom || 24) + 32 }
			: { justifyContent: 'center' as const };

	return (
		<View
			style={[styles.container, alignStyle]}
			pointerEvents={passThroughTouches ? 'box-none' : 'auto'}
		>
			<Pressable style={styles.box} onPress={onPress}>
				<View style={styles.dot} />
				<Text style={styles.message}>{message}</Text>
			</Pressable>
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
		backgroundColor: 'rgba(15, 23, 42, 0.92)',
		paddingVertical: 12,
		paddingHorizontal: 18,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.14)',
		gap: 8,
		...toastShadow,
	},
	dot: {
		width: 7,
		height: 7,
		borderRadius: 3.5,
		backgroundColor: '#34D399',
	},
	message: {
		color: '#FFFFFF',
		fontSize: 14,
		fontWeight: '600',
	},
});

function registerIfNeeded() {
	if (AppRegistry.getAppKeys().includes('__overlay_toast__')) {
		return;
	}
	AppRegistry.registerComponent('__overlay_toast__', () => ToastView);
}

let key = 0;

function showInternal() {
	registerIfNeeded();
	key += 1;
	Overlay.show('__overlay_toast__', { passThroughTouches: true, overlayId: key });
	return key;
}

function hideInternal(overlayId: number) {
	propsMap.delete(overlayId);
	Overlay.hide('__overlay_toast__', overlayId);
}

const propsMap = new Map<number, ToastProps>();

interface ToastConfig {
	message: string;
	duration?: number;
	position?: 'top' | 'center' | 'bottom';
	onPress?: () => void;
}

const Toast = {
	show: (config: ToastConfig) => {
		const id = showInternal();
		const params = {
			...config,
			onPress: () => {
				if (config.onPress) {
					hideInternal(id);
					config.onPress();
				}
			},
		};
		propsMap.set(id, params);

		if (config.duration) {
			setTimeout(() => {
				hideInternal(id);
			}, config.duration);
		}
	},
};

export default Toast;
