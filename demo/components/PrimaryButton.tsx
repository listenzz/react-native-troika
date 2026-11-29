import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextStyle, ViewStyle } from 'react-native';
import { demoTheme } from './demoTheme';

interface PrimayButtonProps {
	style?: ViewStyle;
	textStyle?: TextStyle;
	onPress?: () => void;
	text: string;
}

export default function PrimaryButton(props: PrimayButtonProps) {
	const { text, onPress, style, textStyle } = props;
	const [pressed, setPressed] = useState(false);

	return (
		<Pressable
			style={[styles.button, pressed && styles.pressIn, style]}
			onPress={onPress}
			onPressIn={() => setPressed(true)}
			onPressOut={() => setPressed(false)}
		>
			<Text style={[styles.title, textStyle]}>{text}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		height: 46,
		backgroundColor: demoTheme.colors.accent,
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 12,
		paddingHorizontal: 18,
	},
	pressIn: {
		opacity: 0.82,
	},
	title: {
		color: '#FFFFFF',
		fontSize: 14.5,
		lineHeight: 20,
		fontWeight: '600',
		letterSpacing: -0.1,
	},
});
