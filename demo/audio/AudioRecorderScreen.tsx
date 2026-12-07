import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Audio, {
	type RecordingPermissionStatus,
	RecordingPresets,
	type RecordingResult,
	useAudioPlayer,
	useAudioRecorder,
} from '@sdcx/audio';
import Share from '@sdcx/share';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { formatAudioTime, formatByteSize } from './audioSamples';

const BAR_COUNT = 28;

type PresetId = 'voice' | 'hq' | 'wav';

const PRESET_ITEMS: Array<{
	id: PresetId;
	label: string;
	detail: string;
}> = [
	{ id: 'voice', label: 'M4A 语音', detail: '24kHz · 单声道 · 64kbps' },
	{ id: 'hq', label: 'M4A 高清', detail: '44.1kHz · 双声道 · 128kbps' },
	{ id: 'wav', label: 'WAV PCM', detail: '16kHz · 单声道 · 16-bit' },
];

const MAX_DURATIONS = [
	{ label: '不限', value: 0 },
	{ label: '10s', value: 10 },
	{ label: '30s', value: 30 },
];

function AudioRecorderScreen() {
	const toast = useToast();
	const [permission, setPermission] = useState<RecordingPermissionStatus>('undetermined');
	const [presetId, setPresetId] = useState<PresetId>('voice');
	const [maxDuration, setMaxDuration] = useState(0);
	const [bars, setBars] = useState<number[]>(() => Array(BAR_COUNT).fill(0.06));
	const [clips, setClips] = useState<RecordingResult[]>([]);
	const [activeClipUri, setActiveClipUri] = useState<string | null>(null);
	const [earpiece, setEarpiece] = useState(false);
	const collectedUrisRef = useRef<Set<string>>(new Set());

	const { recorder, status } = useAudioRecorder();
	const { player: clipPlayer, status: clipStatus } = useAudioPlayer(null, {
		progressIntervalMs: 120,
	});

	useEffect(() => {
		Audio.getRecordingPermissionStatus()
			.then(setPermission)
			.catch(() => {});
		Audio.getSessionConfig()
			.then(cfg => setEarpiece(cfg.playThroughEarpiece))
			.catch(() => {});
		return () => {
			Audio.configureSession({ playThroughEarpiece: false }).catch(() => {});
		};
	}, []);

	const recordSavedClip = useCallback(
		(res: RecordingResult, reasonLabel?: string) => {
			if (!res.uri || collectedUrisRef.current.has(res.uri)) {
				return;
			}
			collectedUrisRef.current.add(res.uri);
			setClips(prev => [res, ...prev]);
			const prefix = reasonLabel ? `${reasonLabel}，` : '';
			toast.text(`${prefix}已保存 ${res.format.toUpperCase()}（${formatByteSize(res.fileSize)}）`);
		},
		[toast],
	);

	useEffect(() => {
		if (
			status.state === 'stopped' &&
			status.uri &&
			(status.stopReason === 'maxDuration' || status.stopReason === 'interrupted') &&
			!collectedUrisRef.current.has(status.uri)
		) {
			const label = status.stopReason === 'maxDuration' ? '达到时长上限' : '录音被中断';
			recorder
				.stop()
				.then(res => recordSavedClip(res, label))
				.catch(() => {});
		}
	}, [recordSavedClip, recorder, status.state, status.stopReason, status.uri]);

	useEffect(() => {
		if (status.isRecording) {
			const level = Math.max(0.06, Math.min(1, status.normalizedLevel));
			setBars(prev => [...prev.slice(1), level]);
		} else if (status.state === 'idle') {
			setBars(Array(BAR_COUNT).fill(0.06));
		}
	}, [status.duration, status.isRecording, status.normalizedLevel, status.state]);

	const handleRequestPermission = useCallback(async () => {
		const next = await Audio.requestRecordingPermission();
		setPermission(next);
		toast.text(next === 'granted' ? '已获得麦克风权限' : `权限状态：${next}`);
	}, [toast]);

	const buildOptions = useCallback(() => {
		const base =
			presetId === 'wav'
				? RecordingPresets.LOSSLESS_WAV
				: presetId === 'hq'
					? RecordingPresets.HIGH_QUALITY
					: RecordingPresets.VOICE_MESSAGE;
		return {
			...base,
			meteringIntervalMs: 70,
			maxDuration: maxDuration > 0 ? maxDuration : undefined,
		};
	}, [maxDuration, presetId]);

	const handleStart = useCallback(async () => {
		try {
			let perm = await Audio.getRecordingPermissionStatus();
			if (perm !== 'granted') {
				perm = await Audio.requestRecordingPermission();
				setPermission(perm);
			}
			if (perm !== 'granted') {
				toast.text('未授予麦克风权限，无法录音');
				return;
			}
			if (clipStatus.isPlaying) {
				await clipPlayer.pause();
			}
			setBars(Array(BAR_COUNT).fill(0.06));
			await recorder.start(buildOptions());
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '启动录音失败');
		}
	}, [buildOptions, clipPlayer, clipStatus.isPlaying, recorder, toast]);

	const handleStop = useCallback(async () => {
		try {
			const res = await recorder.stop();
			recordSavedClip(res);
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '停止录音失败');
		}
	}, [recordSavedClip, recorder, toast]);

	const handleCancel = useCallback(async () => {
		try {
			await recorder.cancel();
			toast.text('已取消并删除临时录音');
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '取消失败');
		}
	}, [recorder, toast]);

	const handlePlayClip = useCallback(
		async (clip: RecordingResult) => {
			try {
				if (activeClipUri === clip.uri && clipStatus.isPlaying) {
					await clipPlayer.pause();
					return;
				}
				setActiveClipUri(clip.uri);
				await clipPlayer.replace(clip.uri, { autoPlay: true });
			} catch (err) {
				toast.text(err instanceof Error ? err.message : '回放录音失败');
			}
		},
		[activeClipUri, clipPlayer, clipStatus.isPlaying, toast],
	);

	const handleToggleEarpiece = useCallback(async () => {
		const next = !earpiece;
		try {
			await Audio.configureSession({ playThroughEarpiece: next });
			setEarpiece(next);
			toast.text(next ? '已切换至听筒播放模式' : '已恢复扬声器播放模式');
		} catch (err) {
			toast.text(err instanceof Error ? err.message : '切换听筒失败');
		}
	}, [earpiece, toast]);

	const handleShareClip = useCallback(
		async (clip: RecordingResult) => {
			try {
				await Share.share({
					title: `分享录音 (${clip.format.toUpperCase()})`,
					file: {
						path: clip.uri,
						mimeType: clip.format === 'wav' ? 'audio/wav' : 'audio/mp4',
					},
				});
			} catch (err) {
				toast.text(err instanceof Error ? err.message : '分享失败');
			}
		},
		[toast],
	);

	const isBusy = status.isRecording || status.isPaused;

	return (
		<DemoScreen
			title="语音消息录音与波形"
			subtitle="M4A (AAC) / WAV (16-bit PCM) 与实时 dBFS 电平"
			eyebrow="AudioRecorder"
		>
			<DemoSectionTitle title="权限与编码预设" />
			<DemoPanel style={styles.panel}>
				<View style={styles.rowBetween}>
					<Text style={styles.metaLabel}>麦克风权限：{permission}</Text>
					{permission !== 'granted' ? (
						<Pressable onPress={handleRequestPermission} style={styles.inlineBtn}>
							<Text style={styles.inlineBtnText}>申请权限</Text>
						</Pressable>
					) : (
						<View style={styles.grantedPill}>
							<Text style={styles.grantedText}>已授权</Text>
						</View>
					)}
				</View>

				<View style={styles.presetRow}>
					{PRESET_ITEMS.map(item => {
						const active = presetId === item.id;
						return (
							<Pressable
								key={item.id}
								disabled={isBusy}
								onPress={() => setPresetId(item.id)}
								style={[
									styles.presetCard,
									active && styles.presetCardActive,
									isBusy && styles.disabledOpacity,
								]}
							>
								<Text style={[styles.presetLabel, active && styles.presetLabelActive]}>
									{item.label}
								</Text>
								<Text style={[styles.presetDetail, active && styles.presetDetailActive]}>
									{item.detail}
								</Text>
							</Pressable>
						);
					})}
				</View>

				<View style={styles.rowBetween}>
					<Text style={styles.metaLabel}>最大时长上限</Text>
					<View style={styles.chipRow}>
						{MAX_DURATIONS.map(opt => {
							const active = maxDuration === opt.value;
							return (
								<Pressable
									key={opt.label}
									disabled={isBusy}
									onPress={() => setMaxDuration(opt.value)}
									style={[styles.chip, active && styles.chipActive]}
								>
									<Text style={[styles.chipText, active && styles.chipTextActive]}>
										{opt.label}
									</Text>
								</Pressable>
							);
						})}
					</View>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="实时分贝波形与录制" />
			<DemoPanel style={styles.panel}>
				<View style={styles.rowBetween}>
					<Text style={styles.timerText}>{formatAudioTime(status.duration)}</Text>
					<Text style={styles.dbText}>
						{status.state} · {status.metering.toFixed(1)} dB
					</Text>
				</View>

				<View style={styles.waveformBox}>
					{bars.map((v, i) => (
						<View
							key={i}
							style={[
								styles.waveBar,
								status.isRecording ? styles.waveBarActive : styles.waveBarIdle,
								{ height: Math.max(4, Math.round(v * 56)) },
							]}
						/>
					))}
				</View>

				{status.error ? (
					<Text style={styles.errorText}>
						[{status.error.code}] {status.error.message}
					</Text>
				) : null}

				{!isBusy ? (
					<DemoButton title="开始录音" variant="primary" onPress={handleStart} />
				) : (
					<View style={styles.actionRow}>
						<DemoButton
							title={status.isPaused ? '继续' : '暂停'}
							variant="secondary"
							style={styles.flexOne}
							onPress={() =>
								(status.isPaused ? recorder.resume() : recorder.pause()).catch(
									err => toast.text(err instanceof Error ? err.message : '操作失败'),
								)
							}
						/>
						<DemoButton
							title="完成保存"
							variant="primary"
							style={styles.flexOne}
							onPress={handleStop}
						/>
						<DemoButton
							title="取消"
							variant="outline"
							style={styles.flexOne}
							onPress={handleCancel}
						/>
					</View>
				)}
			</DemoPanel>

			<DemoSectionTitle title="录音回放与听筒切换" />
			<DemoPanel style={styles.panel}>
				<View style={styles.rowBetween}>
					<View style={styles.flexOne}>
						<Text style={styles.metaLabel}>
							当前回放出口：{earpiece ? '听筒（微信语音模式）' : '扬声器'}
						</Text>
					</View>
					<Pressable
						onPress={handleToggleEarpiece}
						style={[styles.chip, earpiece && styles.chipActive]}
					>
						<Text style={[styles.chipText, earpiece && styles.chipTextActive]}>
							{earpiece ? '切回扬声器' : '切换听筒'}
						</Text>
					</Pressable>
				</View>

				{clips.length === 0 ? (
					<Text style={styles.emptyHint}>录制完成后将显示在此处，支持即点即播与系统分享。</Text>
				) : (
					<View style={styles.clipList}>
						{clips.map((clip, idx) => {
							const isCurrent = activeClipUri === clip.uri;
							const playing = isCurrent && clipStatus.isPlaying;
							return (
								<View key={`${clip.uri}-${idx}`} style={styles.clipRow}>
									<View style={styles.flexOne}>
										<Text style={styles.clipTitle}>
											录音 #{clips.length - idx} · {clip.format.toUpperCase()}
										</Text>
										<Text style={styles.clipSub}>
											{formatAudioTime(clip.duration)} · {formatByteSize(clip.fileSize)} ·{' '}
											{clip.sampleRate}Hz · {clip.channels}ch
										</Text>
									</View>
									<Pressable
										onPress={() => handlePlayClip(clip)}
										style={[styles.chip, playing && styles.chipActive]}
									>
										<Text style={[styles.chipText, playing && styles.chipTextActive]}>
											{playing ? '暂停' : '播放'}
										</Text>
									</Pressable>
									<Pressable
										onPress={() => handleShareClip(clip)}
										style={styles.chip}
									>
										<Text style={styles.chipText}>分享</Text>
									</Pressable>
								</View>
							);
						})}
					</View>
				)}
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(AudioRecorderScreen);

const styles = StyleSheet.create({
	flexOne: { flex: 1, minWidth: 0 },
	panel: { gap: 14 },
	rowBetween: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	metaLabel: {
		fontSize: 13.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	inlineBtn: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.text,
	},
	inlineBtnText: {
		fontSize: 12,
		fontWeight: '600',
		color: '#FFFFFF',
	},
	grantedPill: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: '#ECFDF5',
	},
	grantedText: {
		fontSize: 12,
		fontWeight: '600',
		color: '#059669',
	},
	presetRow: {
		flexDirection: 'row',
		gap: 8,
	},
	presetCard: {
		flex: 1,
		padding: 10,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.surfaceMuted,
		gap: 3,
	},
	presetCardActive: {
		backgroundColor: demoTheme.colors.text,
	},
	presetLabel: {
		fontSize: 13,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	presetLabelActive: {
		color: '#FFFFFF',
	},
	presetDetail: {
		fontSize: 10.5,
		color: demoTheme.colors.muted,
	},
	presetDetailActive: {
		color: '#D4D4D8',
	},
	disabledOpacity: {
		opacity: 0.5,
	},
	chipRow: {
		flexDirection: 'row',
		gap: 6,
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
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	timerText: {
		fontSize: 28,
		fontWeight: '700',
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
	dbText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
		fontVariant: ['tabular-nums'],
	},
	waveformBox: {
		height: 68,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.surfaceMuted,
		paddingHorizontal: 10,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	waveBar: {
		width: 4,
		borderRadius: 2,
	},
	waveBarActive: {
		backgroundColor: demoTheme.colors.text,
	},
	waveBarIdle: {
		backgroundColor: '#D4D4D8',
	},
	errorText: {
		fontSize: 12.5,
		color: '#DC2626',
	},
	actionRow: {
		flexDirection: 'row',
		gap: 8,
	},
	emptyHint: {
		fontSize: 12.5,
		color: demoTheme.colors.subtle,
	},
	clipList: {
		gap: 10,
	},
	clipRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingTop: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	clipTitle: {
		fontSize: 13.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	clipSub: {
		marginTop: 2,
		fontSize: 11.5,
		color: demoTheme.colors.muted,
		fontVariant: ['tabular-nums'],
	},
});
