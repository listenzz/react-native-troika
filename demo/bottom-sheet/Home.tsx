import React from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList, DemoSection } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
	action?: string;
}

const sections: Array<DemoSection<Item>> = [
	{
		title: '协同与动效',
		data: [
			{
				title: 'BottomSheet 顶层协同演示',
				routeName: 'BottomSheetCoordination',
				subtitle: '嵌套刷新、WheelPicker 与 keyboardBehavior="lift"',
			},
			{
				title: 'BottomSheet + Animated Height',
				routeName: 'BottomSheetAnimatedHeight',
				subtitle: '长短内容切换、固定底栏与限高滚动',
			},
			{
				title: 'BottomSheet + SwipePager',
				routeName: 'BottomSheetSwipePager',
				subtitle: '图片轮播、跟手分页点与上下拖拽',
			},
		],
	},
	{
		title: '容器与输入',
		data: [
			{
				title: 'BottomSheet without ScrollView',
				routeName: 'BottomSheetWithoutScrollView',
				subtitle: '固定内容与状态切换',
			},
			{
				title: 'BottomSheet + FlashList',
				routeName: 'BottomSheetFlashList',
				subtitle: '大列表内容承载',
			},
			{
				title: 'BottomSheet + PagerView',
				routeName: 'BottomSheetPagerView',
				subtitle: '横向分页内容',
			},
			{
				title: 'BottomSheet + Backdrop + Shadow',
				routeName: 'BottomSheetBackdropShadow',
				subtitle: '背景遮罩与投影层级',
			},
			{
				title: 'BottomSheet + KeyboardInsetsView',
				routeName: 'TextInputBottomSheet',
				action: 'modal',
				subtitle: '整层避让与键盘弹出后的按钮点击',
			},
		],
	},
];

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="BottomSheet"
			subtitle="底部面板在列表、分页和输入场景中的表现"
			eyebrow="Sheet"
			sections={sections}
			onItemPress={item => {
				if (item.action === 'modal') {
					navigator.showModal(item.routeName);
				} else {
					navigator.push(item.routeName);
				}
			}}
		/>
	);
}

export default withNavigationItem({})(Home);
