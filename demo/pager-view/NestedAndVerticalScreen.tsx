import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import PagerView from '@sdcx/pager-view';
import { DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../components/DemoKit';

type Mode = 'nested' | 'vertical';

const INNER_CARDS = ['Card A', 'Card B', 'Card C', 'Card D', 'Card E'] as const;
const VERTICAL_PAGES = [
	{ key: 'v-0', title: '垂直分页 · 第 1 屏', desc: '上下滑动整页切换，复用了同一套 Slot 与物理吸附内核。', color: demoTheme.colors.blue },
	{ key: 'v-1', title: '垂直分页 · 第 2 屏', desc: '支持 pageMargin 垂直间距与 overdrag 弹性边界。', color: demoTheme.colors.violet },
	{ key: 'v-2', title: '垂直分页 · 第 3 屏', desc: '向上可继续回翻，到达首尾页自然释放或弹性回弹。', color: demoTheme.colors.green },
] as const;

function NestedAndVerticalScreen() {
	const [mode, setMode] = useState<Mode>('nested');
	const [outerPage, setOuterPage] = useState(0);
	const [innerPage, setInnerPage] = useState(0);
	const [verticalPage, setVerticalPage] = useState(0);

	return (
		<DemoSafeAreaView edges={['top', 'bottom']}>
			<DemoTopBar
				title="嵌套仲裁与垂直分页"
				subtitle={
					mode === 'nested'
						? `外层 ${outerPage + 1}/3 · 子 Pager ${innerPage + 1}/3`
						: `垂直分页 ${verticalPage + 1}/${VERTICAL_PAGES.length}`
				}
			/>

			<View style={styles.segmentWrap}>
				<Pressable
					testID="pager-mode-nested"
					onPress={() => setMode('nested')}
					style={[styles.segmentBtn, mode === 'nested' && styles.segmentBtnActive]}
				>
					<Text style={[styles.segmentText, mode === 'nested' && styles.segmentTextActive]}>
						嵌套横滑仲裁
					</Text>
				</Pressable>
				<Pressable
					testID="pager-mode-vertical"
					onPress={() => setMode('vertical')}
					style={[styles.segmentBtn, mode === 'vertical' && styles.segmentBtnActive]}
				>
					<Text style={[styles.segmentText, mode === 'vertical' && styles.segmentTextActive]}>
						垂直分页 (vertical)
					</Text>
				</Pressable>
			</View>

			{mode === 'nested' ? (
				<PagerView
					testID="pager-outer-view"
					style={styles.pager}
					initialPage={0}
					pageMargin={12}
					onPageSelected={e => setOuterPage(e.nativeEvent.position)}
				>
					<View key="outer-0" style={styles.outerPage}>
						<View style={styles.panel}>
							<Text style={styles.panelTitle}>外层第 1 页 · 内嵌横向 ScrollView</Text>
							<Text style={styles.panelDesc}>
								在下方卡片条上左右滑动时优先由横向 ScrollView 消费，滑到边缘后再向外拖会自动交给外层
								PagerView 翻页。
							</Text>
							<ScrollView
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={styles.hScrollContent}
							>
								{INNER_CARDS.map((label, idx) => (
									<View key={label} style={styles.hCard}>
										<Text style={styles.hCardIndex}>0{idx + 1}</Text>
										<Text style={styles.hCardTitle}>{label}</Text>
									</View>
								))}
							</ScrollView>
						</View>
					</View>

					<View key="outer-1" style={styles.outerPage}>
						<View style={styles.panel}>
							<Text style={styles.panelTitle}>
								外层第 2 页 · 内嵌子 PagerView ({innerPage + 1}/3)
							</Text>
							<Text style={styles.panelDesc}>
								子 PagerView 关闭 overdrag 且设置 overScrollMode="never" 时，在首尾页继续向外滑会无缝让位给外层 PagerView。
							</Text>
							<PagerView
								testID="pager-inner-view"
								style={styles.innerPager}
								initialPage={0}
								pageMargin={8}
								overdrag={false}
								overScrollMode="never"
								onPageSelected={e => setInnerPage(e.nativeEvent.position)}
							>
								{[0, 1, 2].map(sub => (
									<View key={`sub-${sub}`} style={styles.innerSlide}>
										<Text style={styles.innerSlideBadge}>INNER {sub + 1} / 3</Text>
										<Text style={styles.innerSlideTitle}>子分页卡片 {sub + 1}</Text>
									</View>
								))}
							</PagerView>
						</View>
					</View>

					<View key="outer-2" style={styles.outerPage}>
						<View style={styles.panel}>
							<Text style={styles.panelTitle}>外层第 3 页 · 纵向列表混合</Text>
							<Text style={styles.panelDesc}>
								纵滑滚动列表、横滑切换分页，两者按主轴锁定互不误触。
							</Text>
							<ScrollView style={styles.vList} contentContainerStyle={styles.vListContent}>
								{Array.from({ length: 14 }, (_, idx) => (
									<View key={`row-${idx}`} style={styles.vRow}>
										<Text style={styles.vRowText}>纵向列表项 #{idx + 1}</Text>
									</View>
								))}
							</ScrollView>
						</View>
					</View>
				</PagerView>
			) : (
				<PagerView
					testID="pager-vertical-view"
					style={styles.pager}
					orientation="vertical"
					initialPage={0}
					pageMargin={12}
					overdrag
					onPageSelected={e => setVerticalPage(e.nativeEvent.position)}
				>
					{VERTICAL_PAGES.map((item, idx) => (
						<View key={item.key} style={styles.verticalPage}>
							<View style={styles.verticalCard}>
								<View style={[styles.vBadge, { backgroundColor: demoTint(item.color, '1A') }]}>
									<Text style={[styles.vBadgeText, { color: item.color }]}>
										VERTICAL 0{idx + 1}
									</Text>
								</View>
								<Text style={styles.verticalTitle}>{item.title}</Text>
								<Text style={styles.panelDesc}>{item.desc}</Text>
							</View>
						</View>
					))}
				</PagerView>
			)}
		</DemoSafeAreaView>
	);
}

const styles = StyleSheet.create({
	segmentWrap: {
		flexDirection: 'row',
		padding: 12,
		gap: 8,
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	segmentBtn: {
		flex: 1,
		height: 36,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	segmentBtnActive: {
		backgroundColor: demoTheme.colors.accent,
	},
	segmentText: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		fontWeight: '600',
	},
	segmentTextActive: {
		color: '#FFFFFF',
	},
	pager: {
		flex: 1,
	},
	outerPage: {
		flex: 1,
		padding: 16,
	},
	panel: {
		flex: 1,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		padding: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	panelTitle: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
	},
	panelDesc: {
		color: demoTheme.colors.muted,
		fontSize: 13.5,
		lineHeight: 20,
	},
	hScrollContent: {
		gap: 12,
		paddingVertical: 12,
	},
	hCard: {
		width: 148,
		height: 150,
		borderRadius: 16,
		backgroundColor: demoTheme.colors.surfaceMuted,
		padding: 16,
		justifyContent: 'space-between',
	},
	hCardIndex: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '700',
	},
	hCardTitle: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
	},
	innerPager: {
		height: 220,
		marginTop: 8,
	},
	innerSlide: {
		flex: 1,
		borderRadius: 16,
		backgroundColor: demoTheme.colors.surfaceMuted,
		padding: 20,
		justifyContent: 'center',
		alignItems: 'center',
		gap: 8,
	},
	innerSlideBadge: {
		color: demoTheme.colors.blue,
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 0.6,
	},
	innerSlideTitle: {
		color: demoTheme.colors.text,
		fontSize: 18,
		fontWeight: '700',
	},
	vList: {
		flex: 1,
		marginTop: 4,
	},
	vListContent: {
		gap: 8,
	},
	vRow: {
		height: 46,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.background,
		paddingHorizontal: 14,
		justifyContent: 'center',
	},
	vRowText: {
		color: demoTheme.colors.text,
		fontSize: 14,
		fontWeight: '500',
	},
	verticalPage: {
		flex: 1,
		padding: 20,
		justifyContent: 'center',
	},
	verticalCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 24,
		padding: 26,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	vBadge: {
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
	},
	vBadgeText: {
		fontSize: 11,
		fontWeight: '700',
	},
	verticalTitle: {
		color: demoTheme.colors.text,
		fontSize: 22,
		fontWeight: '700',
	},
});

export default withNavigationItem({})(NestedAndVerticalScreen);
