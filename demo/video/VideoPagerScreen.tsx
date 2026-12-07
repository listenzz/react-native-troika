import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import PagerView from '@sdcx/pager-view';
import { withNavigationItem } from 'hybrid-navigation';
import { Video } from '@sdcx/video';
import { DemoButton, DemoPanel, DemoSafeAreaView, DemoTopBar, demoTheme } from '../components/DemoKit';
import { LOCAL_MOV_SOURCE, LOCAL_MP4_SOURCE } from './videoSamples';

const GUIDE_STEPS = [
	{
		title: '竖版 .mov 引导卡片（圆角裁剪）',
		desc: '直接使用 require("./guide-vertical.mov") + muted + repeat，切离当前页自动 paused={true} 释放解码负载。',
		source: LOCAL_MOV_SOURCE,
		resizeMode: 'cover' as const,
		badge: 'QuickTime .mov · 3:4',
	},
	{
		title: '横版 .mp4 全幅填充（TextureView）',
		desc: 'Android 默认采用 TextureView，在 PagerView 左右滑动与 20pt 圆角裁切下无穿层黑边残影。',
		source: LOCAL_MP4_SOURCE,
		resizeMode: 'cover' as const,
		badge: 'MP4 · Cover 裁剪',
	},
	{
		title: '同屏双实例独立控制',
		desc: '验证多实例同时挂载时的独立首帧与静音不抢占系统背景音乐（AVAudioSession Ambient / 无 AudioFocus）。',
		source: LOCAL_MP4_SOURCE,
		resizeMode: 'contain' as const,
		badge: '双实例协同',
	},
];

function VideoPagerScreen() {
	const pagerRef = useRef<PagerView>(null);
	const { width } = useWindowDimensions();
	const [page, setPage] = useState(0);
	const [loopCounts, setLoopCounts] = useState<[number, number, number]>([0, 0, 0]);

	const cardWidth = width - 40;
	const cardHeight = Math.min(340, Math.round(cardWidth * 0.92));

	const bumpLoop = (index: 0 | 1 | 2) => {
		setLoopCounts(prev => {
			const next: [number, number, number] = [prev[0], prev[1], prev[2]];
			next[index] += 1;
			return next;
		});
	};

	const goToPage = (target: number) => {
		pagerRef.current?.setPage(target);
		setPage(target);
	};

	return (
		<DemoSafeAreaView style={styles.screen}>
			<DemoTopBar
				title="引导页 PagerView"
				subtitle="圆角静音循环 · 切页自动暂停"
			/>

			<PagerView
				ref={pagerRef}
				style={[styles.pager, { height: cardHeight + 24 }]}
				initialPage={0}
				onPageSelected={(event: { nativeEvent: { position: number } }) =>
					setPage(event.nativeEvent.position)
				}
			>
				{GUIDE_STEPS.map((item, idx) => (
					<View key={item.title} style={styles.pageSlot}>
						<View style={[styles.videoCard, { width: cardWidth, height: cardHeight }]}>
							{idx < 2 ? (
								<Video
									style={StyleSheet.absoluteFill}
									source={item.source}
									resizeMode={item.resizeMode}
									muted
									repeat
									paused={page !== idx}
									onEnd={() => bumpLoop(idx as 0 | 1)}
								/>
							) : (
								<View style={styles.dualGrid}>
									<View style={styles.dualTile}>
										<Video
											style={StyleSheet.absoluteFill}
											source={LOCAL_MOV_SOURCE}
											resizeMode="cover"
											muted
											repeat
											paused={page !== 2}
											onEnd={() => bumpLoop(2)}
										/>
										<View style={styles.tileBadge}>
											<Text style={styles.tileBadgeText}>MOV</Text>
										</View>
									</View>
									<View style={styles.dualTile}>
										<Video
											style={StyleSheet.absoluteFill}
											source={LOCAL_MP4_SOURCE}
											resizeMode="cover"
											muted
											repeat
											paused={page !== 2}
										/>
										<View style={styles.tileBadge}>
											<Text style={styles.tileBadgeText}>MP4</Text>
										</View>
									</View>
								</View>
							)}
							<View style={styles.cardOverlayBadge}>
								<Text style={styles.cardOverlayText}>
									{item.badge} · 循环 {loopCounts[idx]} 次
								</Text>
							</View>
						</View>
					</View>
				))}
			</PagerView>

			<View style={styles.dotsRow}>
				{GUIDE_STEPS.map((item, idx) => (
					<Pressable
						key={item.title}
						style={[styles.dot, page === idx && styles.dotActive]}
						onPress={() => goToPage(idx)}
					/>
				))}
			</View>

			<View style={styles.body}>
				<DemoPanel>
					<Text style={styles.stepTitle}>{GUIDE_STEPS[page].title}</Text>
					<Text style={styles.stepDesc}>{GUIDE_STEPS[page].desc}</Text>
				</DemoPanel>

				<View style={styles.footerActions}>
					<DemoButton
						title="上一页"
						variant="secondary"
						disabled={page === 0}
						style={styles.actionBtn}
						onPress={() => goToPage(Math.max(0, page - 1))}
					/>
					<DemoButton
						title={page < GUIDE_STEPS.length - 1 ? '下一页' : '回到第 1 页'}
						style={styles.actionBtn}
						onPress={() => goToPage((page + 1) % GUIDE_STEPS.length)}
					/>
				</View>
			</View>
		</DemoSafeAreaView>
	);
}

export default withNavigationItem({})(VideoPagerScreen);

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	pager: {
		marginTop: 10,
	},
	pageSlot: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	videoCard: {
		borderRadius: 20,
		overflow: 'hidden',
		backgroundColor: '#111827',
	},
	dualGrid: {
		flex: 1,
		flexDirection: 'row',
		gap: 8,
		padding: 8,
		backgroundColor: '#0F172A',
	},
	dualTile: {
		flex: 1,
		borderRadius: 14,
		overflow: 'hidden',
		backgroundColor: '#1E293B',
	},
	tileBadge: {
		position: 'absolute',
		left: 8,
		top: 8,
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 999,
		backgroundColor: 'rgba(0,0,0,0.55)',
	},
	tileBadgeText: {
		color: '#FFFFFF',
		fontSize: 11,
		fontWeight: '700',
	},
	cardOverlayBadge: {
		position: 'absolute',
		right: 12,
		bottom: 12,
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: 'rgba(0,0,0,0.58)',
	},
	cardOverlayText: {
		color: '#FFFFFF',
		fontSize: 11.5,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	dotsRow: {
		flexDirection: 'row',
		justifyContent: 'center',
		alignItems: 'center',
		gap: 6,
		marginVertical: 10,
	},
	dot: {
		width: 8,
		height: 8,
		borderRadius: 4,
		backgroundColor: '#D4D4D8',
	},
	dotActive: {
		width: 24,
		backgroundColor: demoTheme.colors.text,
	},
	body: {
		flex: 1,
		paddingHorizontal: 20,
		justifyContent: 'space-between',
		paddingBottom: 12,
	},
	stepTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
		marginBottom: 6,
	},
	stepDesc: {
		color: demoTheme.colors.muted,
		fontSize: 13.5,
		lineHeight: 20,
	},
	footerActions: {
		flexDirection: 'row',
		gap: 10,
	},
	actionBtn: {
		flex: 1,
	},
});
