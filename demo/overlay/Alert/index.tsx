import React, { useEffect, useRef } from 'react';
import { Animated, AppRegistry, Platform, StyleSheet, View } from 'react-native';
import { Overlay, OverlayProps } from '@sdcx/overlay';
import { demoTheme } from '../../components/DemoKit';
import Title from './Title';
import Message from './Message';
import Button from './Button';

interface AlertButton {
	onPress: () => void;
	text: string;
	primary?: boolean;
}

interface AlertProps {
	title: string;
	message: string;
	buttons: AlertButton[];
}

function ModalBase({ overlayId, passThroughTouches }: OverlayProps) {
	const opacity = useRef(new Animated.Value(0)).current;
	const scale = useRef(new Animated.Value(0.94)).current;

	useEffect(() => {
		Animated.parallel([
			Animated.timing(opacity, {
				useNativeDriver: true,
				duration: 180,
				toValue: 1,
			}),
			Animated.spring(scale, {
				useNativeDriver: true,
				speed: 24,
				bounciness: 5,
				toValue: 1,
			}),
		]).start();
	}, [opacity, scale]);

	const props = propsMap.get(overlayId);
	const { title, message, buttons } = props!;

	return (
		<View style={styles.container} pointerEvents={passThroughTouches ? 'box-none' : 'auto'}>
			<Animated.View style={[styles.mask, StyleSheet.absoluteFill, { opacity }]} />
			<Animated.View style={[styles.box, { opacity, transform: [{ scale }] }]}>
				<Title title={title} />
				<Message message={message} />
				<View style={styles.ops}>
					{buttons.map((button, index) => {
						const isPrimary =
							button.primary ?? (buttons.length > 1 && index === buttons.length - 1);
						return (
							<Button
								key={index}
								text={button.text}
								primary={isPrimary}
								onPress={button.onPress}
								style={index !== 0 ? styles.buttonGap : undefined}
							/>
						);
					})}
				</View>
			</Animated.View>
		</View>
	);
}

const dialogShadow = Platform.select({
	ios: {
		shadowColor: '#0F172A',
		shadowOpacity: 0.2,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 12 },
	},
	android: {
		elevation: 10,
	},
	default: {},
});

const styles = StyleSheet.create({
	container: {
		flex: 1,
		justifyContent: 'center',
	},
	mask: {
		backgroundColor: 'rgba(15, 23, 42, 0.45)',
	},
	box: {
		marginHorizontal: 30,
		paddingTop: 22,
		paddingBottom: 18,
		paddingHorizontal: 20,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 22,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		...dialogShadow,
	},
	ops: {
		flexDirection: 'row',
		marginTop: 22,
	},
	buttonGap: {
		marginLeft: 10,
	},
});

function registerIfNeeded() {
	if (AppRegistry.getAppKeys().includes('__overlay_alert__')) {
		return;
	}
	AppRegistry.registerComponent('__overlay_alert__', () => ModalBase);
}

let key = 0;

function showInternal() {
	registerIfNeeded();
	key += 1;
	Overlay.show('__overlay_alert__', { passThroughTouches: false, overlayId: key });
	return key;
}

function hideInternal(overlayId: number) {
	propsMap.delete(overlayId);
	Overlay.hide('__overlay_alert__', overlayId);
}

const propsMap = new Map<number, AlertProps>();

const Alert = {
	alert(title: string, message: string, buttons: AlertButton[]) {
		const overlayId = showInternal();
		const params = {
			title,
			message,
			buttons: buttons.map(button => ({
				...button,
				onPress: () => {
					hideInternal(overlayId);
					button.onPress();
				},
			})),
		};
		propsMap.set(overlayId, params);
	},
};

export default Alert;
