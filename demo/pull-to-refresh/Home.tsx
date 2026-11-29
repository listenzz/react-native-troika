import React from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList, DemoSection } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
}

const sections: Array<DemoSection<Item>> = [
	{
		title: '基础容器',
		data: [
			{
				title: 'PullRefresh + FlatList',
				routeName: 'PullRefreshFlatList',
				subtitle: '标准列表刷新与上拉加载',
			},
			{
				title: 'PullRefresh + GestureHandlerFlatList',
				routeName: 'PullRefreshGestureHandlerFlatList',
				subtitle: '手势列表与刷新交互',
			},
			{
				title: 'PullRefresh + ScrollView',
				routeName: 'PullRefreshScrollView',
				subtitle: '基础滚动容器刷新',
			},
			{
				title: 'PullRefresh Without ScrollView',
				routeName: 'PullRefreshWithoutScrollView',
				subtitle: '无滚动视图内容刷新',
			},
			{
				title: 'PullRefresh + WebView',
				routeName: 'PullRefreshWebView',
				subtitle: '网页内容刷新与加载态',
			},
		],
	},
	{
		title: '嵌套与短列表',
		data: [
			{
				title: 'PullRefresh + NestedScroll + FlatList',
				routeName: 'PullRefreshFlatListNestedScroll',
				subtitle: '嵌套滚动中的列表刷新',
			},
			{
				title: 'PullRefresh + NestedScroll + FlatList (短列表)',
				routeName: 'PullRefreshFlatListNestedScrollShort',
				subtitle: '嵌套滚动短列表刷新与回弹',
			},
			{
				title: 'PullRefresh + NestedScroll + GestureHandlerFlatList (短列表)',
				routeName: 'PullRefreshGestureHandlerFlatListNestedScrollShort',
				subtitle: '嵌套滚动手势短列表刷新与回弹',
			},
			{
				title: 'PullRefresh + NestedScroll + PagerView',
				routeName: 'PullRefreshNestedScrollPagerView',
				subtitle: '分页嵌套容器刷新',
			},
		],
	},
	{
		title: '分页与诊断',
		data: [
			{
				title: 'PagerView + PullRefresh',
				routeName: 'PullRefreshPagerView',
				subtitle: '横向分页与纵向刷新',
			},
			{
				title: 'NestedScroll + PagerView + PullRefresh',
				routeName: 'PullRefreshPagerViewNestedScroll',
				subtitle: '吸顶分页与刷新联动',
			},
			{
				title: 'PullRefresh RemoveView Log',
				routeName: 'PullRefreshRemoveViewLog',
				subtitle: '视图动态卸载时的日志验证',
			},
		],
	},
];

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="PullToRefresh"
			subtitle="下拉刷新在不同滚动容器中的交互样例"
			eyebrow="Refresh"
			sections={sections}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

export default withNavigationItem({})(Home);
