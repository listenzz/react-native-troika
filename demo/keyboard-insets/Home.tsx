import React from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
	action?: string;
}

const data: Array<Item> = [
	{
		title: '富文本编辑器（Enriched HTML）',
		routeName: 'EnrichedEditor',
		subtitle: '原生富文本、吸顶排版工具栏、配色抽屉与预览切换',
	},
	{
		title: '富文本编辑器（TenTap H5）',
		routeName: 'WebViewEditor',
		subtitle: '@10play/tentap-editor (Tiptap 3) 与原生工具栏键盘协同',
	},
	{
		title: 'Touch Offset 测试（验证 getContentOriginOffset）',
		routeName: 'TouchOffsetTest',
		subtitle: '键盘偏移与触摸位置验证',
	},
	{
		title: 'Keyboard Avoiding',
		routeName: 'KeyboardAvoiding',
		subtitle: '连续输入框自动避让与焦点切换',
	},
	{
		title: '聊天键盘处理',
		routeName: 'KeyboardChat',
		subtitle: '聊天输入栏与扩展面板平滑切换',
	},
	{
		title: '聊天键盘处理 (Reanimated)',
		routeName: 'KeyboardChatReanimated',
		subtitle: 'Reanimated 驱动的键盘过渡',
	},
	{
		title: 'BottomSheet + KeyboardInsetsView',
		routeName: 'TextInputBottomSheet',
		action: 'modal',
		subtitle: '自适应面板、整层避让与底部按钮',
	},
	{
		title: 'Modal + TextInput',
		routeName: 'ModalTextInput',
		action: 'modal',
		subtitle: 'Modal 内部验证码输入体验',
	},
];

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="Keyboard Insets"
			subtitle="键盘、输入栏和安全区的组合场景"
			eyebrow="Input"
			sectionLabel="输入场景"
			data={data}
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
