import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
} from 'react-native-reanimated';
import { withNavigationItem } from 'hybrid-navigation';
import Audio, { type RemoteCommandEvent, useAudioPlayer } from '@sdcx/audio';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { DEMO_TRACKS, formatAudioTime } from './audioSamples';

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const VOLUMES = [
	{ label: '30%', value: 0.3 },
	{ label: '60%', value: 0.6 },
	{ label: '100%', value: 1 },
];

function AudioPlayerScreen() {
	const toast = useToast();
	const [trackIndex, setTrackIndex] = useState(0);
	const [preservesPitch, setPreservesPitch] = useState(true);
	const [nowPlayingEnabled, setNowPlayingEnabled] = useState(false);
	const [remoteLogs, setRemoteLogs] = useState<string[]>([]);
	const [isScrubbing, setIsScrubbing] = useState(false);
	const [scrubPreviewSec, setScrubPreviewSec] = useState(0);

	const trackIndexRef = useRef(trackIndex);
	trackIndexRef.current = trackIndex;

	const currentTrack = DEMO_TRACKS[trackIndex];

	const { player, status } = useAudioPlayer(DEMO_TRACKS[0].source, {
		loop: false,
		progressIntervalMs: 120,
		playInBackground: true,
	});

	const barWidth = useSharedValue(1);
	const scrubFraction = useSharedValue(0);
	const scrubbingSV = useSharedValue(false);
	const durationSV = useSharedValue(0);

	useEffect(() => {
		durationSV.value = status.duration;
		if (!scrubbingSV.value) {
			const frac = status.duration > 0 ? Math.min(1, status.currentTime / status.duration) : 0;
			scrubFraction.value = frac;
		}
	}, [durationSV, scrubFraction, scrubbingSV, status.currentTime, status.duration]);

	const syncNowPlayingMetadata = useCallback(
		async (idx: number) => {
			const track = DEMO_TRACKS[idx];
			await player.setNowPlaying(
				{
					title: track.title,
					artist: track.artist,
					album: track.album,
				},
				{
					capabilities: [
						'play',
						'pause',
						'togglePlayPause',
						'next',
						'previous',
						'seek',
						'skipForward',
						'skipBackward',
					],
					skipInterval: 5,
					autoHandleCommands: true,
				},
			);
		},
		[player],
	);

	const selectTrack = useCallback(
		async (nextIdx: number, autoPlay: boolean) => {
			const wrapped = (nextIdx + DEMO_TRACKS.length) % DEMO_TRACKS.length;
			setTrackIndex(wrapped);
			try {
				await player.replace(DEMO_TRACKS[wrapped].source, { autoPlay });
				if (nowPlayingEnabled) {
					await syncNowPlayingMetadata(wrapped);
				}
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				toast.text(`切换音轨失败：${msg}`);
			}
		},
		[nowPlayingEnabled, player, syncNowPlayingMetadata, toast],
	);

	useEffect(() => {
		const unsub = player.addRemoteCommandListener((event: RemoteCommandEvent) => {
			const detail =
				event.command === 'seek'
					? `seek -> ${formatAudioTime(event.position ?? 0)}`
					: event.interval
						? `${event.command} (${event.interval}s)`
						: event.command;
			const ts = new Date().toLocaleTimeString();
			setRemoteLogs(prev => [`[${ts}] ${detail}`, ...prev].slice(0, 8));

			if (event.command === 'next') {
				selectTrack(trackIndexRef.current + 1, true).catch(() => {});
			} else if (event.command === 'previous') {
				selectTrack(trackIndexRef.current - 1, true).catch(() => {});
			}
		});
		return () => {
			unsub();
		};
	}, [player, selectTrack]);

	useEffect(() => {
		return () => {
			Audio.configureSession({ staysActiveInBackground: false }).catch(() => {});
		};
	}, []);

	const handleTogglePlay = useCallback(async () => {
		try {
			if (status.isPlaying) {
				await player.pause();
			} else {
				await player.play();
			}
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '播放控制失败');
		}
	}, [player, status.isPlaying, toast]);

	const handleToggleNowPlaying = useCallback(async () => {
		try {
			if (nowPlayingEnabled) {
				await player.clearNowPlaying();
				setNowPlayingEnabled(false);
				toast.text('已关闭锁屏播控');
			} else {
				await Audio.configureSession({ staysActiveInBackground: true });
				await syncNowPlayingMetadata(trackIndex);
				setNowPlayingEnabled(true);
				toast.text('已开启锁屏 / 控制中心播控');
			}
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '设置锁屏播控失败');
		}
	}, [nowPlayingEnabled, player, syncNowPlayingMetadata, toast, trackIndex]);

	const commitSeek = useCallback(
		(targetSec: number) => {
			setIsScrubbing(false);
			player.seekTo(targetSec).catch(() => {});
		},
		[player],
	);

	const beginScrub = useCallback((sec: number) => {
		setIsScrubbing(true);
		setScrubPreviewSec(sec);
	}, []);

	const updateScrub = useCallback((sec: number) => {
		setScrubPreviewSec(sec);
	}, []);

	const panGesture = useMemo(
		() =>
			Gesture.Pan()
				.minDistance(0)
				.onBegin(e => {
					const width = Math.max(1, barWidth.value);
					const frac = Math.max(0, Math.min(1, e.x / width));
					scrubbingSV.value = true;
					scrubFraction.value = frac;
					runOnJS(beginScrub)(frac * durationSV.value);
				})
				.onUpdate(e => {
					const width = Math.max(1, barWidth.value);
					const frac = Math.max(0, Math.min(1, e.x / width));
					scrubFraction.value = frac;
					runOnJS(updateScrub)(frac * durationSV.value);
				})
				.onFinalize(() => {
					const targetSec = scrubFraction.value * durationSV.value;
					scrubbingSV.value = false;
					runOnJS(commitSeek)(targetSec);
				}),
		[barWidth, beginScrub, commitSeek, durationSV, scrubFraction, scrubbingSV, updateScrub],
	);

	const fillAnimatedStyle = useAnimatedStyle(() => ({
		width: `${scrubFraction.value * 100}%`,
	}));

	const bufferedFraction =
		status.duration > 0 ? Math.min(1, Math.max(0, status.bufferedTime / status.duration)) : 0;
	const displayedTime = isScrubbing ? scrubPreviewSec : status.currentTime;

	return (
		<GestureHandlerRootView style={styles.flexOne}>
			<DemoScreen
				title="音轨播放器与锁屏播控"
				subtitle="AVPlayer / MediaPlayer 热切换、倍速保调与 Now Playing"
				eyebrow="AudioPlayer"
			>
			<DemoSectionTitle title="切换音轨（replace 热切）" />
			<View style={styles.trackList}>
				{DEMO_TRACKS.map((track, idx) => {
					const selected = idx === trackIndex;
					return (
						<Pressable
							key={track.id}
							onPress={() => selectTrack(idx, true)}
							style={[styles.trackCard, selected && styles.trackCardSelected]}
						>
							<View style={styles.trackHeader}>
								<Text style={[styles.trackTitle, selected && styles.trackTitleSelected]}>
									{track.title}
								</Text>
								<View style={[styles.badge, selected && styles.badgeSelected]}>
									<Text style={[styles.badgeText, selected && styles.badgeTextSelected]}>
										{track.badge}
									</Text>
								</View>
							</View>
							<Text style={styles.trackDesc}>{track.description}</Text>
						</Pressable>
					);
				})}
			</View>

			<DemoSectionTitle title="当前播放控制" />
			<DemoPanel style={styles.playerPanel}>
				<View style={styles.nowMetaRow}>
					<View style={styles.flexOne}>
						<Text style={styles.nowTitle}>{currentTrack.title}</Text>
						<Text style={styles.nowSub}>
							状态：{status.state}
							{status.isBuffering ? ' · 缓冲中' : ''}
							{status.isSeeking ? ' · 跳转中' : ''}
						</Text>
					</View>
					<Text style={styles.timeReadout}>
						{formatAudioTime(displayedTime)} / {formatAudioTime(status.duration)}
					</Text>
				</View>

				<GestureDetector gesture={panGesture}>
					<View
						style={styles.progressTouchArea}
						onLayout={e => {
							barWidth.value = Math.max(1, e.nativeEvent.layout.width);
						}}
					>
						<View style={styles.progressTrack}>
							<View
								style={[
									styles.progressBuffered,
									{ width: `${bufferedFraction * 100}%` },
								]}
							/>
							<Animated.View style={[styles.progressFill, fillAnimatedStyle]} />
						</View>
					</View>
				</GestureDetector>

				{status.error ? (
					<Text style={styles.errorText}>
						[{status.error.code}] {status.error.message}
					</Text>
				) : null}

				<View style={styles.transportRow}>
					<DemoButton
						title="-3s"
						variant="secondary"
						style={styles.compactBtn}
						onPress={() => {
							player.seekTo(Math.max(0, status.currentTime - 3)).catch(() => {});
						}}
					/>
					<DemoButton
						title={status.isPlaying ? '暂停' : '播放'}
						variant="primary"
						style={styles.primaryBtn}
						onPress={handleTogglePlay}
					/>
					<DemoButton
						title="停止"
						variant="secondary"
						style={styles.compactBtn}
						onPress={() => {
							player.stop().catch(() => {});
						}}
					/>
					<DemoButton
						title="+3s"
						variant="secondary"
						style={styles.compactBtn}
						onPress={() => {
							player.seekTo(status.currentTime + 3).catch(() => {});
						}}
					/>
				</View>

				<View style={styles.chipSection}>
					<Text style={styles.chipLabel}>倍速（{status.rate.toFixed(2)}x）</Text>
					<View style={styles.chipRow}>
						{RATES.map(r => {
							const active = Math.abs(status.rate - r) < 0.01;
							return (
								<Pressable
									key={r}
									onPress={() => {
										player.setRate(r, preservesPitch).catch(() => {});
									}}
									style={[styles.chip, active && styles.chipActive]}
								>
									<Text style={[styles.chipText, active && styles.chipTextActive]}>
										{r}x
									</Text>
								</Pressable>
							);
						})}
					</View>
				</View>

				<View style={styles.chipSection}>
					<Text style={styles.chipLabel}>音量与开关</Text>
					<View style={styles.chipRow}>
						{VOLUMES.map(v => {
							const active = !status.muted && Math.abs(status.volume - v.value) < 0.05;
							return (
								<Pressable
									key={v.label}
									onPress={() => {
										(async () => {
											if (status.muted) {
												await player.setMuted(false);
											}
											await player.setVolume(v.value);
										})().catch(() => {});
									}}
									style={[styles.chip, active && styles.chipActive]}
								>
									<Text style={[styles.chipText, active && styles.chipTextActive]}>
										{v.label}
									</Text>
								</Pressable>
							);
						})}
						<Pressable
							onPress={() => {
								player.setMuted(!status.muted).catch(() => {});
							}}
							style={[styles.chip, status.muted && styles.chipActive]}
						>
							<Text style={[styles.chipText, status.muted && styles.chipTextActive]}>
								{status.muted ? '已静音' : '静音'}
							</Text>
						</Pressable>
						<Pressable
							onPress={() => {
								player.setLoop(!status.loop).catch(() => {});
							}}
							style={[styles.chip, status.loop && styles.chipActive]}
						>
							<Text style={[styles.chipText, status.loop && styles.chipTextActive]}>
								{status.loop ? '循环开' : '单次'}
							</Text>
						</Pressable>
						<Pressable
							onPress={() => {
								const next = !preservesPitch;
								setPreservesPitch(next);
								player.setRate(status.rate, next).catch(() => {});
							}}
							style={[styles.chip, preservesPitch && styles.chipActive]}
						>
							<Text style={[styles.chipText, preservesPitch && styles.chipTextActive]}>
								{preservesPitch ? '保调' : '变调'}
							</Text>
						</Pressable>
					</View>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="锁屏 / 控制中心播控（Now Playing）" />
			<DemoPanel style={styles.npPanel}>
				<Text style={styles.npHint}>
					开启后将在系统控制中心 / 锁屏展示标题、进度与上下曲按钮，切到后台也可通过系统播控切歌。
				</Text>
				<DemoButton
					title={nowPlayingEnabled ? '关闭锁屏播控' : '开启锁屏播控'}
					variant={nowPlayingEnabled ? 'outline' : 'primary'}
					onPress={handleToggleNowPlaying}
				/>
				{remoteLogs.length > 0 ? (
					<View style={styles.logBox}>
						{remoteLogs.map((line, i) => (
							<Text key={`${line}-${i}`} style={styles.logLine}>
								{line}
							</Text>
						))}
					</View>
				) : (
					<Text style={styles.emptyLog}>暂无远程指令事件</Text>
				)}
			</DemoPanel>
		</DemoScreen>
		</GestureHandlerRootView>
	);
}

export default withNavigationItem({})(AudioPlayerScreen);

const styles = StyleSheet.create({
	flexOne: { flex: 1, minWidth: 0 },
	trackList: { gap: 10 },
	trackCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 14,
		padding: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
	},
	trackCardSelected: {
		borderColor: demoTheme.colors.text,
		borderWidth: 1.5,
	},
	trackHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	trackTitle: {
		fontSize: 15,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	trackTitleSelected: {
		fontWeight: '700',
	},
	trackDesc: {
		marginTop: 4,
		fontSize: 12.5,
		lineHeight: 18,
		color: demoTheme.colors.muted,
	},
	badge: {
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	badgeSelected: {
		backgroundColor: demoTheme.colors.text,
	},
	badgeText: {
		fontSize: 11,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	badgeTextSelected: {
		color: '#FFFFFF',
	},
	playerPanel: { gap: 14 },
	nowMetaRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: 12,
	},
	nowTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	nowSub: {
		marginTop: 3,
		fontSize: 12.5,
		color: demoTheme.colors.muted,
	},
	timeReadout: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	progressTouchArea: {
		paddingVertical: 12,
		justifyContent: 'center',
	},
	progressTrack: {
		height: 6,
		borderRadius: 3,
		backgroundColor: demoTheme.colors.surfaceMuted,
		overflow: 'hidden',
	},
	progressBuffered: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		backgroundColor: '#D4D4D8',
	},
	progressFill: {
		height: '100%',
		borderRadius: 3,
		backgroundColor: demoTheme.colors.text,
	},
	errorText: {
		fontSize: 12.5,
		color: '#DC2626',
	},
	transportRow: {
		flexDirection: 'row',
		gap: 8,
	},
	compactBtn: {
		flex: 0.8,
	},
	primaryBtn: {
		flex: 1.4,
	},
	chipSection: { gap: 8 },
	chipLabel: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	chipRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		paddingHorizontal: 11,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.text,
	},
	chipText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	npPanel: { gap: 12 },
	npHint: {
		fontSize: 13,
		lineHeight: 19,
		color: demoTheme.colors.muted,
	},
	logBox: {
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderRadius: 10,
		padding: 10,
		gap: 4,
	},
	logLine: {
		fontSize: 12,
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	emptyLog: {
		fontSize: 12,
		color: demoTheme.colors.subtle,
	},
});
