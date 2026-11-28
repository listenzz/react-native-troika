import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Toast from './Toast';
import { DemoButton, DemoPanel, DemoScreen, demoTheme } from '../components/DemoKit';

function ToastScreen() {
	return (
		<DemoScreen
			title="Toast"
			subtitle="穿透点击的轻量级短时提示浮层"
			eyebrow="Overlay"
			accentColor={demoTheme.colors.green}
		>
			<DemoPanel>
				<Text style={styles.title}>多位置提示预览</Text>
				<Text style={styles.caption}>
					持续 2000ms 自动消失，浮层显示期间底层页面依然可以自由交互。
				</Text>
				<View style={styles.actions}>
					<DemoButton
						title="顶部提示"
						accentColor={demoTheme.colors.green}
						onPress={() => {
							Toast.show({
								message: '已同步最新配置',
								position: 'top',
								duration: 2000,
							});
						}}
					/>
					<DemoButton
						title="居中提示"
						variant="secondary"
						onPress={() => {
							Toast.show({
								message: '操作已完成 · 2000ms',
								position: 'center',
								duration: 2000,
							});
						}}
					/>
					<DemoButton
						title="底部提示"
						variant="outline"
						accentColor={demoTheme.colors.green}
						onPress={() => {
							Toast.show({
								message: '已保存到本地草稿',
								position: 'bottom',
								duration: 2000,
							});
						}}
					/>
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(ToastScreen);

const styles = StyleSheet.create({
	title: {
		color: demoTheme.colors.text,
		fontSize: 18,
		lineHeight: 24,
		fontWeight: '700',
	},
	caption: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
		marginTop: 6,
	},
	actions: {
		marginTop: 18,
		gap: 10,
	},
});
