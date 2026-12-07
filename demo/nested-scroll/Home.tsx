import React from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
}

const data: Array<Item> = [
	{
		title: 'NestedScroll + FastList',
		routeName: 'NestedScrollFlatList',
		subtitle: '大列表与原生嵌套滚动容器',
	},
	{
		title: 'NestedScroll + ParallaxHeader',
		routeName: 'NestedScrollParallaxHeader',
		subtitle: '沉浸式头图与滚动导航栏',
	},
	{
		title: 'NestedScroll + DynamicHeader',
		routeName: 'NestedScrollDynamicHeader',
		subtitle: '动态高度头部、可滚动多标签与非零初始分页',
	},
	{
		title: 'NestedScroll + PagerView + StickyHeader',
		routeName: 'NestedScrollPagerViewStickyHeader',
		subtitle: '吸顶 TabBar 与横向分页',
	},
];

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="NestedScroll"
			subtitle="复杂滚动结构的核心演示"
			eyebrow="Scroll Layout"
			sectionLabel="演示列表"
			data={data}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

export default withNavigationItem({})(Home);
