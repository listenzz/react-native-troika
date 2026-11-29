import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { demoTheme } from '../../components/demoTheme';

interface ButtonProps {
	onPress?: () => void;
	text: string;
	active?: boolean;
}

export default function Button({ onPress, text, active = false }: ButtonProps) {
	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [
				styles.button,
				active && styles.buttonActive,
				pressed && styles.pressed,
			]}
		>
			<Text style={[styles.text, active && styles.textActive]}>{text}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		height: 34,
		paddingHorizontal: 14,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
		justifyContent: 'center',
		alignItems: 'center',
		marginRight: 8,
	},
	buttonActive: {
		backgroundColor: demoTheme.colors.accent,
	},
	pressed: {
		opacity: 0.78,
	},
	text: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	textActive: {
		color: '#FFFFFF',
	},
});
