import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export const HeaderComponent = () => (
	<View style={styles.container}>
		<View style={styles.badge}>
			<Text style={styles.title}>NestedScroll · Parallax</Text>
			<Text style={styles.subtitle}>视差头图与导航栏渐变联动</Text>
		</View>
	</View>
);

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: 'transparent',
		alignItems: 'center',
		justifyContent: 'flex-end',
		paddingBottom: 22,
	},
	badge: {
		alignItems: 'center',
		paddingHorizontal: 18,
		paddingVertical: 10,
		borderRadius: 16,
		backgroundColor: 'rgba(24, 24, 27, 0.56)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.22)',
	},
	title: {
		color: '#FFFFFF',
		fontSize: 16,
		fontWeight: '700',
		letterSpacing: -0.2,
	},
	subtitle: {
		color: 'rgba(255, 255, 255, 0.8)',
		fontSize: 12,
		marginTop: 2,
	},
});
