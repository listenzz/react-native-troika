import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Switch } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Hoverball from './Hoverball';
import { DemoPanel, DemoPill, DemoScreen, demoTheme, demoTint } from '../components/DemoKit';

function FloatingBall() {
	const [enabled, setEnabled] = React.useState(false);

	useEffect(() => {
		enabled ? Hoverball.show() : Hoverball.hide();
	}, [enabled]);

	return (
		<DemoScreen
			title="Hoverball"
			subtitle="可自由拖动、自动贴边吸附的全局悬浮菜单"
			eyebrow="Overlay"
			accentColor={demoTheme.colors.violet}
		>
			<DemoPanel>
				<View style={styles.row}>
					<View style={styles.copy}>
						<View style={styles.titleRow}>
							<Text style={styles.title}>悬浮入口</Text>
							<DemoPill
								label={enabled ? '已开启' : '未开启'}
								color={enabled ? demoTheme.colors.violet : demoTheme.colors.muted}
							/>
						</View>
						<Text style={styles.caption}>
							开启后可拖动悬浮球至屏幕边缘，点击即可展开快捷菜单。
						</Text>
					</View>
					<Switch
						value={enabled}
						onValueChange={setEnabled}
						trackColor={{
							false: demoTheme.colors.line,
							true: demoTint(demoTheme.colors.violet, '40'),
						}}
						thumbColor={enabled ? demoTheme.colors.violet : '#FFFFFF'}
					/>
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(FloatingBall);

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	copy: {
		flex: 1,
		minWidth: 0,
		marginRight: 16,
	},
	titleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 17,
		lineHeight: 23,
		fontWeight: '700',
	},
	caption: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 6,
	},
});
