import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import { createSoundEffect, type SoundEffect, useAudioPlayer } from '@sdcx/audio';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { DEMO_SFX_ITEMS, DEMO_TRACKS, formatAudioTime } from './audioSamples';

const SFX_RATES = [0.75, 1.0, 1.25, 1.5];

function SoundEffectScreen() {
	const toast = useToast();
	const poolRef = useRef<Record<string, SoundEffect>>({});
	const burstTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
	const [loadedCount, setLoadedCount] = useState(0);
	const [rate, setRate] = useState(1.0);
	const [volume, setVolume] = useState(0.95);
	const [stats, setStats] = useState<
		Record<string, { taps: number; lastStreamId: number; lastTriggerMs: number }>
	>({});

	const { player: bgmPlayer, status: bgmStatus } = useAudioPlayer(DEMO_TRACKS[0].source, {
		loop: true,
		volume: 0.45,
		progressIntervalMs: 250,
	});

	useEffect(() => {
		let cancelled = false;

		(async () => {
			for (const item of DEMO_SFX_ITEMS) {
				try {
					const sfx = await createSoundEffect(item.source, {
						maxStreams: 6,
						volume: 0.95,
					});
					if (cancelled) {
						await sfx.unload();
						return;
					}
					poolRef.current[item.id] = sfx;
					setLoadedCount(prev => prev + 1);
				} catch (err) {
					if (!cancelled) {
						toast.text(
							`预加载 ${item.label} 失败：${err instanceof Error ? err.message : String(err)}`,
						);
					}
				}
			}
		})();

		return () => {
			cancelled = true;
			for (const timer of burstTimersRef.current) {
				clearTimeout(timer);
			}
			burstTimersRef.current = [];
			const map = poolRef.current;
			poolRef.current = {};
			for (const sfx of Object.values(map)) {
				sfx.unload().catch(() => {});
			}
		};
	}, [toast]);

	const triggerSfx = useCallback(
		(id: string, overrideRate?: number) => {
			const sfx = poolRef.current[id];
			if (!sfx) {
				toast.text('音效仍在预加载中');
				return;
			}
			const perf = (globalThis as { performance?: { now: () => number } }).performance;
			const t0 = perf ? perf.now() : Date.now();
			const streamId = sfx.play({ volume, rate: overrideRate ?? rate });
			const t1 = perf ? perf.now() : Date.now();
			const elapsed = Math.max(0, t1 - t0);

			setStats(prev => {
				const cur = prev[id] ?? { taps: 0, lastStreamId: 0, lastTriggerMs: 0 };
				return {
					...prev,
					[id]: {
						taps: cur.taps + 1,
						lastStreamId: streamId,
						lastTriggerMs: elapsed,
					},
				};
			});
		},
		[rate, toast, volume],
	);

	const runPolyphonyBurst = useCallback(() => {
		const rates = [0.85, 0.98, 1.12, 1.25, 1.4];
		rates.forEach((r, index) => {
			const timer = setTimeout(() => {
				triggerSfx('bell', r);
			}, index * 110);
			burstTimersRef.current.push(timer);
		});
	}, [triggerSfx]);

	const stopAllSfx = useCallback(() => {
		for (const sfx of Object.values(poolRef.current)) {
			sfx.stop();
		}
		toast.text('已停止全部短音效发声流');
	}, [toast]);

	const allReady = loadedCount === DEMO_SFX_ITEMS.length;

	return (
		<DemoScreen
			title="低延迟短音效池"
			subtitle="同步触发、多音叠加（Polyphony）且绝不打断背景音轨"
			eyebrow="SoundEffect"
		>
			<DemoSectionTitle
				title="预加载音效垫"
				meta={`${loadedCount}/${DEMO_SFX_ITEMS.length} 就绪`}
			/>
			<View style={styles.padGrid}>
				{DEMO_SFX_ITEMS.map(item => {
					const stat = stats[item.id];
					return (
						<Pressable
							key={item.id}
							disabled={!allReady}
							onPress={() => triggerSfx(item.id)}
							style={({ pressed }) => [
								styles.pad,
								pressed && styles.padPressed,
								!allReady && styles.padDisabled,
							]}
						>
							<View style={[styles.dot, { backgroundColor: item.accent }]} />
							<Text style={styles.padTitle}>{item.label}</Text>
							<Text style={styles.padSub}>{item.subtitle}</Text>
							<Text style={styles.padTelemetry}>
								{stat
									? `触发 ${stat.taps} 次 · #${stat.lastStreamId} · ${stat.lastTriggerMs.toFixed(2)}ms`
									: '点击同步发声'}
							</Text>
						</Pressable>
					);
				})}
			</View>

			<DemoSectionTitle title="多音叠加与音高控制" />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipRow}>
					<Text style={styles.label}>触发倍速：</Text>
					{SFX_RATES.map(r => {
						const active = Math.abs(rate - r) < 0.01;
						return (
							<Pressable
								key={r}
								onPress={() => setRate(r)}
								style={[styles.chip, active && styles.chipActive]}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{r}x
								</Text>
							</Pressable>
						);
					})}
				</View>
				<View style={styles.chipRow}>
					<Text style={styles.label}>音效音量：</Text>
					{[0.4, 0.7, 0.95].map(v => {
						const active = Math.abs(volume - v) < 0.05;
						return (
							<Pressable
								key={v}
								onPress={() => setVolume(v)}
								style={[styles.chip, active && styles.chipActive]}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{Math.round(v * 100)}%
								</Text>
							</Pressable>
						);
					})}
				</View>
				<View style={styles.buttonRow}>
					<DemoButton
						title="5 音阶连击叠加"
						variant="primary"
						disabled={!allReady}
						style={styles.flexOne}
						onPress={runPolyphonyBurst}
					/>
					<DemoButton
						title="停止全部音效"
						variant="secondary"
						style={styles.flexOne}
						onPress={stopAllSfx}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="不打断背景音乐对照验证" />
			<DemoPanel style={styles.panel}>
				<Text style={styles.hint}>
					开启下方循环音轨后再频繁敲击上方音效垫，验证 Android SoundPool（SONIFICATION）与 iOS 预加载池均不会抢占焦点或打断音乐。
				</Text>
				<View style={styles.bgmRow}>
					<View style={styles.flexOne}>
						<Text style={styles.bgmTitle}>背景音轨：{DEMO_TRACKS[0].title}</Text>
						<Text style={styles.bgmSub}>
							{bgmStatus.state} · {formatAudioTime(bgmStatus.currentTime)} /{' '}
							{formatAudioTime(bgmStatus.duration)}
						</Text>
					</View>
					<DemoButton
						title={bgmStatus.isPlaying ? '暂停背景音' : '播放背景音'}
						variant={bgmStatus.isPlaying ? 'outline' : 'primary'}
						onPress={() => {
							(bgmStatus.isPlaying ? bgmPlayer.pause() : bgmPlayer.play()).catch(
								err => toast.text(err instanceof Error ? err.message : '背景音操作失败'),
							);
						}}
					/>
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(SoundEffectScreen);

const styles = StyleSheet.create({
	flexOne: { flex: 1, minWidth: 0 },
	padGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
	},
	pad: {
		width: '48.2%',
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 16,
		padding: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 4,
	},
	padPressed: {
		transform: [{ scale: 0.97 }],
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	padDisabled: {
		opacity: 0.5,
	},
	dot: {
		width: 10,
		height: 10,
		borderRadius: 5,
		marginBottom: 4,
	},
	padTitle: {
		fontSize: 15,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	padSub: {
		fontSize: 12,
		color: demoTheme.colors.muted,
	},
	padTelemetry: {
		marginTop: 6,
		fontSize: 11,
		color: demoTheme.colors.subtle,
		fontVariant: ['tabular-nums'],
	},
	panel: { gap: 12 },
	chipRow: {
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 8,
	},
	label: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	chip: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.text,
	},
	chipText: {
		fontSize: 12,
		fontWeight: '600',
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	buttonRow: {
		flexDirection: 'row',
		gap: 8,
	},
	hint: {
		fontSize: 12.5,
		lineHeight: 19,
		color: demoTheme.colors.muted,
	},
	bgmRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	bgmTitle: {
		fontSize: 14,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	bgmSub: {
		marginTop: 2,
		fontSize: 12,
		color: demoTheme.colors.muted,
		fontVariant: ['tabular-nums'],
	},
});
