import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { demoTheme } from '../DemoKit';

interface ContactSectionHeaderProps {
	title: string;
}

const ContactSectionHeader = ({ title }: ContactSectionHeaderProps) => {
	return (
		<View style={styles.header}>
			<Text style={styles.headerTitle}>{title}</Text>
		</View>
	);
};

export default ContactSectionHeader;

const styles = StyleSheet.create({
	header: {
		backgroundColor: demoTheme.colors.background,
		paddingHorizontal: 16,
		paddingVertical: 6,
	},
	headerTitle: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.5,
	},
});
