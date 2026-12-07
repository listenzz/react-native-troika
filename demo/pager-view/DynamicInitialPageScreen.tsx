import React, { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import PagerView, {
	type PageScrollState,
	type PageScrollStateChangedNativeEvent,
	type PagerViewOnPageScrollEvent,
	type PagerViewOnPageSelectedEvent,
} from '@sdcx/pager-view';
import { DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../components/DemoKit';

interface PageItem {
	id: number;
	label: string;
	color: string;
}

const PALETTE = [
	demoTheme.colors.blue,
	demoTheme.colors.cyan,
	demoTheme.colors.violet,
	demoTheme.colors.green,
	demoTheme.colors.amber,
	demoTheme.colors.rose,
];

function createPage(id: number): PageItem {
	return {
		id,
		label: `页面 #${id}`,
		color: PALETTE[(id - 1) % PALETTE.length],
	};
}

function DynamicInitialPageScreen() {
	const pagerRef = useRef<PagerView>(null);
	const nextIdRef = useRef(5);
	const [pages, setPages] = useState<PageItem[]>(() => [
		createPage(1),
		createPage(2),
		createPage(3),
		createPage(4),
	]);
	const [currentPage, setCurrentPage] = useState(2);
	const [scrollState, setScrollState] = useState<PageScrollState>('idle');
	const [scrollMetrics, setScrollMetrics] = useState({ position: 2, offset: 0 });
	const [selectedCount, setSelectedCount] = useState(0);

	const onPageSelected = useCallback((e: PagerViewOnPageSelectedEvent) => {
		setCurrentPage(e.nativeEvent.position);
		setSelectedCount(c => c + 1);
	}, []);

	const onPageScroll = useCallback((e: PagerViewOnPageScrollEvent) => {
		setScrollMetrics({
			position: e.nativeEvent.position,
			offset: e.nativeEvent.offset,
		});
	}, []);

	const onPageScrollStateChanged = useCallback((e: PageScrollStateChangedNativeEvent) => {
		setScrollState(e.nativeEvent.pageScrollState);
	}, []);

	const appendPage = useCallback(() => {
		const id = nextIdRef.current++;
		setPages(prev => [...prev, createPage(id)]);
	}, []);

	const prependPage = useCallback(() => {
		const id = nextIdRef.current++;
		setPages(prev => [createPage(id), ...prev]);
	}, []);

	const removeLast = useCallback(() => {
		setPages(prev => (prev.length > 1 ? prev.slice(0, prev.length - 1) : prev));
	}, []);

	const removeCurrent = useCallback(() => {
		setPages(prev => {
			if (prev.length <= 1) {
				return prev;
			}
			const safeIdx = Math.max(0, Math.min(currentPage, prev.length - 1));
			return prev.filter((_, idx) => idx !== safeIdx);
		});
	}, [currentPage]);

	return (
		<DemoSafeAreaView edges={['top', 'bottom']}>
			<DemoTopBar
				title="非零 initialPage 与动态页"
				subtitle={`initialPage=2 · 当前 ${currentPage + 1}/${pages.length}`}
			/>

			<View style={styles.telemetry}>
				<View style={styles.metricCell}>
					<Text style={styles.metricLabel}>state</Text>
					<Text testID="pager-dyn-state" style={styles.metricValue}>
						{scrollState}
					</Text>
				</View>
				<View style={styles.metricCell}>
					<Text style={styles.metricLabel}>position / offset</Text>
					<Text testID="pager-dyn-offset" style={styles.metricValue}>
						{scrollMetrics.position} + {scrollMetrics.offset.toFixed(2)}
					</Text>
				</View>
				<View style={styles.metricCell}>
					<Text style={styles.metricLabel}>selected 次数</Text>
					<Text testID="pager-dyn-selected-count" style={styles.metricValue}>
						{selectedCount}
					</Text>
				</View>
			</View>

			<View style={styles.actions}>
				<ActionBtn testID="pager-dyn-prepend" label="头部增页" onPress={prependPage} />
				<ActionBtn testID="pager-dyn-append" label="尾部增页" onPress={appendPage} />
				<ActionBtn testID="pager-dyn-rm-current" label="删当前页" onPress={removeCurrent} />
				<ActionBtn testID="pager-dyn-rm-last" label="删末页" onPress={removeLast} />
			</View>

			<PagerView
				ref={pagerRef}
				testID="pager-dyn-view"
				style={styles.pager}
				initialPage={2}
				pageMargin={12}
				overdrag
				onPageSelected={onPageSelected}
				onPageScroll={onPageScroll}
				onPageScrollStateChanged={onPageScrollStateChanged}
			>
				{pages.map((item, idx) => (
					<View key={item.id} style={styles.page}>
						<View style={styles.card}>
							<View style={[styles.tag, { backgroundColor: demoTint(item.color, '1A') }]}>
								<Text style={[styles.tagText, { color: item.color }]}>
									INDEX {idx} · ID #{item.id}
								</Text>
							</View>
							<Text style={styles.title}>{item.label}</Text>
							<Text style={styles.desc}>
								进入页面时无需任何延时或补丁即可直接落在第 3 页（index=2）；增删页面后 Slot
								会同步重排并将页码与视口偏移锁定到有效范围。
							</Text>
							<View style={styles.quickRow}>
								{pages.map((p, targetIdx) => (
									<Pressable
										key={p.id}
										onPress={() => pagerRef.current?.setPage(targetIdx)}
										style={[
											styles.quickPill,
											targetIdx === currentPage && styles.quickPillActive,
										]}
									>
										<Text
											style={[
												styles.quickPillText,
												targetIdx === currentPage && styles.quickPillTextActive,
											]}
										>
											{targetIdx + 1}
										</Text>
									</Pressable>
								))}
							</View>
						</View>
					</View>
				))}
			</PagerView>
		</DemoSafeAreaView>
	);
}

function ActionBtn({
	label,
	onPress,
	testID,
}: {
	label: string;
	onPress: () => void;
	testID?: string;
}) {
	return (
		<Pressable testID={testID} onPress={onPress} style={styles.actionBtn}>
			<Text style={styles.actionText}>{label}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	telemetry: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
		paddingHorizontal: 16,
		paddingVertical: 10,
		gap: 12,
	},
	metricCell: {
		flex: 1,
	},
	metricLabel: {
		color: demoTheme.colors.subtle,
		fontSize: 11,
		fontWeight: '600',
	},
	metricValue: {
		color: demoTheme.colors.text,
		fontSize: 13.5,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
		marginTop: 2,
	},
	actions: {
		flexDirection: 'row',
		paddingHorizontal: 14,
		paddingVertical: 10,
		gap: 8,
	},
	actionBtn: {
		flex: 1,
		height: 36,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		alignItems: 'center',
		justifyContent: 'center',
	},
	actionText: {
		color: demoTheme.colors.text,
		fontSize: 12.5,
		fontWeight: '600',
	},
	pager: {
		flex: 1,
	},
	page: {
		flex: 1,
		padding: 16,
		justifyContent: 'center',
	},
	card: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		padding: 22,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	tag: {
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
	},
	tagText: {
		fontSize: 11,
		fontWeight: '700',
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 22,
		fontWeight: '700',
	},
	desc: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
	},
	quickRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginTop: 4,
	},
	quickPill: {
		minWidth: 34,
		height: 32,
		paddingHorizontal: 10,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	quickPillActive: {
		backgroundColor: demoTheme.colors.accent,
	},
	quickPillText: {
		color: demoTheme.colors.text,
		fontSize: 12.5,
		fontWeight: '600',
	},
	quickPillTextActive: {
		color: '#FFFFFF',
	},
});

export default withNavigationItem({})(DynamicInitialPageScreen);
