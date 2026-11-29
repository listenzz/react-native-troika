import React from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
}

const data: Array<Item> = [
	{
		title: 'Overlay 协同与分层',
		routeName: 'OverlayCoordination',
		subtitle: '多浮层 zIndex 排序、局部穿透、实时安全区与快速启停压测',
	},
	{
		title: 'Hoverball',
		routeName: 'Hoverball',
		subtitle: '可自由拖动与贴边吸附的悬浮入口',
	},
	{
		title: 'Toast',
		routeName: 'Toast',
		subtitle: '穿透点击的轻量级短时提示浮层',
	},
	{
		title: 'Alert',
		routeName: 'Alert',
		subtitle: '独立于导航栈的原生层级对话框',
	},
];

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="Overlay"
			subtitle="独立于页面层级的顶层 UI"
			eyebrow="Top Layer"
			sectionLabel="浮层组件"
			data={data}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

export default withNavigationItem({})(Home);
