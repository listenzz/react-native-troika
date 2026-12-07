import React, { useEffect, useState } from 'react';
import {
	Image,
	NativeScrollEvent,
	NativeSyntheticEvent,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withNavigationItem } from 'hybrid-navigation';
import { BlurView, GlassView, isLiquidGlassSupported } from '@sdcx/blur';
import BottomSheet, { type BottomSheetState } from '@sdcx/bottom-sheet';
import {
	createOverlayChannel,
	OverlayZIndex,
	type OverlayChannelComponentProps,
} from '@sdcx/overlay';
import { DemoBackButton, DemoButton, DemoPill, demoTheme } from '../components/DemoKit';

const PHOTOS = [
	{ id: '1', title: '极光冰川', tag: 'HDR 风景', color: '#0EA5E9', src: require('../assets/cover.jpg') },
	{ id: '2', title: '唱片封面 · 01', tag: '高饱和色彩', color: '#F97316', src: require('../assets/album-art-1.jpg') },
	{ id: '3', title: '唱片封面 · 02', tag: '明暗对比', color: '#8B5CF6', src: require('../assets/album-art-2.jpg') },
	{ id: '4', title: '唱片封面 · 03', tag: '暖色纹理', color: '#EC4899', src: require('../assets/album-art-4.jpg') },
	{ id: '5', title: '唱片封面 · 04', tag: '细节边缘', color: '#10B981', src: require('../assets/album-art-5.jpg') },
	{ id: '6', title: '唱片封面 · 05', tag: '连续滚动', color: '#EAB308', src: require('../assets/album-art-7.jpg') },
];

interface BlurNoticeState {
	title: string;
	detail: string;
	onClose: () => void;
}

interface BlurAlertState {
	title: string;
	message: string;
	onConfirm: () => void;
}

function BlurNoticeHost({ state, metrics }: OverlayChannelComponentProps<BlurNoticeState>) {
	const { insets } = metrics;
	return (
		<View style={styles.overlayRoot} pointerEvents="box-none" collapsable={false}>
			<BlurView
				blurType="systemThinMaterial"
				intensity={92}
				pointerEvents="box-none"
				style={[styles.noticeCard, { marginTop: insets.top + 64 }]}
			>
				<View style={styles.noticeCopy} pointerEvents="none">
					<Text style={styles.noticeTitle}>{state.title}</Text>
					<Text style={styles.noticeDetail}>{state.detail}</Text>
				</View>
				<Pressable style={styles.noticeClose} onPress={state.onClose}>
					<Text style={styles.noticeCloseText}>关闭</Text>
				</Pressable>
			</BlurView>
		</View>
	);
}

function BlurAlertHost({ state }: OverlayChannelComponentProps<BlurAlertState>) {
	return (
		<BlurView blurType="dark" intensity={60} style={styles.alertBackdrop} pointerEvents="auto">
			<BlurView blurType="systemThickMaterial" intensity={100} style={styles.alertCard}>
				<Text style={styles.alertTitle}>{state.title}</Text>
				<Text style={styles.alertMessage}>{state.message}</Text>
				<DemoButton title="知道了" onPress={state.onConfirm} />
			</BlurView>
		</BlurView>
	);
}

const blurNoticeChannel = createOverlayChannel<BlurNoticeState>({
	key: '__blur_demo_notice__',
	component: BlurNoticeHost,
	zIndex: OverlayZIndex.NOTICE,
	passThroughTouches: true,
});

const blurAlertChannel = createOverlayChannel<BlurAlertState>({
	key: '__blur_demo_alert__',
	component: BlurAlertHost,
	zIndex: OverlayZIndex.BLOCKING,
	passThroughTouches: false,
	interceptBack: true,
});

function BlurCoordinationScreen() {
	const insets = useSafeAreaInsets();
	const [scrollY, setScrollY] = useState(0);
	const [sheetState, setSheetState] = useState<BottomSheetState>('hidden');
	const [passthroughTaps, setPassthroughTaps] = useState(0);
	const [noticeVisible, setNoticeVisible] = useState(false);

	useEffect(() => {
		return () => {
			blurNoticeChannel.hide();
			blurAlertChannel.hide();
		};
	}, []);

	const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
		setScrollY(Math.round(e.nativeEvent.contentOffset.y));
	};

	const toggleNotice = () => {
		if (noticeVisible) {
			blurNoticeChannel.hide();
			setNoticeVisible(false);
		} else {
			blurNoticeChannel.show({
				title: '毛玻璃 Overlay 提示条（box-none）',
				detail: '空白区与外部页面均支持直接点击穿透',
				onClose: () => {
					blurNoticeChannel.hide();
					setNoticeVisible(false);
				},
			});
			setNoticeVisible(true);
		}
	};

	const showGlassAlert = () => {
		blurAlertChannel.show({
			title: '双层毛玻璃 Overlay 弹窗',
			message: '外层暗色柔焦遮罩 + 内层 systemThickMaterial 卡片，验证多 BlurView 协同与 Android 返回键拦截。',
			onConfirm: () => blurAlertChannel.hide(),
		});
	};

	const headerHeight = insets.top + 56;

	return (
		<View style={styles.screen}>
			{/* Scrollable vibrant feed underneath the frosted sticky header & floating dock */}
			<ScrollView
				style={styles.scroll}
				contentContainerStyle={[
					styles.scrollContent,
					{
						paddingTop: headerHeight + 14,
						paddingBottom: insets.bottom + 116,
					},
				]}
				onScroll={handleScroll}
				scrollEventThrottle={16}
			>
				<View style={styles.actionCard}>
					<View style={styles.actionHeader}>
						<Text style={styles.actionTitle}>协同验证面板</Text>
						<DemoPill label={`底层点击 ×${passthroughTaps}`} color="#2563EB" />
					</View>
					<Text style={styles.actionSub}>
						弹出毛玻璃提示条后，尝试直接点击下方「穿透测试按钮」或继续滚动列表，验证双端 pointerEvents="box-none"。
					</Text>
					<View style={styles.btnGrid}>
						<DemoButton
							title={sheetState === 'hidden' ? '打开毛玻璃 BottomSheet' : '收起 BottomSheet'}
							style={styles.gridBtn}
							onPress={() =>
								setSheetState(s => (s === 'hidden' ? 'collapsed' : 'hidden'))
							}
						/>
						<DemoButton
							title={noticeVisible ? '关闭浮层提示条' : '显示毛玻璃提示条'}
							variant="secondary"
							style={styles.gridBtn}
							onPress={toggleNotice}
						/>
						<DemoButton
							title="弹出毛玻璃 Alert"
							variant="outline"
							style={styles.gridBtn}
							onPress={showGlassAlert}
						/>
						<DemoButton
							title="底层穿透测试 +1"
							variant="outline"
							style={styles.gridBtn}
							onPress={() => setPassthroughTaps(c => c + 1)}
						/>
					</View>
				</View>

				{PHOTOS.map(item => (
					<View key={item.id} style={styles.photoCard}>
						<Image source={item.src} style={styles.photoImage} resizeMode="cover" />
						<BlurView blurType="thinDark" intensity={90} style={styles.photoCaption}>
							<View style={[styles.tagDot, { backgroundColor: item.color }]} />
							<View style={styles.captionCopy}>
								<Text style={styles.captionTitle}>{item.title}</Text>
								<Text style={styles.captionTag}>{item.tag}</Text>
							</View>
						</BlurView>
					</View>
				))}
			</ScrollView>

			{/* Frosted sticky navigation header */}
			<BlurView
				blurType="systemChromeMaterial"
				intensity={95}
				style={[styles.stickyHeader, { height: headerHeight, paddingTop: insets.top }]}
			>
				<View style={styles.headerRow}>
					<DemoBackButton />
					<View style={styles.headerTitleWrap}>
						<Text style={styles.headerTitle}>滚动与弹层协同</Text>
						<Text style={styles.headerSub}>scrollY = {scrollY} pt</Text>
					</View>
					<DemoPill label={isLiquidGlassSupported ? 'Glass' : 'Blur'} />
				</View>
			</BlurView>

			{/* Floating bottom glass dock */}
			<View
				style={[styles.dockWrapper, { bottom: Math.max(insets.bottom, 12) + 8 }]}
				pointerEvents="box-none"
			>
				<GlassView glassStyle="regular" interactive style={styles.dock}>
					<Pressable
						style={styles.dockItem}
						onPress={() =>
							setSheetState(s => (s === 'hidden' ? 'collapsed' : 'hidden'))
						}
					>
						<Text style={styles.dockText}>Sheet</Text>
					</Pressable>
					<View style={styles.dockDivider} />
					<Pressable style={styles.dockItem} onPress={toggleNotice}>
						<Text style={styles.dockText}>{noticeVisible ? '隐藏条' : '提示条'}</Text>
					</Pressable>
					<View style={styles.dockDivider} />
					<Pressable style={styles.dockItem} onPress={showGlassAlert}>
						<Text style={styles.dockText}>Alert</Text>
					</Pressable>
				</GlassView>
			</View>

			{/* Frosted top-rounded BottomSheet */}
			<BottomSheet
				peekHeight={230}
				state={sheetState}
				onStateChanged={e => setSheetState(e.nativeEvent.state)}
			>
				<BlurView
					blurType="systemThickMaterial"
					intensity={96}
					style={[styles.sheetBlur, { paddingBottom: insets.bottom + 20 }]}
				>
					<View style={styles.sheetHandle} />
					<View style={styles.sheetHeader}>
						<Text style={styles.sheetTitle}>毛玻璃 BottomSheet</Text>
						<Pressable onPress={() => setSheetState('hidden')}>
							<Text style={styles.sheetClose}>收起</Text>
						</Pressable>
					</View>
					<Text style={styles.sheetDesc}>
						仅设置 borderTopLeftRadius / borderTopRightRadius = 28（底部直角），上下拖动可实时透过毛玻璃观察后方高饱和画面，验证双端非均匀圆角裁剪与动态坐标跟随。
					</Text>
					<View style={styles.sheetActions}>
						<DemoButton
							title="展开至全屏"
							style={styles.flexBtn}
							onPress={() => setSheetState('expanded')}
						/>
						<DemoButton
							title="半屏吸附"
							variant="secondary"
							style={styles.flexBtn}
							onPress={() => setSheetState('collapsed')}
						/>
					</View>
				</BlurView>
			</BottomSheet>
		</View>
	);
}

export default withNavigationItem({})(BlurCoordinationScreen);

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	scroll: {
		flex: 1,
	},
	scrollContent: {
		paddingHorizontal: 16,
		gap: 14,
	},
	stickyHeader: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: 'rgba(0, 0, 0, 0.08)',
		justifyContent: 'center',
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		gap: 10,
	},
	headerTitleWrap: {
		flex: 1,
	},
	headerTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	headerSub: {
		fontSize: 11.5,
		color: demoTheme.colors.muted,
		fontVariant: ['tabular-nums'],
	},
	actionCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		padding: 16,
		gap: 10,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
	},
	actionHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	actionTitle: {
		fontSize: 15,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	actionSub: {
		fontSize: 12.5,
		lineHeight: 18,
		color: demoTheme.colors.muted,
	},
	btnGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginTop: 4,
	},
	gridBtn: {
		width: '48%',
	},
	photoCard: {
		height: 210,
		borderRadius: 20,
		overflow: 'hidden',
		backgroundColor: '#1E293B',
	},
	photoImage: {
		width: '100%',
		height: '100%',
	},
	photoCaption: {
		position: 'absolute',
		left: 12,
		right: 12,
		bottom: 12,
		borderRadius: 14,
		paddingHorizontal: 14,
		paddingVertical: 10,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.25)',
	},
	tagDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
	},
	captionCopy: {
		flex: 1,
	},
	captionTitle: {
		color: '#FFFFFF',
		fontSize: 14.5,
		fontWeight: '700',
	},
	captionTag: {
		color: 'rgba(255, 255, 255, 0.78)',
		fontSize: 11.5,
	},
	dockWrapper: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
	},
	dock: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: 999,
		paddingHorizontal: 8,
		paddingVertical: 6,
		borderWidth: isLiquidGlassSupported ? 0 : StyleSheet.hairlineWidth,
		borderColor: 'rgba(0, 0, 0, 0.12)',
	},
	dockItem: {
		paddingHorizontal: 18,
		paddingVertical: 8,
	},
	dockText: {
		fontSize: 13.5,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	dockDivider: {
		width: StyleSheet.hairlineWidth,
		height: 18,
		backgroundColor: 'rgba(0, 0, 0, 0.14)',
	},
	sheetBlur: {
		flex: 1,
		borderTopLeftRadius: 28,
		borderTopRightRadius: 28,
		borderBottomLeftRadius: 0,
		borderBottomRightRadius: 0,
		paddingHorizontal: 20,
		paddingTop: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.5)',
		gap: 12,
	},
	sheetHandle: {
		alignSelf: 'center',
		width: 38,
		height: 4.5,
		borderRadius: 3,
		backgroundColor: 'rgba(0, 0, 0, 0.2)',
		marginBottom: 4,
	},
	sheetHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	sheetTitle: {
		fontSize: 17,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	sheetClose: {
		fontSize: 14,
		fontWeight: '600',
		color: demoTheme.colors.accent,
	},
	sheetDesc: {
		fontSize: 13,
		lineHeight: 19,
		color: demoTheme.colors.muted,
	},
	sheetActions: {
		flexDirection: 'row',
		gap: 10,
		marginTop: 6,
	},
	flexBtn: {
		flex: 1,
	},
	overlayRoot: {
		...StyleSheet.absoluteFill,
	},
	noticeCard: {
		marginHorizontal: 16,
		borderRadius: 18,
		paddingHorizontal: 16,
		paddingVertical: 12,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.45)',
	},
	noticeCopy: {
		flex: 1,
		gap: 2,
	},
	noticeTitle: {
		fontSize: 13.5,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	noticeDetail: {
		fontSize: 12,
		color: demoTheme.colors.muted,
	},
	noticeClose: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: 'rgba(0, 0, 0, 0.08)',
	},
	noticeCloseText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	alertBackdrop: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 28,
	},
	alertCard: {
		width: '100%',
		borderRadius: 24,
		padding: 22,
		gap: 12,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.5)',
	},
	alertTitle: {
		fontSize: 17,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	alertMessage: {
		fontSize: 13.5,
		lineHeight: 20,
		color: demoTheme.colors.muted,
	},
});
