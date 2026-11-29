import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated';
import { Overlay, OverlayZIndex } from '@sdcx/overlay';
import { demoTheme } from '../../components/DemoKit';
import Title from './Title';
import Message from './Message';
import Button from './Button';

interface AlertButton {
	onPress: () => void;
	text: string;
	primary?: boolean;
}

interface AlertDialogProps {
	title: string;
	message: string;
	buttons: AlertButton[];
}

function AlertDialog({ title, message, buttons }: AlertDialogProps) {
	const opacity = useSharedValue(0);
	const scale = useSharedValue(0.94);

	useEffect(() => {
		opacity.value = withTiming(1, { duration: 180 });
		scale.value = withSpring(1, { damping: 18, stiffness: 260 });
		return () => {
			cancelAnimation(opacity);
			cancelAnimation(scale);
		};
	}, [opacity, scale]);

	const maskStyle = useAnimatedStyle(() => ({
		opacity: opacity.value,
	}));

	const boxStyle = useAnimatedStyle(() => ({
		opacity: opacity.value,
		transform: [{ scale: scale.value }],
	}));

	return (
		<View style={styles.container} pointerEvents="auto">
			<Animated.View style={[styles.mask, StyleSheet.absoluteFill, maskStyle]} />
			<Animated.View style={[styles.box, boxStyle]}>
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

const Alert = {
	alert(title: string, message: string, buttons: AlertButton[]) {
		let overlayKey = '';
		const close = () => {
			if (overlayKey) {
				Overlay.hide(overlayKey);
			}
		};
		const wrappedButtons = buttons.map(button => ({
			...button,
			onPress: () => {
				close();
				button.onPress();
			},
		}));
		overlayKey = Overlay.show(
			<AlertDialog title={title} message={message} buttons={wrappedButtons} />,
			{
				passThroughTouches: false,
				zIndex: OverlayZIndex.BLOCKING,
				interceptBack: true,
				onHardwareBackPress: close,
			},
		);
	},
};

export default Alert;
