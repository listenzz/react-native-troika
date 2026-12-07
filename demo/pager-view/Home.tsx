import React from 'react';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
}

const data: Array<Item> = [
	{
		title: '基础分页与交互控制',
		routeName: 'PagerViewBasic',
		subtitle: 'Animated NativeDriver 联动、pageMargin、overdrag、命令式开关与拖动收键盘',
		badge: '基础',
	},
	{
		title: '非零 initialPage 与动态页压测',
		routeName: 'PagerViewDynamicInitial',
		subtitle: '首屏直达第 3 页（initialPage=2）、动态头尾增删页与状态流转观测',
		badge: '状态机',
	},
	{
		title: 'Reanimated Worklet 联动',
		routeName: 'PagerViewReanimated',
		subtitle: 'Reanimated useEvent 实时驱动 UI 线程进度条与 idle 守卫验证',
		badge: 'Worklet',
	},
	{
		title: '嵌套横滑仲裁与垂直分页',
		routeName: 'PagerViewNestedVertical',
		subtitle: '内嵌横向 ScrollView / 子 PagerView 边缘交接，以及 vertical 竖向分页',
		badge: '仲裁',
	},
];

function PagerViewDemo({ navigator }: NavigationProps) {
	return (
		<DemoList
			title="PagerView"
			subtitle="纯 UIKit + 自定义 ViewGroup 无重壳原生分页，接入 @sdcx/coordination"
			eyebrow="Container"
			sectionLabel="分页场景"
			data={data}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

export default withNavigationItem({})(PagerViewDemo);
