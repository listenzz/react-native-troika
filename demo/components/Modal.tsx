import React, { PropsWithChildren } from 'react';
import { useNavigator } from 'hybrid-navigation';
import { Platform, Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { demoTheme } from './DemoKit';

interface ModalProps {
	cancelable?: boolean;
	style?: StyleProp<ViewStyle>;
}

export function Modal(props: PropsWithChildren<ModalProps>) {
	const { cancelable = true, style, children } = props;
	const navigator = useNavigator();

	const onPress = () => {
		if (cancelable) {
			navigator.closeSelf();
		}
	};

	return (
		<View style={styles.container}>
			<Pressable style={styles.overlay} onPress={onPress} />
			<View style={[styles.box, style]}>{children}</View>
		</View>
	);
}

const modalShadow = Platform.select({
	ios: {
		shadowColor: '#0F172A',
		shadowOpacity: 0.16,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 12 },
	},
	android: {
		elevation: 8,
	},
	default: {},
});

const styles = StyleSheet.create({
	container: {
		flex: 1,
		justifyContent: 'center',
	},
	overlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(15, 23, 42, 0.36)',
	},
	box: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 22,
		marginHorizontal: 32,
		minHeight: 168,
		overflow: 'hidden',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		...modalShadow,
	},
});
