import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextStyle, ViewStyle } from 'react-native';
import { demoTheme } from './DemoKit';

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
		height: 48,
		backgroundColor: demoTheme.colors.indigo,
		justifyContent: 'center',
		alignItems: 'center',
		borderRadius: 14,
		paddingHorizontal: 18,
	},
	pressIn: {
		opacity: 0.85,
		transform: [{ scale: 0.985 }],
	},
	title: {
		color: '#FFFFFF',
		fontSize: 15,
		lineHeight: 20,
		fontWeight: '700',
		letterSpacing: -0.1,
	},
});
