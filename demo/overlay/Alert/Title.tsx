import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { demoTheme } from '../../components/DemoKit';

interface TitleProps {
	title: string;
}

export default function Title({ title }: TitleProps) {
	return <Text style={styles.title}>{title}</Text>;
}

const styles = StyleSheet.create({
	title: {
		color: demoTheme.colors.text,
		fontSize: 18,
		fontWeight: '700',
		lineHeight: 24,
		textAlign: 'center',
		letterSpacing: -0.2,
	},
});
