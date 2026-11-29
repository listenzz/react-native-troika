import { withNavigationItem } from 'hybrid-navigation';
import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import TabView from '../../components/tabview';
import { DemoPill, DemoSafeAreaView, DemoTopBar, demoTheme } from '../../components/DemoKit';

export function NestedScrollTabView() {
	const [height, setHeight] = useState(84);

	useEffect(() => {
		setHeight(Math.round(72 + Math.random() * 140));
	}, []);

	const [visible, setVisible] = useState(false);

	return (
		<DemoSafeAreaView edges={['top']}>
			<DemoTopBar title="NestedScroll + TabView" subtitle="动态头部高度与多标签联动" />
			<NestedScrollView style={styles.nested}>
				<NestedScrollViewHeader>
					<Image
						source={require('assets/cover.jpg')}
						style={styles.image}
						resizeMode="cover"
					/>
					<View style={styles.fullWidth}>
						{visible && (
							<View style={styles.previewBand}>
								<Text style={styles.bandTitle}>可折叠扩展区块</Text>
								<DemoPill label="100pt" color={demoTheme.colors.text} />
							</View>
						)}
						<View style={[styles.dynamicBand, { height }]}>
							<Text style={styles.dynamicTitle}>动态高度区域</Text>
							<Text style={styles.dynamicMeta}>{Math.round(height)} pt</Text>
						</View>
					</View>
					<View style={styles.actionRow}>
						<HeaderAction
							title={visible ? '隐藏扩展区' : '显示扩展区'}
							variant="secondary"
							onPress={() => {
								setVisible(!visible);
							}}
						/>
						<HeaderAction
							title="随机改变高度"
							last
							onPress={() => {
								setHeight(Math.round(64 + Math.random() * 320));
							}}
						/>
					</View>
				</NestedScrollViewHeader>
				<TabView />
			</NestedScrollView>
		</DemoSafeAreaView>
	);
}

function HeaderAction({
	title,
	variant = 'primary',
	last = false,
	onPress,
}: {
	title: string;
	variant?: 'primary' | 'secondary';
	last?: boolean;
	onPress: () => void;
}) {
	const isSecondary = variant === 'secondary';
	return (
		<Pressable
			style={({ pressed }) => [
				styles.actionButton,
				isSecondary && styles.actionButtonSecondary,
				!last && styles.actionButtonSpacing,
				pressed && styles.pressed,
			]}
			onPress={onPress}
		>
			<Text
				style={[styles.actionText, isSecondary && styles.actionTextSecondary]}
				numberOfLines={1}
			>
				{title}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	nested: {
		backgroundColor: demoTheme.colors.background,
	},
	image: {
		height: 160,
		width: '100%',
	},
	fullWidth: {
		width: '100%',
		paddingHorizontal: 16,
		paddingTop: 12,
		gap: 10,
		backgroundColor: demoTheme.colors.surface,
	},
	previewBand: {
		height: 100,
		borderRadius: 14,
		backgroundColor: demoTheme.colors.background,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		paddingHorizontal: 16,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	bandTitle: {
		color: demoTheme.colors.text,
		fontSize: 14,
		fontWeight: '600',
	},
	dynamicBand: {
		minHeight: 56,
		borderRadius: 14,
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 16,
	},
	dynamicTitle: {
		color: demoTheme.colors.text,
		fontSize: 13,
		fontWeight: '600',
	},
	dynamicMeta: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
		fontVariant: ['tabular-nums'],
	},
	actionRow: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	actionButton: {
		flex: 1,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: demoTheme.colors.accent,
		borderRadius: 10,
	},
	actionButtonSecondary: {
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	actionButtonSpacing: {
		marginRight: 10,
	},
	actionText: {
		color: '#FFFFFF',
		fontSize: 14,
		fontWeight: '700',
	},
	actionTextSecondary: {
		color: demoTheme.colors.text,
	},
	pressed: {
		opacity: 0.82,
	},
});

export default withNavigationItem({})(NestedScrollTabView);
