import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Reanimated, {
	Extrapolation,
	interpolate,
	runOnJS,
	useAnimatedStyle,
	useDerivedValue,
	useEvent,
	useSharedValue,
	type SharedValue,
} from 'react-native-reanimated';
import PagerView, {
	type PageScrollState,
	type PageScrollStateChangedNativeEvent,
	type PagerViewOnPageScrollEvent,
	type PagerViewOnPageSelectedEvent,
} from '@sdcx/pager-view';
import { DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../components/DemoKit';

const ReanimatedPagerView = Reanimated.createAnimatedComponent(PagerView);

const CARDS = [
	{ key: 'worklet-0', title: 'UI 线程直驱', desc: 'onPageScroll 经 Fabric EventEmitter 直达 Reanimated Worklet，不经过 JS 桥接。', color: demoTheme.colors.blue },
	{ key: 'worklet-1', title: '精确顺序保障', desc: '停稳时先派发 pageScrollState="idle" 再派发 onPageSelected，兼容 if (!isIdle.value) return 守卫。', color: demoTheme.colors.cyan },
	{ key: 'worklet-2', title: '无缝边界外推', desc: '首尾 overdrag 时保持 position + offset 连续单调，指示条可自然跟手弹性伸缩。', color: demoTheme.colors.violet },
	{ key: 'worklet-3', title: '零重壳低开销', desc: '去掉 SwiftUI / Fragment 包装层，快速切页与并发动画均保持稳定帧率。', color: demoTheme.colors.green },
] as const;

function ReanimatedPagerScreen() {
	const pagerRef = useRef<PagerView>(null);
	const [activePage, setActivePage] = useState(0);
	const [stateLabel, setStateLabel] = useState<PageScrollState>('idle');
	const [barWidth, setBarWidth] = useState(0);

	const isIdle = useSharedValue(true);
	const position = useSharedValue(0);
	const scrollOffset = useSharedValue(0);

	const scrollX = useDerivedValue(() => position.value + scrollOffset.value);

	const onPageScroll = useEvent<PagerViewOnPageScrollEvent>(
		event => {
			'worklet';
			position.value = event.position;
			scrollOffset.value = event.offset;
		},
		['onPageScroll'],
	);

	// Mirrors ldmower's Home/usePagerView pattern where onPageSelected checks isIdle.value.
	const onPageSelected = useEvent<PagerViewOnPageSelectedEvent>(
		event => {
			'worklet';
			if (!isIdle.value) {
				return;
			}
			scrollOffset.value = 0;
			position.value = event.position;
			runOnJS(setActivePage)(event.position);
		},
		['onPageSelected'],
	);

	const onPageScrollStateChanged = useEvent<PageScrollStateChangedNativeEvent>(
		event => {
			'worklet';
			isIdle.value = event.pageScrollState === 'idle';
			runOnJS(setStateLabel)(event.pageScrollState);
		},
		['onPageScrollStateChanged'],
	);

	const indicatorStyle = useAnimatedStyle(() => {
		const segmentWidth = barWidth > 0 ? barWidth / CARDS.length : 0;
		const translateX = scrollX.value * segmentWidth;
		return {
			width: Math.max(0, segmentWidth - 8),
			transform: [{ translateX: translateX + 4 }],
		};
	});

	return (
		<DemoSafeAreaView edges={['top', 'bottom']}>
			<DemoTopBar
				title="Reanimated Worklet 联动"
				subtitle={`active=${activePage} · state=${stateLabel}`}
			/>

			<View style={styles.tabWrap}>
				<View
					style={styles.tabTrack}
					onLayout={e => setBarWidth(e.nativeEvent.layout.width)}
				>
					<Reanimated.View style={[styles.tabThumb, indicatorStyle]} />
					{CARDS.map((card, idx) => (
						<Pressable
							key={card.key}
							testID={`pager-reanimated-tab-${idx}`}
							style={styles.tabBtn}
							onPress={() => pagerRef.current?.setPage(idx)}
						>
							<Text
								style={[
									styles.tabText,
									activePage === idx && styles.tabTextActive,
								]}
							>
								Tab {idx + 1}
							</Text>
						</Pressable>
					))}
				</View>
			</View>

			<ReanimatedPagerView
				ref={pagerRef}
				testID="pager-reanimated-view"
				style={styles.pager}
				initialPage={0}
				pageMargin={16}
				overdrag
				onPageScroll={onPageScroll}
				onPageSelected={onPageSelected}
				onPageScrollStateChanged={onPageScrollStateChanged}
			>
				{CARDS.map((card, idx) => (
					<AnimatedSlideCard
						key={card.key}
						index={idx}
						title={card.title}
						desc={card.desc}
						color={card.color}
						scrollX={scrollX}
					/>
				))}
			</ReanimatedPagerView>
		</DemoSafeAreaView>
	);
}

function AnimatedSlideCard({
	index,
	title,
	desc,
	color,
	scrollX,
}: {
	index: number;
	title: string;
	desc: string;
	color: string;
	scrollX: SharedValue<number>;
}) {
	const cardAnimatedStyle = useAnimatedStyle(() => {
		const dist = Math.abs(scrollX.value - index);
		const scale = interpolate(dist, [0, 1], [1, 0.92], Extrapolation.CLAMP);
		const opacity = interpolate(dist, [0, 1], [1, 0.6], Extrapolation.CLAMP);
		return {
			opacity,
			transform: [{ scale }],
		};
	});

	return (
		<View style={styles.page}>
			<Reanimated.View style={[styles.card, cardAnimatedStyle]}>
				<View style={[styles.pill, { backgroundColor: demoTint(color, '1A') }]}>
					<Text style={[styles.pillText, { color }]}>WORKLET SLIDE 0{index + 1}</Text>
				</View>
				<Text style={styles.cardTitle}>{title}</Text>
				<Text style={styles.cardDesc}>{desc}</Text>
			</Reanimated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	tabWrap: {
		paddingHorizontal: 16,
		paddingVertical: 12,
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	tabTrack: {
		flexDirection: 'row',
		height: 40,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.surfaceMuted,
		position: 'relative',
		alignItems: 'center',
	},
	tabThumb: {
		position: 'absolute',
		top: 4,
		bottom: 4,
		left: 0,
		borderRadius: 9,
		backgroundColor: demoTheme.colors.surface,
	},
	tabBtn: {
		flex: 1,
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
	},
	tabText: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		fontWeight: '600',
	},
	tabTextActive: {
		color: demoTheme.colors.text,
	},
	pager: {
		flex: 1,
	},
	page: {
		flex: 1,
		padding: 20,
		justifyContent: 'center',
	},
	card: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 24,
		padding: 26,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	pill: {
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
	},
	pillText: {
		fontSize: 11,
		fontWeight: '700',
	},
	cardTitle: {
		color: demoTheme.colors.text,
		fontSize: 22,
		fontWeight: '700',
	},
	cardDesc: {
		color: demoTheme.colors.muted,
		fontSize: 14.5,
		lineHeight: 22,
	},
});

export default withNavigationItem({})(ReanimatedPagerScreen);
