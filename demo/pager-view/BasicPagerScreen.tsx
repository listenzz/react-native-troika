import React, { useCallback, useState } from 'react';
import {
	Animated,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import PagerView, { type PagerViewOverScrollMode } from '@sdcx/pager-view';
import TabBar from '../components/TabBar';
import usePagerView from '../components/usePagerView';
import { DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../components/DemoKit';

const AnimatedPagerView = Animated.createAnimatedComponent<typeof PagerView>(PagerView);

const TABS = ['概览', '间距', '弹性', '输入'] as const;
const ACCENTS = [
	demoTheme.colors.blue,
	demoTheme.colors.cyan,
	demoTheme.colors.violet,
	demoTheme.colors.green,
] as const;

const MARGINS = [0, 12, 24] as const;
const OVERSCROLL_MODES: ReadonlyArray<PagerViewOverScrollMode> = ['auto', 'always', 'never'];

function BasicPagerScreen() {
	const {
		pagerRef,
		setPage,
		page,
		position,
		offset,
		isIdle,
		onPageScroll,
		onPageSelected,
		onPageScrollStateChanged,
	} = usePagerView(0);

	const [pageMargin, setPageMargin] = useState<number>(12);
	const [overdrag, setOverdrag] = useState(true);
	const [overScrollMode, setOverScrollMode] = useState<PagerViewOverScrollMode>('auto');
	const [scrollEnabled, setScrollEnabled] = useState(true);
	const [imperativeLocked, setImperativeLocked] = useState(false);
	const [note, setNote] = useState('');

	const cycleMargin = useCallback(() => {
		setPageMargin(prev => {
			const idx = MARGINS.indexOf(prev as (typeof MARGINS)[number]);
			return MARGINS[(idx + 1) % MARGINS.length];
		});
	}, []);

	const cycleOverScrollMode = useCallback(() => {
		setOverScrollMode(prev => {
			const idx = OVERSCROLL_MODES.indexOf(prev);
			return OVERSCROLL_MODES[(idx + 1) % OVERSCROLL_MODES.length];
		});
	}, []);

	const toggleImperativeLock = useCallback(() => {
		setImperativeLocked(prev => {
			const next = !prev;
			pagerRef.current?.setScrollEnabled(!next);
			return next;
		});
	}, [pagerRef]);

	return (
		<DemoSafeAreaView edges={['top', 'bottom']}>
			<DemoTopBar
				title="基础分页与交互控制"
				subtitle={`第 ${page + 1}/${TABS.length} 页 · ${isIdle ? 'idle' : 'moving'}`}
			/>

			<TabBar
				tabs={[...TABS]}
				onTabPress={index => setPage(index, true)}
				position={position}
				offset={offset}
				page={page}
				isIdle={isIdle}
			/>

			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				style={styles.controlsBar}
				contentContainerStyle={styles.controlsContent}
			>
				<Chip
					testID="pager-basic-margin"
					label={`pageMargin: ${pageMargin}`}
					onPress={cycleMargin}
				/>
				<Chip
					testID="pager-basic-overdrag"
					label={`overdrag: ${overdrag ? 'on' : 'off'}`}
					active={overdrag}
					onPress={() => setOverdrag(v => !v)}
				/>
				<Chip
					testID="pager-basic-overscroll"
					label={`overScroll: ${overScrollMode}`}
					onPress={cycleOverScrollMode}
				/>
				<Chip
					testID="pager-basic-scroll"
					label={`scrollEnabled: ${scrollEnabled ? 'on' : 'off'}`}
					active={!scrollEnabled}
					onPress={() => {
						setImperativeLocked(false);
						setScrollEnabled(v => !v);
					}}
				/>
				<Chip
					testID="pager-basic-imperative-lock"
					label={imperativeLocked ? '命令锁定中' : '命令式锁滑动'}
					active={imperativeLocked}
					onPress={toggleImperativeLock}
				/>
				<Chip
					testID="pager-basic-jump-last"
					label="直达末页(无动画)"
					onPress={() => setPage(TABS.length - 1, false)}
				/>
			</ScrollView>

			<AnimatedPagerView
				ref={pagerRef}
				testID="pager-basic-view"
				style={styles.pager}
				initialPage={0}
				pageMargin={pageMargin}
				overdrag={overdrag}
				overScrollMode={overScrollMode}
				scrollEnabled={scrollEnabled}
				keyboardDismissMode="on-drag"
				onPageScroll={onPageScroll}
				onPageSelected={onPageSelected}
				onPageScrollStateChanged={onPageScrollStateChanged}
			>
				{TABS.map((title, idx) => {
					const accent = ACCENTS[idx];
					return (
						<View key={title} style={styles.page}>
							<View style={styles.card}>
								<View style={[styles.badge, { backgroundColor: demoTint(accent, '18') }]}>
									<Text style={[styles.badgeText, { color: accent }]}>
										PAGE 0{idx + 1} · {title}
									</Text>
								</View>
								<Text style={styles.cardTitle}>{title}验证页</Text>
								<Text style={styles.cardDesc}>
									{idx === 0 &&
										'左边缘右滑会放行 hybrid-navigation 侧滑返回；上方 TabBar 指示条由 Animated.event(useNativeDriver: true) 直接驱动。'}
									{idx === 1 &&
										'调整 pageMargin（0 / 12 / 24）时由原生 Slot 间距承载，不压缩页面自身宽度，保持原生分页物理吸附。'}
									{idx === 2 &&
										'切换 overdrag 与 overScrollMode，观察首尾弹性阻尼或 Android 原生 EdgeEffect 边界反馈。'}
									{idx === 3 &&
										'聚焦下方输入框弹出软键盘后，直接横向拖动页面验证 keyboardDismissMode="on-drag" 双端原生收键盘。'}
								</Text>
								{idx === 3 && (
									<TextInput
										testID="pager-basic-input"
										value={note}
										onChangeText={setNote}
										placeholder="点此输入文本，然后左右拖动翻页..."
										placeholderTextColor={demoTheme.colors.subtle}
										style={styles.input}
									/>
								)}
								<View style={styles.actionRow}>
									<Pressable
										disabled={idx === 0}
										onPress={() => setPage(idx - 1, true)}
										style={[styles.navBtn, idx === 0 && styles.navBtnDisabled]}
									>
										<Text style={styles.navBtnText}>上一页</Text>
									</Pressable>
									<Pressable
										disabled={idx === TABS.length - 1}
										onPress={() => setPage(idx + 1, true)}
										style={[styles.navBtn, idx === TABS.length - 1 && styles.navBtnDisabled]}
									>
										<Text style={styles.navBtnText}>下一页</Text>
									</Pressable>
								</View>
							</View>
						</View>
					);
				})}
			</AnimatedPagerView>
		</DemoSafeAreaView>
	);
}

function Chip({
	label,
	active,
	onPress,
	testID,
}: {
	label: string;
	active?: boolean;
	onPress: () => void;
	testID?: string;
}) {
	return (
		<Pressable
			testID={testID}
			onPress={onPress}
			style={({ pressed }) => [
				styles.chip,
				active && styles.chipActive,
				pressed && styles.chipPressed,
			]}
		>
			<Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	controlsBar: {
		flexGrow: 0,
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	controlsContent: {
		paddingHorizontal: 14,
		paddingVertical: 10,
		gap: 8,
	},
	chip: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.accent,
	},
	chipPressed: {
		opacity: 0.78,
	},
	chipText: {
		color: demoTheme.colors.text,
		fontSize: 12,
		fontWeight: '600',
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	pager: {
		flex: 1,
	},
	page: {
		flex: 1,
		padding: 16,
		justifyContent: 'center',
	},
	card: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		padding: 22,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	badge: {
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
	},
	badgeText: {
		fontSize: 11,
		fontWeight: '700',
		letterSpacing: 0.5,
	},
	cardTitle: {
		color: demoTheme.colors.text,
		fontSize: 20,
		fontWeight: '700',
	},
	cardDesc: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 21,
	},
	input: {
		height: 44,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: demoTheme.colors.line,
		backgroundColor: demoTheme.colors.background,
		paddingHorizontal: 12,
		color: demoTheme.colors.text,
		fontSize: 14,
	},
	actionRow: {
		flexDirection: 'row',
		gap: 10,
		marginTop: 6,
	},
	navBtn: {
		flex: 1,
		height: 40,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	navBtnDisabled: {
		opacity: 0.4,
	},
	navBtnText: {
		color: demoTheme.colors.text,
		fontSize: 13.5,
		fontWeight: '600',
	},
});

export default withNavigationItem({})(BasicPagerScreen);
