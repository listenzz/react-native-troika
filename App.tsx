import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { DemoBrandMark } from './demo/components/DemoBrandMark';
import { DemoItem, DemoList, DemoSection, demoTheme } from './demo/components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
	count: number;
}

const sections: Array<DemoSection<Item>> = [
	{
		title: '滚动与容器',
		data: [
			{
				title: 'NestedScroll',
				routeName: 'NestedScroll',
				subtitle: '吸顶头部、视差沉浸与多分页协同',
				badge: '4',
				count: 4,
				icon: 'layers',
			},
			{
				title: 'PullToRefresh',
				routeName: 'PullToRefresh',
				subtitle: '下拉刷新、上拉加载与嵌套容器联动',
				badge: '12',
				count: 12,
				icon: 'refresh',
			},
			{
				title: 'BottomSheet',
				routeName: 'BottomSheet',
				subtitle: '高度过渡、遮罩投影与列表键盘协同',
				badge: '8',
				count: 8,
				icon: 'sheet',
			},
			{
				title: 'PagerView',
				routeName: 'PagerViewDemo',
				subtitle: '原生无壳分页、Reanimated 联动、嵌套仲裁与滚动协同',
				badge: '4',
				count: 4,
				icon: 'pager',
			},
			{
				title: 'SwipePager',
				routeName: 'SwipePager',
				subtitle: '卡片轮播、离场缩放与跟手分页指示器',
				badge: '1',
				count: 1,
				icon: 'cards',
			},
		],
	},
	{
		title: '输入与浮层',
		data: [
			{
				title: 'Keyboard Insets',
				routeName: 'Keyboard',
				subtitle: '原生与 H5 富文本工具栏、连续表单避让与聊天输入栏',
				badge: '8',
				count: 8,
				icon: 'keyboard',
			},
			{
				title: 'Overlay',
				routeName: 'Overlay',
				subtitle: '多浮层分层、Toast、对话框与可吸附悬浮球',
				badge: '4',
				count: 4,
				icon: 'overlay',
			},
			{
				title: 'Blur',
				routeName: 'Blur',
				subtitle: '实时毛玻璃、iOS 26 液态玻璃融合与弹层浮层协同',
				badge: '3',
				count: 3,
				icon: 'blur',
			},
		],
	},
	{
		title: '控件与媒体',
		data: [
			{
				title: 'Video',
				routeName: 'VideoDemo',
				subtitle: 'AVPlayer + AndroidX Media3、Reanimated 控制条与无缝全屏',
				badge: '5',
				count: 5,
				icon: 'video',
			},
			{
				title: 'Audio',
				routeName: 'AudioDemo',
				subtitle: '音轨播放、低延迟短音效、M4A/WAV 波形录音与锁屏播控',
				badge: '4',
				count: 4,
				icon: 'audio',
			},
			{
				title: 'PdfViewer',
				routeName: 'PdfViewerDemo',
				subtitle: '原生 PDFKit 与 Android 瓦片渲染、深缩放与旋转保位',
				badge: '5',
				count: 5,
				icon: 'document',
			},
			{
				title: 'FileSystem',
				routeName: 'FileSystemDemo',
				subtitle: '原生 UTF-8/Base64、拼接哈希、原子下载与流式上传',
				badge: '6',
				count: 6,
				icon: 'folder',
			},
			{
				title: 'Archive',
				routeName: 'ArchiveDemo',
				subtitle: '流式 ZIP/GZIP/TAR/TAR.GZ、魔数识别与安全边界防护',
				badge: '6',
				count: 6,
				icon: 'archive',
			},
			{
				title: 'Share',
				routeName: 'ShareDemo',
				subtitle: '系统分享面板、QuickLook/ACTION_VIEW 预览与外部打开',
				badge: '8',
				count: 8,
				icon: 'share',
			},
			{
				title: 'MediaPicker',
				routeName: 'MediaPickerDemo',
				subtitle: '免读权限相册选择、有序多选、系统拍摄与回存相册',
				badge: '6',
				count: 6,
				icon: 'camera',
			},
			{
				title: 'Image Crop',
				routeName: 'ImageCropDemo',
				subtitle: '圆形头像、自由矩形与图像主体识别裁剪',
				badge: '3',
				count: 3,
				icon: 'crop',
			},
			{
				title: 'WheelPicker',
				routeName: 'WheelPicker',
				subtitle: '联动省市与循环时间滚轮选择器',
				badge: '1',
				count: 1,
				icon: 'picker',
			},
			{
				title: 'Activity Indicator',
				routeName: 'ActivityIndicator',
				subtitle: '原生加载指示器的尺寸、色彩与状态控制',
				badge: '1',
				count: 1,
				icon: 'loader',
			},
		],
	},
];

const totalComponents = sections.reduce((sum, section) => sum + section.data.length, 0);
const totalScreens = sections.reduce(
	(sum, section) => sum + section.data.reduce((acc, item) => acc + item.count, 0),
	0,
);

function App() {
	const navigator = useNavigator();

	return (
		<DemoList
			showBack={false}
			sections={sections}
			headerComponent={<HomeHeader />}
			footerComponent={<HomeFooter />}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

function HomeHeader() {
	return (
		<View style={styles.header}>
			<View style={styles.brandRow}>
				<View style={styles.brandLeft}>
					<DemoBrandMark size={44} />
					<View style={styles.brandCopy}>
						<Text style={styles.title}>MyUiDemo</Text>
						<Text style={styles.subtitle}>React Native 原生交互组件示例</Text>
					</View>
				</View>
				<View style={styles.versionBadge}>
					<Text style={styles.versionText}>RN 0.88</Text>
				</View>
			</View>
		</View>
	);
}

function HomeFooter() {
	return (
		<View style={styles.footer}>
			<Text style={styles.footerText}>
				@sdcx/troika · {totalComponents} 个组件 · {totalScreens} 个场景 · iOS & Android
			</Text>
		</View>
	);
}

export default withNavigationItem({})(App);

const styles = StyleSheet.create({
	header: {
		paddingTop: 6,
		paddingBottom: 22,
	},
	brandRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	brandLeft: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 13,
	},
	brandCopy: {
		flex: 1,
		minWidth: 0,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 24,
		lineHeight: 29,
		fontWeight: '700',
		letterSpacing: -0.6,
	},
	subtitle: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 18,
		marginTop: 2,
	},
	versionBadge: {
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	versionText: {
		color: demoTheme.colors.muted,
		fontSize: 11.5,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	footer: {
		alignItems: 'center',
		paddingTop: 4,
		paddingBottom: 8,
	},
	footerText: {
		color: demoTheme.colors.subtle,
		fontSize: 11.5,
		fontWeight: '500',
		letterSpacing: 0.2,
	},
});
