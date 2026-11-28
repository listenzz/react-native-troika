import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import Lottie from 'lottie-react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { DemoItem, DemoList, demoTheme } from './demo/components/DemoKit';

interface Item extends DemoItem {
	title: string;
	routeName: string;
	count: number;
}

const data: Array<Item> = [
	{
		title: 'NestedScroll',
		routeName: 'NestedScroll',
		subtitle: '吸顶头部、视差沉浸、多分页与长列表协同',
		badge: '4 页',
		count: 4,
		icon: 'layers',
		accentColor: demoTheme.colors.green,
	},
	{
		title: 'PullToRefresh',
		routeName: 'PullToRefresh',
		subtitle: '下拉刷新、上拉加载与嵌套容器联动',
		badge: '12 页',
		count: 12,
		icon: 'refresh',
		accentColor: demoTheme.colors.cyan,
	},
	{
		title: 'BottomSheet',
		routeName: 'BottomSheet',
		subtitle: '动态高度过渡、遮罩投影、列表与键盘避让',
		badge: '7 页',
		count: 7,
		icon: 'sheet',
		accentColor: demoTheme.colors.indigo,
	},
	{
		title: 'SwipePager',
		routeName: 'SwipePager',
		subtitle: '卡片轮播、离场缩放与跟手分页指示器',
		badge: '1 页',
		count: 1,
		icon: 'cards',
		accentColor: demoTheme.colors.violet,
	},
	{
		title: 'Keyboard Insets',
		routeName: 'Keyboard',
		subtitle: '连续表单避让、聊天输入栏与 Modal 弹层',
		badge: '6 页',
		count: 6,
		icon: 'keyboard',
		accentColor: demoTheme.colors.orange,
	},
	{
		title: 'Overlay',
		routeName: 'Overlay',
		subtitle: '原生顶层 Toast、对话框与可吸附悬浮球',
		badge: '3 页',
		count: 3,
		icon: 'overlay',
		accentColor: demoTheme.colors.violet,
	},
	{
		title: 'Image Crop',
		routeName: 'ImageCropDemo',
		subtitle: '圆形头像、自由矩形与图像主体识别裁剪',
		badge: '3 项',
		count: 3,
		icon: 'crop',
		accentColor: demoTheme.colors.rose,
	},
	{
		title: 'Activity Indicator',
		routeName: 'ActivityIndicator',
		subtitle: '原生加载指示器的尺寸、色彩与状态控制',
		badge: '1 页',
		count: 1,
		icon: 'loader',
		accentColor: demoTheme.colors.blue,
	},
	{
		title: 'WheelPicker',
		routeName: 'WheelPicker',
		subtitle: '联动省市与循环时间滚轮选择器',
		badge: '1 页',
		count: 1,
		icon: 'picker',
		accentColor: demoTheme.colors.amber,
	},
];

const totalScreens = data.reduce((sum, item) => sum + item.count, 0);

function App() {
	const navigator = useNavigator();

	return (
		<DemoList
			title="MyUiDemo"
			subtitle="React Native 原生交互与动效组件实验室"
			eyebrow="Component Gallery"
			sectionLabel="组件目录"
			showBack={false}
			data={data}
			accentColor={demoTheme.colors.indigo}
			headerMedia={<HeroCard />}
			onItemPress={item => navigator.push(item.routeName)}
		/>
	);
}

function HeroCard() {
	return (
		<View style={styles.heroCard}>
			<Svg pointerEvents="none" style={StyleSheet.absoluteFill} viewBox="0 0 360 220" preserveAspectRatio="none">
				<Defs>
					<LinearGradient id="heroBg" x1="0" y1="0" x2="1" y2="1">
						<Stop offset="0" stopColor="#0F172A" />
						<Stop offset="0.58" stopColor="#1E1B4B" />
						<Stop offset="1" stopColor="#172554" />
					</LinearGradient>
					<RadialGradient id="heroGlowA" cx="85%" cy="18%" r="55%">
						<Stop offset="0" stopColor="#6366F1" stopOpacity="0.45" />
						<Stop offset="1" stopColor="#6366F1" stopOpacity="0" />
					</RadialGradient>
					<RadialGradient id="heroGlowB" cx="15%" cy="85%" r="50%">
						<Stop offset="0" stopColor="#06B6D4" stopOpacity="0.28" />
						<Stop offset="1" stopColor="#06B6D4" stopOpacity="0" />
					</RadialGradient>
				</Defs>
				<Rect width="360" height="220" fill="url(#heroBg)" />
				<Circle cx="305" cy="40" r="130" fill="url(#heroGlowA)" />
				<Circle cx="52" cy="190" r="110" fill="url(#heroGlowB)" />
			</Svg>

			<View style={styles.heroTopRow}>
				<View style={styles.heroBrandPill}>
					<View style={styles.heroBrandDot} />
					<Text style={styles.heroBrandText}>@sdcx / troika</Text>
				</View>
				<View style={styles.heroVersionPill}>
					<Text style={styles.heroVersionText}>RN 0.85</Text>
				</View>
			</View>

			<View style={styles.lottieStrip}>
				<View style={styles.lottieOrb}>
					<Lottie
						style={styles.lottie}
						source={require('assets/trilo-3.json')}
						autoPlay
						loop
						speed={1}
					/>
				</View>
				<View style={styles.lottieOrb}>
					<Lottie
						style={styles.lottie}
						source={require('assets/trilo-4.json')}
						autoPlay
						loop
						speed={1}
					/>
				</View>
				<View style={styles.lottieOrb}>
					<Lottie
						style={styles.lottie}
						source={require('assets/trilo-5.json')}
						autoPlay
						loop
						speed={1}
					/>
				</View>
			</View>

			<View style={styles.metricsBar}>
				<Metric label="原生组件" value={data.length} />
				<View style={styles.metricDivider} />
				<Metric label="演示场景" value={totalScreens} />
				<View style={styles.metricDivider} />
				<Metric label="平台支持" value="iOS · Android" />
			</View>
		</View>
	);
}

function Metric({ label, value }: { label: string; value: string | number }) {
	return (
		<View style={styles.metric}>
			<Text style={styles.metricValue} numberOfLines={1}>
				{value}
			</Text>
			<Text style={styles.metricLabel}>{label}</Text>
		</View>
	);
}

export default withNavigationItem({})(App);

const heroShadow = Platform.select({
	ios: {
		shadowColor: '#1E1B4B',
		shadowOpacity: 0.22,
		shadowRadius: 20,
		shadowOffset: { width: 0, height: 10 },
	},
	android: {
		elevation: 4,
	},
	default: {},
});

const styles = StyleSheet.create({
	heroCard: {
		borderRadius: 24,
		overflow: 'hidden',
		backgroundColor: '#0F172A',
		padding: 18,
		...heroShadow,
	},
	heroTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	heroBrandPill: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.1)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.16)',
		gap: 6,
	},
	heroBrandDot: {
		width: 6,
		height: 6,
		borderRadius: 3,
		backgroundColor: '#34D399',
	},
	heroBrandText: {
		color: '#F8FAFC',
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.2,
	},
	heroVersionPill: {
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: 'rgba(99, 102, 241, 0.28)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(165, 180, 252, 0.35)',
	},
	heroVersionText: {
		color: '#E0E7FF',
		fontSize: 11,
		fontWeight: '700',
	},
	lottieStrip: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-evenly',
		marginTop: 16,
		paddingVertical: 10,
		paddingHorizontal: 8,
		borderRadius: 18,
		backgroundColor: 'rgba(255, 255, 255, 0.07)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.12)',
	},
	lottieOrb: {
		width: 78,
		height: 78,
		borderRadius: 20,
		backgroundColor: 'rgba(255, 255, 255, 0.92)',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	lottie: {
		height: 74,
		width: 74,
	},
	metricsBar: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 16,
		paddingTop: 14,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: 'rgba(255, 255, 255, 0.14)',
	},
	metric: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	metricDivider: {
		width: StyleSheet.hairlineWidth,
		height: 26,
		backgroundColor: 'rgba(255, 255, 255, 0.16)',
	},
	metricValue: {
		color: '#FFFFFF',
		fontSize: 16,
		lineHeight: 22,
		fontWeight: '800',
		fontVariant: ['tabular-nums'],
	},
	metricLabel: {
		color: '#94A3B8',
		fontSize: 11,
		lineHeight: 15,
		marginTop: 2,
		fontWeight: '600',
	},
});
