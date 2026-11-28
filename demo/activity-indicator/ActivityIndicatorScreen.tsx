import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import ActivityIndicator from '@sdcx/activity-indicator';
import { withNavigationItem } from 'hybrid-navigation';
import { DemoPanel, DemoPill, DemoScreen, demoTheme, demoTint } from '../components/DemoKit';

const SWATCHES = [
	demoTheme.colors.indigo,
	demoTheme.colors.blue,
	demoTheme.colors.cyan,
	demoTheme.colors.green,
	demoTheme.colors.rose,
	demoTheme.colors.amber,
];

function ActivityIndicatorScreen() {
	const [animating, setAnimating] = useState(true);
	const [size, setSize] = useState<'small' | 'large'>('large');
	const [color, setColor] = useState(demoTheme.colors.indigo);

	return (
		<DemoScreen
			title="Activity Indicator"
			subtitle="实时调试加载指示器的尺寸、色彩与播放状态"
			eyebrow="Loading"
			accentColor={demoTheme.colors.blue}
		>
			<DemoPanel>
				<View style={styles.previewHeader}>
					<Text style={styles.sectionTitle}>交互调试台</Text>
					<DemoPill
						label={animating ? '运行中' : '已暂停'}
						color={animating ? color : demoTheme.colors.muted}
					/>
				</View>
				<View style={styles.stage}>
					<ActivityIndicator size={size} color={color} animating={animating} />
				</View>
				<View style={styles.controlRow}>
					<Text style={styles.controlLabel}>动画状态</Text>
					<Switch
						value={animating}
						onValueChange={setAnimating}
						trackColor={{ false: demoTheme.colors.line, true: demoTint(color, '40') }}
						thumbColor={animating ? color : '#FFFFFF'}
					/>
				</View>
				<View style={styles.controlRow}>
					<Text style={styles.controlLabel}>尺寸规格</Text>
					<View style={styles.sizeGroup}>
						{(['small', 'large'] as const).map(item => {
							const active = size === item;
							return (
								<Pressable
									key={item}
									onPress={() => setSize(item)}
									style={[
										styles.sizePill,
										active && { backgroundColor: demoTint(color, '18') },
									]}
								>
									<Text style={[styles.sizeText, active && { color }]}>
										{item === 'small' ? 'Small' : 'Large'}
									</Text>
								</Pressable>
							);
						})}
					</View>
				</View>
				<View style={[styles.controlRow, styles.controlRowLast]}>
					<Text style={styles.controlLabel}>主题配色</Text>
					<View style={styles.swatches}>
						{SWATCHES.map(swatch => {
							const selected = swatch === color;
							return (
								<Pressable
									key={swatch}
									onPress={() => setColor(swatch)}
									style={[
										styles.swatchRing,
										selected && { borderColor: swatch },
									]}
								>
									<View style={[styles.swatchDot, { backgroundColor: swatch }]} />
								</Pressable>
							);
						})}
					</View>
				</View>
			</DemoPanel>

			<View style={styles.grid}>
				<DemoPanel style={styles.sample}>
					<View style={styles.sampleStage}>
						<ActivityIndicator />
					</View>
					<Text style={styles.label}>Default</Text>
				</DemoPanel>
				<DemoPanel style={styles.sample}>
					<View style={styles.sampleStage}>
						<ActivityIndicator size="large" />
					</View>
					<Text style={styles.label}>Large</Text>
				</DemoPanel>
				<DemoPanel style={styles.sample}>
					<View style={styles.sampleStage}>
						<ActivityIndicator size="small" color={demoTheme.colors.indigo} />
					</View>
					<Text style={styles.label}>Tinted</Text>
				</DemoPanel>
				<DemoPanel style={styles.sample}>
					<View style={styles.sampleStage}>
						<ActivityIndicator
							size="large"
							color={demoTheme.colors.green}
							animating={false}
						/>
					</View>
					<Text style={styles.label}>Paused</Text>
				</DemoPanel>
			</View>
		</DemoScreen>
	);
}

export default withNavigationItem({})(ActivityIndicatorScreen);

const styles = StyleSheet.create({
	previewHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 14,
	},
	sectionTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
	},
	stage: {
		height: 112,
		borderRadius: 16,
		backgroundColor: demoTheme.colors.background,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 14,
	},
	controlRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingVertical: 11,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	controlRowLast: {
		borderBottomWidth: 0,
		paddingBottom: 2,
	},
	controlLabel: {
		color: demoTheme.colors.text,
		fontSize: 14,
		fontWeight: '600',
	},
	sizeGroup: {
		flexDirection: 'row',
		gap: 8,
	},
	sizePill: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	sizeText: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		fontWeight: '700',
	},
	swatches: {
		flexDirection: 'row',
		gap: 8,
	},
	swatchRing: {
		width: 28,
		height: 28,
		borderRadius: 14,
		borderWidth: 2,
		borderColor: 'transparent',
		alignItems: 'center',
		justifyContent: 'center',
	},
	swatchDot: {
		width: 18,
		height: 18,
		borderRadius: 9,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
	},
	sample: {
		width: '48.2%',
		minHeight: 132,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sampleStage: {
		height: 44,
		alignItems: 'center',
		justifyContent: 'center',
	},
	label: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 18,
		fontWeight: '700',
		marginTop: 12,
	},
});
