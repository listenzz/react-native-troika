import BottomSheet, { type BottomSheetState } from '@sdcx/bottom-sheet';
import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import { PullToRefresh } from '@sdcx/pull-to-refresh';
import { withNavigationItem } from 'hybrid-navigation';
import React, { useRef, useState } from 'react';
import {
	FlatList,
	Keyboard,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../overlay/Toast';
import { DemoButton, DemoPanel, DemoPill, DemoTopBar, demoTheme } from '../../components/DemoKit';
import { LottiePullToRefreshFooter } from '../../pull-to-refresh/PullToRefresh/LottiePullToRefreshFooter';
import { LottiePullToRefreshHeader } from '../../pull-to-refresh/PullToRefresh/LottiePullToRefreshHeader';
import TimePicker from '../../wheel-picker/TimePicker';
import { BottomModal } from '../BottomModal';

type CoordinationTab = 'refresh' | 'wheel';

interface ListEntry {
	id: string;
	title: string;
	taps: number;
}

function createInitialItems(): ListEntry[] {
	return Array.from({ length: 14 }, (_, index) => ({
		id: `coord-${index + 1}`,
		title: `协同列表条目 #${index + 1}`,
		taps: 0,
	}));
}

function BottomSheetCoordination() {
	const insets = useSafeAreaInsets();
	const toast = useToast();
	const [sheetState, setSheetState] = useState<BottomSheetState>('collapsed');
	const [activeTab, setActiveTab] = useState<CoordinationTab>('refresh');
	const [items, setItems] = useState<ListEntry[]>(createInitialItems);
	const [refreshing, setRefreshing] = useState(false);
	const [loadingMore, setLoadingMore] = useState(false);
	const [time, setTime] = useState({ hour: 9, minute: 30 });
	const [liftModalMounted, setLiftModalMounted] = useState(false);
	const [liftModalVisible, setLiftModalVisible] = useState(false);
	const [longFormMounted, setLongFormMounted] = useState(false);
	const [longFormVisible, setLongFormVisible] = useState(false);
	const [liftInput, setLiftInput] = useState('');
	const [longFormValues, setLongFormValues] = useState<string[]>(() =>
		Array.from({ length: 10 }, () => ''),
	);
	const [saveCount, setSaveCount] = useState(0);
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const handleRefresh = () => {
		if (refreshing) return;
		setRefreshing(true);
		timerRef.current = setTimeout(() => {
			setItems(previous => [
				{
					id: `refresh-${Date.now()}`,
					title: `最新刷新条目 · #${previous.length + 1}`,
					taps: 0,
				},
				...previous,
			]);
			setRefreshing(false);
		}, 900);
	};

	const handleLoadMore = () => {
		if (loadingMore) return;
		setLoadingMore(true);
		timerRef.current = setTimeout(() => {
			setItems(previous => [
				...previous,
				{
					id: `more-${Date.now()}`,
					title: `加载更多条目 · #${previous.length + 1}`,
					taps: 0,
				},
			]);
			setLoadingMore(false);
		}, 900);
	};

	const handleItemPress = (targetId: string) => {
		setItems(previous =>
			previous.map(entry =>
				entry.id === targetId ? { ...entry, taps: entry.taps + 1 } : entry,
			),
		);
	};

	const openLiftModal = () => {
		setLiftModalMounted(true);
		setLiftModalVisible(true);
	};

	const handleLiftModalClosed = () => {
		setLiftModalVisible(false);
		setLiftModalMounted(false);
	};

	const openLongForm = () => {
		setLongFormMounted(true);
		setLongFormVisible(true);
	};

	const handleLongFormClosed = () => {
		setLongFormVisible(false);
		setLongFormMounted(false);
	};

	const handleLiftSave = () => {
		Keyboard.dismiss();
		setSaveCount(count => count + 1);
		toast.text(`已保存(${saveCount + 1}): ${liftInput.trim() || '默认名称'}`);
		setLiftModalVisible(false);
	};

	return (
		<KeyboardInsetsView style={styles.root}>
			<View style={[styles.background, { paddingTop: insets.top }]} collapsable={false}>
				<DemoTopBar
					title="顶层协同演示"
					subtitle="Scroll + Keyboard Coordination"
					right={<DemoPill label={sheetState} color={demoTheme.colors.text} />}
				/>
				<View style={styles.controlsArea}>
					<DemoPanel>
						<Text style={styles.panelTitle}>核心协同验证</Text>
						<Text style={styles.panelDesc}>
							1. 收起态上拖列表先展开弹层；展开后列表区下拉刷新、惯性滑到底自动加载更多，抓手区下拉收起。{'\n'}
							2. 切换到滚轮页，在 NestedScrollView 内滚动 WheelPicker 不误触外层与弹层。{'\n'}
							3. 打开短/长表单 Lift 输入弹层（keyboardBehavior=&quot;lift&quot;），聚焦末项输入框仍完整露在键盘上方。
						</Text>
						<View style={styles.buttonRow}>
							<DemoButton
								title={sheetState === 'expanded' ? '收起面板' : '展开面板'}
								onPress={() =>
									setSheetState(current => (current === 'expanded' ? 'collapsed' : 'expanded'))
								}
								style={styles.flexButton}
							/>
							<DemoButton
								title={`短表单 Lift(${saveCount})`}
								onPress={openLiftModal}
								style={styles.flexButton}
							/>
							<DemoButton
								title="长表单 Lift"
								onPress={openLongForm}
								style={styles.flexButton}
							/>
						</View>
					</DemoPanel>
				</View>
			</View>

			<BottomSheet
				peekHeight={230 + insets.bottom}
				state={sheetState}
				draggable
				onStateChanged={event => setSheetState(event.nativeEvent.state)}
				style={[styles.sheet, { top: insets.top + 68 }]}
				contentContainerStyle={styles.sheetContent}
			>
				<View style={styles.sheetHeader} testID="coord-sheet-grabber">
					<View style={styles.grabber} />
					<View style={styles.tabRow}>
						<Pressable
							testID="coord-tab-refresh"
							style={[styles.tabButton, activeTab === 'refresh' && styles.tabButtonActive]}
							onPress={() => setActiveTab('refresh')}
						>
							<Text style={[styles.tabLabel, activeTab === 'refresh' && styles.tabLabelActive]}>
								嵌套刷新 ({items.length})
							</Text>
						</Pressable>
						<Pressable
							testID="coord-tab-wheel"
							style={[styles.tabButton, activeTab === 'wheel' && styles.tabButtonActive]}
							onPress={() => setActiveTab('wheel')}
						>
							<Text style={[styles.tabLabel, activeTab === 'wheel' && styles.tabLabelActive]}>
								滚轮 {String(time.hour).padStart(2, '0')}:{String(time.minute).padStart(2, '0')}
							</Text>
						</Pressable>
					</View>
				</View>

				{activeTab === 'refresh' ? (
					<NestedScrollView style={styles.flex}>
							<NestedScrollViewHeader stickyHeaderBeginIndex={1}>
								<View style={styles.nestedBanner} collapsable={false}>
								<Text style={styles.nestedBannerTitle}>NestedScrollView 头部</Text>
								<Text style={styles.nestedBannerSub}>上滑先展开弹层 → 折叠本区 → 列表滚动</Text>
							</View>
								<View style={styles.stickyBar} collapsable={false}>
								<Text style={styles.stickyTitle}>吸顶栏 · 下拉列表触发刷新，拖上方抓手收起弹层</Text>
							</View>
						</NestedScrollViewHeader>
						<PullToRefresh
							style={styles.flex}
							header={
								<LottiePullToRefreshHeader refreshing={refreshing} onRefresh={handleRefresh} />
							}
							footer={
								<LottiePullToRefreshFooter
									refreshing={loadingMore}
									onRefresh={handleLoadMore}
								/>
							}
						>
							<FlatList
								data={items}
								keyExtractor={entry => entry.id}
								nestedScrollEnabled
								contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24 }}
								renderItem={({ item }) => (
									<Pressable
										style={({ pressed }) => [styles.itemCard, pressed && styles.pressed]}
										onPress={() => handleItemPress(item.id)}
									>
										<Text style={styles.itemTitle}>{item.title}</Text>
										<Text style={styles.itemBadge}>+{item.taps}</Text>
									</Pressable>
								)}
							/>
						</PullToRefresh>
					</NestedScrollView>
				) : (
					<NestedScrollView style={styles.flex}>
						<NestedScrollViewHeader stickyHeaderBeginIndex={1}>
							<View style={styles.nestedBanner} collapsable={false}>
								<Text style={styles.nestedBannerTitle}>NestedScrollView + WheelPicker</Text>
								<Text style={styles.nestedBannerSub}>拖本区折叠头部，拖滚轮仅响应滚轮</Text>
							</View>
							<View style={styles.stickyBar} collapsable={false}>
								<Text style={styles.stickyTitle}>
									当前选择：{String(time.hour).padStart(2, '0')}:{String(time.minute).padStart(2, '0')}
								</Text>
							</View>
						</NestedScrollViewHeader>
						<ScrollView style={styles.flex} nestedScrollEnabled contentContainerStyle={styles.wheelWrap}>
							<Text style={styles.wheelHint}>
								上下滚动滚轮不应联动 NestedScrollView 或 BottomSheet
							</Text>
							<TimePicker
								hour={time.hour}
								minute={time.minute}
								onValueChanged={(hour, minute) => setTime({ hour, minute })}
							/>
						</ScrollView>
					</NestedScrollView>
				)}
			</BottomSheet>

			{liftModalMounted ? (
					<View
						style={[StyleSheet.absoluteFill, styles.liftModalHost]}
						pointerEvents="box-none"
						collapsable={false}
					>
						<BottomModal
							fitToContents
							draggable
							keyboardBehavior="lift"
							visible={liftModalVisible}
							onClose={handleLiftModalClosed}
							modalContentStyle={styles.liftModalContent}
						>
					<View style={styles.modalCard}>
						<View style={styles.grabber} />
						<Text style={styles.modalTitle}>keyboardBehavior=&quot;lift&quot; 原生避让</Text>
						<Text style={styles.modalHint}>
							未配置 extraHeight，直接 autoFocus 打开弹层并验证按钮精准命中。
						</Text>
						<TextInput
							autoFocus
							testID="coord-lift-input"
							style={styles.modalInput}
							value={liftInput}
							onChangeText={setLiftInput}
							placeholder="自动聚焦输入内容"
							placeholderTextColor={demoTheme.colors.subtle}
						/>
						<Pressable
							testID="coord-lift-save"
							style={({ pressed }) => [
								styles.modalButton,
								{ marginBottom: insets.bottom || 16 },
								pressed && styles.pressed,
							]}
							onPress={handleLiftSave}
						>
							<Text style={styles.modalButtonText}>保存并关闭</Text>
						</Pressable>
					</View>
						</BottomModal>
					</View>
			) : null}

			{longFormMounted ? (
				<View
					style={[StyleSheet.absoluteFill, styles.liftModalHost]}
					pointerEvents="box-none"
					collapsable={false}
				>
					<BottomModal
						draggable
						keyboardBehavior="lift"
						visible={longFormVisible}
						onClose={handleLongFormClosed}
						style={styles.longFormModal}
						modalContentStyle={[styles.liftModalContent, styles.longFormSheet]}
					>
						<View style={styles.longFormCard}>
							<View style={styles.grabber} />
							<Text style={styles.modalTitle}>全高长表单 Lift 避让</Text>
							<ScrollView
								style={styles.flex}
								nestedScrollEnabled
								keyboardShouldPersistTaps="handled"
								contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
							>
								{longFormValues.map((value, index) => (
									<View key={index} style={styles.longFormField}>
										<Text style={styles.longFormLabel}>表单项 #{index + 1}</Text>
										<TextInput
											testID={`coord-long-input-${index + 1}`}
											style={styles.modalInput}
											value={value}
											onChangeText={next =>
												setLongFormValues(prev =>
													prev.map((item, idx) => (idx === index ? next : item)),
												)
											}
											placeholder={`输入第 ${index + 1} 项内容`}
											placeholderTextColor={demoTheme.colors.subtle}
										/>
									</View>
								))}
								<Pressable
									style={({ pressed }) => [styles.modalButton, pressed && styles.pressed]}
									onPress={() => {
										Keyboard.dismiss();
										setLongFormVisible(false);
									}}
								>
									<Text style={styles.modalButtonText}>完成并关闭</Text>
								</Pressable>
							</ScrollView>
						</View>
					</BottomModal>
				</View>
			) : null}
		</KeyboardInsetsView>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	background: {
		flex: 1,
	},
	controlsArea: {
		paddingHorizontal: 16,
		paddingTop: 8,
	},
	panelTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: demoTheme.colors.text,
		marginBottom: 6,
	},
	panelDesc: {
		fontSize: 13,
		lineHeight: 20,
		color: demoTheme.colors.muted,
		marginBottom: 14,
	},
	buttonRow: {
		flexDirection: 'row',
		gap: 10,
	},
	flexButton: {
		flex: 1,
	},
	flex: {
		flex: 1,
	},
	sheet: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		zIndex: 2,
	},
	sheetContent: {
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		overflow: 'hidden',
		...Platform.select({
			ios: {
				shadowColor: '#0F172A',
				shadowOpacity: 0.12,
				shadowRadius: 20,
				shadowOffset: { width: 0, height: -6 },
			},
			android: {
				elevation: 10,
			},
			default: {},
		}),
	},
	sheetHeader: {
		paddingTop: 10,
		paddingHorizontal: 16,
		paddingBottom: 10,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
		backgroundColor: demoTheme.colors.surface,
	},
	grabber: {
		alignSelf: 'center',
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
		marginBottom: 10,
	},
	tabRow: {
		flexDirection: 'row',
		gap: 8,
	},
	tabButton: {
		flex: 1,
		height: 36,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tabButtonActive: {
		backgroundColor: demoTheme.colors.accent,
	},
	tabLabel: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	tabLabelActive: {
		color: '#FFFFFF',
	},
	nestedBanner: {
		height: 84,
		paddingHorizontal: 16,
		justifyContent: 'center',
		backgroundColor: demoTheme.colors.background,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	nestedBannerTitle: {
		fontSize: 15,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	nestedBannerSub: {
		fontSize: 12,
		color: demoTheme.colors.muted,
		marginTop: 4,
	},
	stickyBar: {
		height: 42,
		paddingHorizontal: 16,
		justifyContent: 'center',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	stickyTitle: {
		fontSize: 12,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	itemCard: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 14,
		marginBottom: 8,
	},
	itemTitle: {
		fontSize: 14,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	itemBadge: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	wheelWrap: {
		padding: 16,
	},
	wheelHint: {
		fontSize: 13,
		color: demoTheme.colors.muted,
		marginBottom: 12,
		textAlign: 'center',
	},
	liftModalHost: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		zIndex: 10,
		elevation: 16,
	},
	liftModalContent: {
		...Platform.select({
			android: {
				elevation: 18,
			},
			default: {},
		}),
	},
	modalCard: {
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingTop: 10,
		paddingHorizontal: 20,
	},
	longFormModal: {
		top: 72,
	},
	longFormSheet: {
		flex: 1,
	},
	longFormCard: {
		flex: 1,
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingTop: 10,
		paddingHorizontal: 20,
	},
	longFormField: {
		marginBottom: 4,
	},
	longFormLabel: {
		fontSize: 12,
		fontWeight: '600',
		color: demoTheme.colors.muted,
		marginBottom: 6,
	},
	modalTitle: {
		fontSize: 17,
		fontWeight: '700',
		color: demoTheme.colors.text,
		textAlign: 'center',
		marginBottom: 6,
	},
	modalHint: {
		fontSize: 13,
		lineHeight: 19,
		color: demoTheme.colors.muted,
		marginBottom: 14,
		textAlign: 'center',
	},
	modalInput: {
		backgroundColor: demoTheme.colors.surfaceMuted,
		paddingHorizontal: 16,
		paddingVertical: Platform.OS === 'ios' ? 14 : 11,
		borderRadius: 14,
		color: demoTheme.colors.text,
		fontSize: 15,
		marginBottom: 16,
	},
	modalButton: {
		height: 46,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.accent,
		alignItems: 'center',
		justifyContent: 'center',
	},
	modalButtonText: {
		color: '#FFFFFF',
		fontSize: 15,
		fontWeight: '700',
	},
	pressed: {
		opacity: 0.78,
	},
});

export default withNavigationItem({})(BottomSheetCoordination);
