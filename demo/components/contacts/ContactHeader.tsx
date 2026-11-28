import React from 'react';
import { Text, StyleSheet, View } from 'react-native';
import { demoTheme } from '../DemoKit';

const ContactHeader = () => {
	return (
		<View style={styles.header}>
			<Text style={styles.headerTitle}>通讯录联系人</Text>
			<Text style={styles.headerSub}>演示大列表在嵌套与面板中的顺滑滚动</Text>
		</View>
	);
};

export default ContactHeader;

const styles = StyleSheet.create({
	header: {
		backgroundColor: demoTheme.colors.surface,
		paddingHorizontal: 16,
		paddingTop: 16,
		paddingBottom: 12,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	headerTitle: {
		color: demoTheme.colors.text,
		fontSize: 18,
		fontWeight: '800',
		letterSpacing: -0.2,
	},
	headerSub: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
});
