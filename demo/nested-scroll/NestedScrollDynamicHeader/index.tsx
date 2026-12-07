import { withNavigationItem } from 'hybrid-navigation';
import React, { useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import PagerView from '@sdcx/pager-view';
import TabBar from '../../components/TabBar';
import usePagerView from '../../components/usePagerView';
import Contacts from '../../components/contacts/Contacts';
import ContactsSectionList from '../../components/contacts/ContactsSectionList';
import { FlatListPage } from '../../components/FlatListPage';
import { ScrollViewPage } from '../../components/ScrollViewPage';
import { DemoPill, DemoSafeAreaView, DemoTopBar, demoTheme } from '../../components/DemoKit';

const AnimatedPagerView = Animated.createAnimatedComponent<typeof PagerView>(PagerView);

const TABS = ['阅读', '联系人', '精选列表', '分组通讯录', '轻卡片', '长文指南'] as const;
const INITIAL_PAGE = 1;

export function NestedScrollDynamicHeader() {
	const [height, setHeight] = useState(112);
	const [visible, setVisible] = useState(false);

	const {
		pagerRef,
		setPage,
		page,
		position,
		offset,
		isIdle,
		onPageScroll,
		onPageSelected,
		onPageScrollStateChanged,
	} = usePagerView(INITIAL_PAGE);

	return (
		<DemoSafeAreaView edges={['top']}>
			<DemoTopBar
				title="动态头部多标签"
				subtitle={`initialPage=${INITIAL_PAGE} · 当前 ${TABS[page] ?? TABS[0]}`}
			/>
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
							onPress={() => setVisible(v => !v)}
						/>
						<HeaderAction
							title="随机改变高度"
							last
							onPress={() => setHeight(Math.round(64 + Math.random() * 320))}
						/>
					</View>
				</NestedScrollViewHeader>

				<View style={styles.pagerShell}>
					<TabBar
						tabs={[...TABS]}
						onTabPress={index => setPage(index, true)}
						position={position}
						offset={offset}
						page={page}
						isIdle={isIdle}
					/>
					<AnimatedPagerView
						ref={pagerRef}
						style={styles.pager}
						initialPage={INITIAL_PAGE}
						overdrag
						overScrollMode="always"
						onPageScroll={onPageScroll}
						onPageSelected={onPageSelected}
						onPageScrollStateChanged={onPageScrollStateChanged}
					>
						<ScrollViewPage key="article" />
						<Contacts key="contacts" />
						<FlatListPage key="flatlist" />
						<ContactsSectionList key="sections" />
						<ShortSummaryPage key="summary" />
						<ScrollViewPage key="guide" />
					</AnimatedPagerView>
				</View>
			</NestedScrollView>
		</DemoSafeAreaView>
	);
}

function ShortSummaryPage() {
	return (
		<ScrollView
			nestedScrollEnabled
			style={styles.summaryScroll}
			contentContainerStyle={styles.summaryContent}
		>
			<View style={styles.summaryCard}>
				<Text style={styles.summaryTitle}>短内容分页协同</Text>
				<Text style={styles.summaryDesc}>
					本页内容高度不足整屏，用于核验动态头部折叠/展开后，切换至短内容页再回到长列表页时，外层
					NestedScrollView 与 @sdcx/pager-view 的活跃滚动探测与偏移保持稳定。
				</Text>
			</View>
		</ScrollView>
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
	pagerShell: {
		flex: 1,
		overflow: 'hidden',
	},
	pager: {
		flex: 1,
	},
	summaryScroll: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	summaryContent: {
		padding: 16,
	},
	summaryCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 16,
		padding: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 8,
	},
	summaryTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
	},
	summaryDesc: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
	},
});

export default withNavigationItem({})(NestedScrollDynamicHeader);
