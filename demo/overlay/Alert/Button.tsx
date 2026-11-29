import React from 'react';
import { StyleSheet, Text, ViewProps, TextStyle, StyleProp, Pressable } from 'react-native';
import { demoTheme } from '../../components/demoTheme';

interface Props extends ViewProps {
	onPress: () => void;
	text: string;
	primary?: boolean;
	textStyle?: StyleProp<TextStyle>;
}

export default function Button({ style, text, primary = false, onPress, textStyle }: Props) {
	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				primary && styles.primaryButton,
				pressed && styles.pressed,
				style,
			]}
		>
			<Text style={[styles.text, primary && styles.primaryText, textStyle]}>{text}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		height: 44,
		flex: 1,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	primaryButton: {
		backgroundColor: demoTheme.colors.accent,
	},
	pressed: {
		opacity: 0.82,
	},
	text: {
		fontSize: 15,
		color: demoTheme.colors.text,
		fontWeight: '600',
	},
	primaryText: {
		color: '#FFFFFF',
		fontWeight: '700',
	},
});
