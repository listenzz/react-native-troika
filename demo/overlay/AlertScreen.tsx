import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Alert from './Alert';
import { DemoButton, DemoPanel, DemoPill, DemoScreen, demoTheme } from '../components/DemoKit';

function AlertScreen() {
	const [result, setResult] = useState('');

	return (
		<DemoScreen
			title="Alert"
			subtitle="独立于导航栈的原生顶层确认对话框"
			eyebrow="Overlay"
			accentColor={demoTheme.colors.rose}
		>
			<DemoPanel>
				<Text style={styles.title}>确认弹窗预览</Text>
				<Text style={styles.caption}>
					弹出原生顶层遮罩与弹性卡片，屏蔽底层触摸直到用户完成操作。
				</Text>
				<DemoButton
					title="弹出确认对话框"
					accentColor={demoTheme.colors.rose}
					style={styles.button}
					onPress={() => {
						Alert.alert(
							'确认发布更新？',
							'新版本配置将立即生效，所有已连接设备将在下一次同步时拉取最新参数。',
							[
								{
									text: '取消',
									onPress: () => {
										setResult('已取消');
									},
								},
								{
									text: '确认发布',
									primary: true,
									onPress: () => {
										setResult('已确认发布');
									},
								},
							],
						);
					}}
				/>
			</DemoPanel>
			<DemoPanel style={styles.resultPanel}>
				<View>
					<Text style={styles.resultLabel}>最近操作结果</Text>
					<Text style={styles.resultHint}>点击上方按钮后实时更新</Text>
				</View>
				<DemoPill
					label={result || '等待触发'}
					color={
						result === '已确认发布'
							? demoTheme.colors.green
							: result === '已取消'
							? demoTheme.colors.muted
							: demoTheme.colors.rose
					}
				/>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(AlertScreen);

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
	button: {
		marginTop: 18,
	},
	resultPanel: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	resultLabel: {
		color: demoTheme.colors.text,
		fontSize: 15,
		lineHeight: 20,
		fontWeight: '700',
	},
	resultHint: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
});
