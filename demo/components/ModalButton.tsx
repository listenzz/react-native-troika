import React from 'react';
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, ViewStyle } from 'react-native';

interface ModalButtonProps {
	text: string;
	onPress?: () => void;
	buttonStyle?: StyleProp<ViewStyle>;
	textStyle?: StyleProp<TextStyle>;
}

export default function ModalButton(props: ModalButtonProps) {
	const { text, onPress, buttonStyle, textStyle } = props;
	return (
		<Pressable
			style={({ pressed }) => [styles.button, buttonStyle, pressed && styles.pressed]}
			onPress={onPress}
		>
			<Text style={[styles.text, textStyle]}>{text}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pressed: {
		backgroundColor: '#F8FAFC',
	},
	text: {
		fontSize: 16,
	},
});
