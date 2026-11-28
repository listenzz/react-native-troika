import { withNavigationItem } from 'hybrid-navigation';
import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView, FlatList } from 'react-native-gesture-handler';
import { RefreshControl } from '@sdcx/pull-to-refresh';
import { DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../../components/DemoKit';

const FLATLIST_DATA = Array(40)
	.fill('')
	.map((_, index) => ({
		id: `gh-${index}-${Math.random().toString(36).slice(2, 7)}`,
		title: `手势列表条目 #${index + 1}`,
	}));

const generateFlatlistItem = (index: number, extra: string) => ({
	id: `${extra}-${index}-${Math.random().toString(36).slice(2, 7)}`,
	title:
		extra === 'refresh'
			? `最新刷新条目 · #${index + 1}`
			: `加载更多条目 · #${index + 1}`,
});

function useDemoFlatlistData() {
	const [flatlistData, setFlatlistData] = useState(FLATLIST_DATA);
	return {
		flatlistData,
		addFlatlistRefreshItem: () =>
			setFlatlistData(data => [generateFlatlistItem(data.length, 'refresh'), ...data]),
		addFlatlistLoadMoreItem: () =>
			setFlatlistData(data => [
				...data,
				generateFlatlistItem(data.length, 'load more'),
			]),
	};
}

function GestureHandlerFlatList() {
	const [refreshing, setRefreshing] = useState(false);

	const { flatlistData, addFlatlistRefreshItem } = useDemoFlatlistData();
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
		}, 2000);
	};

	const endRefresh = () => {
		clearPendingAction();
		setRefreshing(false);
	};

	const renderItem = ({ item, index }: { item: { title: string }; index: number }) => (
		<Item title={item.title} index={index} />
	);

	return (
		<DemoSafeAreaView style={styles.safeArea}>
			<DemoTopBar title="GestureHandler FlatList" subtitle="带顶部偏移的下拉刷新" />
			<GestureHandlerRootView style={styles.safeArea}>
				<FlatList
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={beginRefresh}
							progressViewOffset={100}
						/>
					}
					onLayout={e => console.log('flatlist', e.nativeEvent.layout.height)}
					style={styles.list}
					contentContainerStyle={styles.listContent}
					data={flatlistData}
					renderItem={renderItem}
					keyExtractor={item => item.id}
					nestedScrollEnabled
					showsVerticalScrollIndicator={false}
				/>
			</GestureHandlerRootView>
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
				<Text style={styles.subtitle}>RNGH FlatList 点击测试</Text>
			</View>
			<View style={[styles.countPill, clickCount > 0 && styles.countPillActive]}>
				<Text style={[styles.count, clickCount > 0 && styles.countActive]}>
					{clickCount > 0 ? `+${clickCount}` : '0'}
				</Text>
			</View>
		</Pressable>
	);
};

export default withNavigationItem({})(GestureHandlerFlatList);

const styles = StyleSheet.create({
	safeArea: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	list: {
		backgroundColor: demoTheme.colors.background,
	},
	listContent: {
		flexGrow: 1,
		paddingTop: 100,
		paddingBottom: 16,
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
		backgroundColor: demoTint(demoTheme.colors.indigo, '14'),
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	badgeText: {
		color: demoTheme.colors.indigo,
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
		backgroundColor: demoTint(demoTheme.colors.indigo, '16'),
	},
	count: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	countActive: {
		color: demoTheme.colors.indigo,
	},
});
