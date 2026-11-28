import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { demoTheme, demoTint } from './DemoKit';

const SAMPLE_TITLES = [
	'丝滑手势协同与原生滚动',
	'列表项按压反馈与状态记录',
	'跨平台一致的视觉节奏',
	'下拉刷新与上拉加载体验',
	'吸顶头部与分页容器联动',
	'轻量化卡片与层次阴影',
];

const FLATLIST_DATA = Array(40)
	.fill('')
	.map((_, index) => ({
		id: `item-${index}-${Math.random().toString(36).slice(2, 7)}`,
		title: `${SAMPLE_TITLES[index % SAMPLE_TITLES.length]} #${index + 1}`,
	}));

const generateFlatlistItem = (index: number, extra: string) => ({
	id: `${extra}-${index}-${Math.random().toString(36).slice(2, 7)}`,
	title:
		extra === 'refresh'
			? `最新刷新条目 · #${index + 1}`
			: `加载更多条目 · #${index + 1}`,
});

export function useDemoFlatlistData() {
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

export function FlatListPage({ data = FLATLIST_DATA }: { data?: { id: string; title: string }[] }) {
	const renderItem = ({ item, index }: { item: { title: string }; index: number }) => (
		<Item title={item.title} index={index} />
	);

	return (
		<FlatList
			onLayout={e => console.log('flatlist', e.nativeEvent.layout.height)}
			style={styles.list}
			contentContainerStyle={styles.listContent}
			data={data}
			renderItem={renderItem}
			keyExtractor={item => item.id}
			nestedScrollEnabled
			showsVerticalScrollIndicator={false}
		/>
	);
}

const Item = ({ title, index }: { title: string; index: number }) => {
	const [clickCount, setClickCount] = useState(0);
	const isRefresh = title.includes('刷新') || title.includes('refresh');
	const isLoadMore = title.includes('加载') || title.includes('load more');
	const accent = isRefresh
		? demoTheme.colors.green
		: isLoadMore
		? demoTheme.colors.indigo
		: demoTheme.colors.cyan;

	return (
		<Pressable
			style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
			onPress={() => setClickCount(v => v + 1)}
		>
			<View style={[styles.badge, { backgroundColor: demoTint(accent, '14') }]}>
				<Text style={[styles.badgeText, { color: accent }]}>
					{String(index + 1).padStart(2, '0')}
				</Text>
			</View>
			<View style={styles.body}>
				<Text style={styles.title} numberOfLines={1}>
					{title}
				</Text>
				<Text style={styles.subtitle}>点击测试列表触摸响应</Text>
			</View>
			<View
				style={[
					styles.countPill,
					clickCount > 0 && { backgroundColor: demoTint(accent, '16') },
				]}
			>
				<Text style={[styles.count, clickCount > 0 && { color: accent }]}>
					{clickCount > 0 ? `+${clickCount}` : '0'}
				</Text>
			</View>
		</Pressable>
	);
};

const styles = StyleSheet.create({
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
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	badgeText: {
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
		lineHeight: 16,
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
	count: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
});
