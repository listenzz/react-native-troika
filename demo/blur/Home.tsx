import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import {
	isLiquidGlassSupported,
	isNativeBlurSupported,
	useReduceTransparency,
} from '@sdcx/blur';
import { DemoItem, DemoList, DemoPanel, DemoPill, demoTheme } from '../components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
}

const data: Array<Item> = [
	{
		title: '材质与强度画廊',
		routeName: 'BlurPlayground',
		subtitle: '20 种材质、0–100 强度、单侧圆角裁剪、染色与静态/实时切换',
		icon: 'sliders',
	},
	{
		title: 'iOS 26 液态玻璃与融合',
		routeName: 'BlurLiquidGlass',
		subtitle: 'GlassView 折射高光、interactive 按压与 GlassContainerView 胶囊融合',
		icon: 'sparkles',
	},
	{
		title: '滚动、BottomSheet 与 Overlay 协同',
		routeName: 'BlurCoordination',
		subtitle: '吸顶毛玻璃导航栏、顶部圆角弹层拖拽与 box-none 浮层触摸穿透',
		icon: 'overlay',
	},
];

function CapabilityHeader() {
	const reduceTransparency = useReduceTransparency();
	const platformLabel =
		Platform.OS === 'ios' ? `iOS ${Platform.Version}` : `Android API ${Platform.Version}`;

	return (
		<DemoPanel style={styles.capPanel}>
			<Text style={styles.capTitle}>当前运行时能力 · {platformLabel}</Text>
			<View style={styles.pillRow}>
				<DemoPill
					label={isNativeBlurSupported ? '硬件实时模糊: 可用' : '硬件模糊: 半透明降级'}
					color={isNativeBlurSupported ? '#047857' : '#B45309'}
				/>
				<DemoPill
					label={isLiquidGlassSupported ? 'Liquid Glass: 原生支持' : 'Liquid Glass: BlurView 降级'}
					color={isLiquidGlassSupported ? '#2563EB' : demoTheme.colors.muted}
				/>
				{reduceTransparency ? <DemoPill label="降低透明度: 已开启" color="#DC2626" /> : null}
			</View>
		</DemoPanel>
	);
}

function Home() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="Blur"
			subtitle="零三方依赖实时背景模糊与 iOS 26+ 液态玻璃"
			eyebrow="@sdcx/blur"
			sectionLabel="示例场景"
			headerMedia={<CapabilityHeader />}
			data={data}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

export default withNavigationItem({})(Home);

const styles = StyleSheet.create({
	capPanel: {
		marginBottom: 18,
		gap: 10,
	},
	capTitle: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	pillRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
});
