import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import {
	createOverlayChannel,
	OverlayZIndex,
	useOverlayMetrics,
	type OverlayChannelComponentProps,
} from '@sdcx/overlay';
import { DemoButton, DemoPanel, DemoPill, DemoScreen, demoTheme } from '../components/DemoKit';

interface NoticeState {
	title: string;
	detail: string;
	actionLabel: string;
	elevated: boolean;
	onAction: () => void;
	onClose: () => void;
}

interface LoadingState {
	message: string;
	onCancel: () => void;
}

interface ToastState {
	id: number;
	message: string;
}

function NoticeHost({ state, metrics, zIndex }: OverlayChannelComponentProps<NoticeState>) {
	const { frame, insets } = metrics;
	const landscape = frame.width > frame.height;
	return (
		<View style={styles.root} pointerEvents="box-none" collapsable={false}>
			<View
				pointerEvents="box-none"
				collapsable={false}
				style={[
					styles.noticeWrapper,
					{
						paddingTop: landscape ? Math.max(insets.top, 16) : insets.top + 56,
						paddingHorizontal: Math.max(insets.left, insets.right) + 16,
					},
				]}
			>
				<View
					style={[styles.noticeCard, landscape && styles.noticeCardLandscape]}
					pointerEvents="box-none"
					collapsable={false}
				>
					<View style={styles.noticeBody} pointerEvents="none" collapsable={false}>
						<Text style={styles.noticeTitle}>
							{state.title} · z={zIndex}
						</Text>
						<Text style={styles.noticeDetail}>{state.detail}</Text>
					</View>
					<View style={styles.noticeActions} pointerEvents="box-none">
						<Pressable
							style={({ pressed }) => [
								styles.noticeActionBtn,
								pressed && styles.pressed,
							]}
							onPress={state.onAction}
						>
							<Text style={styles.noticeActionText}>{state.actionLabel}</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [
								styles.noticeCloseBtn,
								pressed && styles.pressed,
							]}
							onPress={state.onClose}
						>
							<Text style={styles.noticeCloseText}>✕</Text>
						</Pressable>
					</View>
				</View>
			</View>
		</View>
	);
}

function LoadingHost({ state }: OverlayChannelComponentProps<LoadingState>) {
	return (
		<View style={styles.loadingMask} pointerEvents="auto" collapsable={false}>
			<View style={styles.loadingCard}>
				<ActivityIndicator size="large" color={demoTheme.colors.accent} />
				<Text style={styles.loadingText}>{state.message}</Text>
				<Text style={styles.loadingHint}>Android 返回键或点击下方按钮可取消</Text>
				<Pressable
					style={({ pressed }) => [styles.loadingCancelBtn, pressed && styles.pressed]}
					onPress={state.onCancel}
				>
					<Text style={styles.loadingCancelText}>取消等待</Text>
				</Pressable>
			</View>
		</View>
	);
}

function ToastHost({ state }: OverlayChannelComponentProps<ToastState>) {
	const opacity = useSharedValue(0);

	useEffect(() => {
		opacity.value = 0;
		opacity.value = withTiming(1, { duration: 180 });
		return () => cancelAnimation(opacity);
	}, [opacity, state.id]);

	const animatedStyle = useAnimatedStyle(() => ({
		opacity: opacity.value,
	}));

	return (
		<View style={styles.toastRoot} pointerEvents="none" collapsable={false}>
			<Animated.View style={[styles.toastCard, animatedStyle]}>
				<Text style={styles.toastText}>{state.message}</Text>
			</Animated.View>
		</View>
	);
}

const noticeChannel = createOverlayChannel<NoticeState>({
	key: '__overlay_demo_notice__',
	component: NoticeHost,
	passThroughTouches: true,
	zIndex: OverlayZIndex.NOTICE,
});

const loadingChannel = createOverlayChannel<LoadingState>({
	key: '__overlay_demo_loading__',
	component: LoadingHost,
	passThroughTouches: false,
	zIndex: OverlayZIndex.BLOCKING,
	interceptBack: true,
});

const toastChannel = createOverlayChannel<ToastState>({
	key: '__overlay_demo_toast_channel__',
	component: ToastHost,
	passThroughTouches: true,
	zIndex: OverlayZIndex.TOAST,
});

let toastSerial = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showTransientToast(message: string) {
	clearTimeout(toastTimer);
	toastChannel.show({ id: ++toastSerial, message });
	toastTimer = setTimeout(() => {
		toastChannel.hide();
	}, 1800);
}

function CoordinationScreen() {
	const navigator = useNavigator();
	const metrics = useOverlayMetrics();
	const [noticeState, setNoticeState] = useState<NoticeState | null>(() => noticeChannel.getState());
	const [preferredElevated, setPreferredElevated] = useState(
		() => noticeChannel.getState()?.elevated ?? false,
	);
	const [pageTapCount, setPageTapCount] = useState(0);
	const [lastEvent, setLastEvent] = useState('尚未触发');
	const loadingToastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const noticeVisible = noticeState !== null;
	const noticeElevated = noticeState ? noticeState.elevated : preferredElevated;

	useEffect(() => {
		const unsub = noticeChannel.subscribe(state => {
			setNoticeState(state);
			if (state) {
				setPreferredElevated(state.elevated);
			}
		});
		return () => {
			unsub();
			if (loadingToastTimerRef.current !== undefined) {
				clearTimeout(loadingToastTimerRef.current);
				loadingToastTimerRef.current = undefined;
			}
		};
	}, []);

	const openNotice = (elevated = noticeElevated) => {
		const z = elevated ? OverlayZIndex.TOAST + 50 : OverlayZIndex.NOTICE;
		setPreferredElevated(elevated);
		noticeChannel.show(
			{
				title: '设备动态提示条',
				detail: '卡片正文透传触摸给页面；仅右侧操作与关闭按钮响应点击。',
				actionLabel: '查看',
				elevated,
				onAction: () => {
					setLastEvent('点击了提示条操作按钮');
					showTransientToast('提示条按钮已响应');
				},
				onClose: () => {
					noticeChannel.hide();
					setLastEvent('已通过关闭钮隐藏提示条');
				},
			},
			{ zIndex: z },
		);
	};

	const toggleNoticeZIndex = () => {
		const current = noticeChannel.getState();
		const next = !(current ? current.elevated : preferredElevated);
		setPreferredElevated(next);
		if (current) {
			noticeChannel.update(
				{ ...current, elevated: next },
				{ zIndex: next ? OverlayZIndex.TOAST + 50 : OverlayZIndex.NOTICE },
			);
			setLastEvent(`提示条 zIndex 已动态切换为 ${next ? 350 : 100}`);
		}
	};

	const startBlockingLoading = () => {
		if (loadingToastTimerRef.current !== undefined) {
			clearTimeout(loadingToastTimerRef.current);
			loadingToastTimerRef.current = undefined;
		}
		const cancel = () => {
			if (loadingToastTimerRef.current !== undefined) {
				clearTimeout(loadingToastTimerRef.current);
				loadingToastTimerRef.current = undefined;
			}
			loadingChannel.hide();
			setLastEvent('Loading 已取消（返回键或按钮）');
		};
		loadingChannel.show(
			{
				message: '正在保存配置（拦截触摸与返回）',
				onCancel: cancel,
			},
			{ onHardwareBackPress: cancel },
		);
		setLastEvent('Loading 已开启（zIndex=200）');
		loadingToastTimerRef.current = setTimeout(() => {
			loadingToastTimerRef.current = undefined;
			if (loadingChannel.isVisible()) {
				showTransientToast('Toast (z=300) 仍浮于 Loading (z=200) 之上');
			}
		}, 400);
	};

	const runRapidShowHideStress = () => {
		setLastEvent('开始 20 次快速 show/hide 竞态压测...');
		for (let i = 0; i < 20; i++) {
			toastChannel.show({ id: ++toastSerial, message: `竞态压测 #${i + 1}` });
			toastChannel.hide();
		}
		showTransientToast('20 次同步 show/hide 竞态完成');
		setLastEvent('20 次快速 show/hide 竞态完成，无泄漏');
	};

	return (
		<DemoScreen
			title="Overlay 协同"
			subtitle="多浮层分层、穿透、实时安全区与快速启停验证"
			eyebrow="Architecture"
		>
			<DemoPanel>
				<View style={styles.headerRow}>
					<Text style={styles.title}>实时窗口指标（无 SafeAreaProvider）</Text>
					<DemoPill
						label={metrics.frame.width > metrics.frame.height ? '横屏' : '竖屏'}
						color={demoTheme.colors.accent}
					/>
				</View>
				<Text style={styles.metricsText}>
					{`frame: ${Math.round(metrics.frame.width)} × ${Math.round(metrics.frame.height)}\n`}
					{`insets: T=${Math.round(metrics.insets.top)} R=${Math.round(metrics.insets.right)} B=${Math.round(metrics.insets.bottom)} L=${Math.round(metrics.insets.left)}`}
				</Text>
				<Text style={styles.caption}>最近事件：{lastEvent}</Text>
			</DemoPanel>

			<DemoPanel>
				<Text style={styles.title}>1. 常驻提示条（z=100）与局部穿透</Text>
				<Text style={styles.caption}>
					开启后点击提示条正文区域应直接穿透到下层页面；点击下方计数按钮可验证页面未被整屏锁死。
				</Text>
				<View style={styles.actions}>
					<DemoButton
						title={noticeVisible ? '关闭常驻提示条' : '打开常驻提示条'}
						onPress={() => {
							if (noticeVisible) {
								noticeChannel.hide();
								setLastEvent('手动关闭提示条');
							} else {
								openNotice();
								setLastEvent(
									`已打开提示条（zIndex=${noticeElevated ? OverlayZIndex.TOAST + 50 : OverlayZIndex.NOTICE}）`,
								);
							}
						}}
					/>
					<DemoButton
						title={`动态切换提示条层级（当前 ${noticeElevated ? 'z=350' : 'z=100'}）`}
						variant="secondary"
						onPress={toggleNoticeZIndex}
					/>
					<DemoButton
						title={`底层页面可交互计数：${pageTapCount}`}
						variant="outline"
						onPress={() => setPageTapCount(c => c + 1)}
					/>
					<DemoButton
						title="打开 showModal 验证提示条置顶"
						variant="outline"
						onPress={() => {
							if (!noticeChannel.isVisible()) {
								openNotice();
							}
							navigator.showModal('TextInputBottomSheet');
						}}
					/>
				</View>
			</DemoPanel>

			<DemoPanel>
				<Text style={styles.title}>2. 阻断 Loading（z=200）+ Toast（z=300）+ 竞态压测</Text>
				<Text style={styles.caption}>
					Loading 拦截触摸和 Android 硬件返回键，Toast 始终显示在其上方；竞态压测验证同步 show→hide 不泄漏僵尸 Surface。
				</Text>
				<View style={styles.actions}>
					<DemoButton title="开启阻断 Loading（400ms 后弹 Toast）" onPress={startBlockingLoading} />
					<DemoButton
						title="发送顶层 Toast（z=300）"
						variant="secondary"
						onPress={() => showTransientToast(`全局穿透 Toast #${toastSerial + 1}`)}
					/>
					<DemoButton
						title="20 次快速 show → hide 竞态压测"
						variant="outline"
						onPress={runRapidShowHideStress}
					/>
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(CoordinationScreen);

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 16,
		lineHeight: 22,
		fontWeight: '700',
	},
	caption: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 6,
	},
	metricsText: {
		color: demoTheme.colors.text,
		fontSize: 13,
		lineHeight: 20,
		marginTop: 10,
		fontVariant: ['tabular-nums'],
	},
	actions: {
		marginTop: 14,
		gap: 10,
	},
	noticeWrapper: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
	},
	noticeCard: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: 'rgba(255, 255, 255, 0.92)',
		borderRadius: 14,
		borderWidth: 1,
		borderColor: 'rgba(15, 23, 42, 0.08)',
		paddingHorizontal: 14,
		paddingVertical: 12,
		gap: 12,
		shadowColor: '#0F172A',
		shadowOpacity: 0.12,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 6 },
		elevation: 6,
	},
	noticeCardLandscape: {
		alignSelf: 'center',
		width: 420,
		maxWidth: '100%',
	},
	noticeBody: {
		flex: 1,
	},
	noticeTitle: {
		color: '#0F172A',
		fontSize: 14,
		fontWeight: '700',
	},
	noticeDetail: {
		color: '#475569',
		fontSize: 12,
		lineHeight: 17,
		marginTop: 2,
	},
	noticeActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	noticeActionBtn: {
		backgroundColor: '#0F172A',
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
	},
	noticeActionText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
	},
	noticeCloseBtn: {
		width: 28,
		height: 28,
		borderRadius: 14,
		backgroundColor: 'rgba(15, 23, 42, 0.08)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	noticeCloseText: {
		color: '#0F172A',
		fontSize: 12,
		fontWeight: '700',
	},
	loadingMask: {
		flex: 1,
		backgroundColor: 'rgba(15, 23, 42, 0.42)',
		alignItems: 'center',
		justifyContent: 'center',
		padding: 24,
	},
	loadingCard: {
		width: 260,
		backgroundColor: '#FFFFFF',
		borderRadius: 20,
		padding: 22,
		alignItems: 'center',
		gap: 10,
	},
	loadingText: {
		color: '#0F172A',
		fontSize: 15,
		fontWeight: '700',
		textAlign: 'center',
	},
	loadingHint: {
		color: '#64748B',
		fontSize: 12,
		textAlign: 'center',
	},
	loadingCancelBtn: {
		marginTop: 6,
		paddingHorizontal: 16,
		paddingVertical: 8,
		borderRadius: 10,
		backgroundColor: '#F1F5F9',
	},
	loadingCancelText: {
		color: '#0F172A',
		fontSize: 13,
		fontWeight: '600',
	},
	toastRoot: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
	},
	toastCard: {
		backgroundColor: 'rgba(15, 23, 42, 0.92)',
		paddingHorizontal: 18,
		paddingVertical: 11,
		borderRadius: 999,
	},
	toastText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	pressed: {
		opacity: 0.65,
	},
});
