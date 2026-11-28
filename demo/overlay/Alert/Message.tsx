import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { demoTheme } from '../../components/DemoKit';

interface MessageProps {
	message: string;
}

export default function Message({ message }: MessageProps) {
	return (
		<View style={styles.box}>
			<Text style={styles.message}>{message}</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	box: {
		marginTop: 8,
		paddingHorizontal: 4,
	},
	message: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
		textAlign: 'center',
	},
});
