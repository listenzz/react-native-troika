import { withNavigationItem } from 'hybrid-navigation';
import React, { useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView, FlatList } from 'react-native-gesture-handler';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import { PullToRefresh } from '@sdcx/pull-to-refresh';
import { LottiePullToRefreshFooter } from '../PullToRefresh/LottiePullToRefreshFooter';
import { DemoPill, DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../../components/DemoKit';

// 故意只放 3 条数据，内容高度小于视口（短列表）。此时内部 RNGH FlatList 没有滚动范围，
// 用来验证在 NestedScrollView > PullToRefresh > GestureHandlerFlatList 嵌套结构下：
// 1. 短列表依然可以下拉刷新；
// 2. 短列表依然可以上拉加载更多；
// 3. 上拉（overscroll）后内容能够正常回弹；
// 4. RNGH 列表项的点击事件不受影响。参见 issue #85。
const SHORT_FLATLIST_DATA = Array(3)
	.fill('')
	.map((_, index) => ({
		id: `gh-short-${index}-${Math.random().toString(36).slice(2, 7)}`,
		title: `RNGH 短列表条目 #${index + 1}`,
	}));

const generateFlatlistItem = (index: number, extra: string) => ({
	id: `${extra}-${index}-${Math.random().toString(36).slice(2, 7)}`,
	title:
		extra === 'refresh'
			? `最新刷新条目 · #${index + 1}`
			: `加载更多条目 · #${index + 1}`,
});

function useShortFlatlistData() {
	const [flatlistData, setFlatlistData] = useState(SHORT_FLATLIST_DATA);
	return {
		flatlistData,
		addFlatlistRefreshItem: () =>
			setFlatlistData(data => [generateFlatlistItem(data.length, 'refresh'), ...data]),
		addFlatlistLoadMoreItem: () =>
			setFlatlistData(data => [...data, generateFlatlistItem(data.length, 'load more')]),
	};
}

export function PullRefreshGestureHandlerFlatListNestedScrollShort() {
	const [refreshing, setRefreshing] = useState(false);
	const [loadingMore, setLoadingMore] = useState(false);
	const { flatlistData, addFlatlistRefreshItem, addFlatlistLoadMoreItem } =
		useShortFlatlistData();
	const pendingAction = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clearPendingAction = () => {
		if (pendingAction.current) {
			clearTimeout(pendingAction.current);
		}
	};

	const beginRefresh = async () => {
		setRefreshing(true);
		pendingAction.current = setTimeout(() => {
			addFlatlistRefreshItem();
			endRefresh();
		}, 1500);
	};

	const endRefresh = () => {
		clearPendingAction();
		setRefreshing(false);
	};

	const loadMore = () => {
		setLoadingMore(true);
		pendingAction.current = setTimeout(() => {
			addFlatlistLoadMoreItem();
			endLoadMore();
		}, 1500);
	};

	const endLoadMore = () => {
		clearPendingAction();
		setLoadingMore(false);
	};

	const renderItem = ({ item, index }: { item: { title: string }; index: number }) => (
		<Item title={item.title} index={index} />
	);

	return (
		<DemoSafeAreaView edges={['top']}>
			<DemoTopBar title="嵌套手势短列表" subtitle="RNGH Short FlatList" />
			<NestedScrollView style={styles.coordinator}>
				<NestedScrollViewHeader stickyHeaderBeginIndex={1}>
					<Image
						source={require('assets/cover.webp')}
						style={styles.image}
						resizeMode="cover"
					/>
					<View style={styles.stickyBar} collapsable={false}>
						<Text style={styles.stickyTitle}>吸顶状态栏</Text>
						<DemoPill label={`当前 ${flatlistData.length} 条`} color={demoTheme.colors.violet} />
					</View>
				</NestedScrollViewHeader>
				<PullToRefresh
					style={styles.refresh}
					refreshing={refreshing}
					onRefresh={beginRefresh}
					footer={
						<LottiePullToRefreshFooter
							manual
							refreshing={loadingMore}
							onRefresh={loadMore}
						/>
					}
				>
					<GestureHandlerRootView style={styles.root}>
						<FlatList
							style={styles.list}
							contentContainerStyle={styles.listContent}
							data={flatlistData}
							renderItem={renderItem}
							keyExtractor={item => item.id}
							nestedScrollEnabled
							showsVerticalScrollIndicator={false}
						/>
					</GestureHandlerRootView>
				</PullToRefresh>
			</NestedScrollView>
		</DemoSafeAreaView>
	);
}

const Item = ({ title, index }: { title: string; index: number }) => {
	const [clickCount, setClickCount] = useState(0);
	return (
		<Pressable
			style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
			onPress={() => setClickCount(v => v + 1)}
		>
			<View style={styles.badge}>
				<Text style={styles.badgeText}>{String(index + 1).padStart(2, '0')}</Text>
			</View>
			<View style={styles.body}>
				<Text style={styles.title} numberOfLines={1}>
					{title}
				</Text>
				<Text style={styles.subtitle}>点击验证 RNGH 列表触摸分发</Text>
			</View>
			<View style={[styles.countPill, clickCount > 0 && styles.countPillActive]}>
				<Text style={[styles.count, clickCount > 0 && styles.countActive]}>
					{clickCount > 0 ? `+${clickCount}` : '0'}
				</Text>
			</View>
		</Pressable>
	);
};

export default withNavigationItem({})(PullRefreshGestureHandlerFlatListNestedScrollShort);

const styles = StyleSheet.create({
	coordinator: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	refresh: {
		flex: 1,
	},
	image: {
		height: 164,
		width: '100%',
	},
	stickyBar: {
		height: 54,
		paddingHorizontal: 16,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	stickyTitle: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '700',
	},
	root: {
		flex: 1,
	},
	list: {
		backgroundColor: demoTheme.colors.background,
	},
	listContent: {
		flexGrow: 1,
		paddingVertical: 12,
		paddingHorizontal: 16,
	},
	card: {
		minHeight: 66,
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		paddingHorizontal: 14,
		paddingVertical: 12,
		marginBottom: 10,
	},
	cardPressed: {
		opacity: 0.85,
		transform: [{ scale: 0.99 }],
	},
	badge: {
		width: 36,
		height: 36,
		borderRadius: 11,
		backgroundColor: demoTint(demoTheme.colors.violet, '14'),
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	badgeText: {
		color: demoTheme.colors.violet,
		fontSize: 13,
		fontWeight: '800',
		fontVariant: ['tabular-nums'],
	},
	body: {
		flex: 1,
		minWidth: 0,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 15,
		lineHeight: 20,
		fontWeight: '700',
	},
	subtitle: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
	countPill: {
		minWidth: 32,
		height: 26,
		paddingHorizontal: 8,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.background,
		alignItems: 'center',
		justifyContent: 'center',
		marginLeft: 10,
	},
	countPillActive: {
		backgroundColor: demoTint(demoTheme.colors.violet, '16'),
	},
	count: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	countActive: {
		color: demoTheme.colors.violet,
	},
});
