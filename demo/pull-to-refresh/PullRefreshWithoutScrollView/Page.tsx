import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PrimaryButton from '../../components/PrimaryButton';
import { demoTheme } from '../../components/DemoKit';

export default function Page({ indexLabel = '01' }: { indexLabel?: string }) {
	const [count, setCount] = useState(0);
	const onPress = () => {
		setCount(v => v + 1);
		console.log('click test');
	};
	return (
		<View style={styles.container}>
			<View style={styles.card}>
				<Text style={styles.kicker}>PAGE {indexLabel}</Text>
				<Text style={styles.title}>非滚动容器下拉刷新</Text>
				<Text style={styles.desc}>
					支持在任意位置下拉触发刷新，同时保持横向翻页与按钮点击响应流畅。
				</Text>
				<PrimaryButton
					style={styles.button}
					onPress={onPress}
					text={count > 0 ? `点击响应正常 (${count})` : '测试按钮交互'}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		width: '100%',
		height: '100%',
		justifyContent: 'center',
		zIndex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	card: {
		marginHorizontal: 24,
		padding: 24,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
	},
	kicker: {
		color: demoTheme.colors.subtle,
		fontSize: 11,
		fontWeight: '600',
		letterSpacing: 1.1,
		marginBottom: 8,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 20,
		fontWeight: '700',
		letterSpacing: -0.3,
	},
	desc: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
		marginTop: 8,
		marginBottom: 24,
	},
	button: {
		width: '100%',
	},
});
