import React, { useCallback, useRef, useState } from 'react';
import {
	BackHandler,
	Platform,
	Pressable,
	ScrollView,
	StatusBar,
	StyleSheet,
	Text,
	View,
	useWindowDimensions,
} from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
	Video,
	type VideoErrorEvent,
	type VideoLoadEvent,
	type VideoMixWithOthers,
	type VideoProgressEvent,
	type VideoRef,
	type VideoResizeMode,
	type VideoSurfaceType,
} from '@sdcx/video';
import { DemoPanel, DemoPill, DemoTopBar, demoTheme } from '../components/DemoKit';
import { VideoControlsOverlay } from './VideoControlsOverlay';
import { VIDEO_SAMPLES, type VideoSampleId, formatVideoTime } from './videoSamples';

export interface VideoPlayerScreenProps {
	initialSampleId?: VideoSampleId;
}

const RATES = [0.5, 1, 1.5, 2] as const;
const RESIZE_MODES: Array<VideoResizeMode> = ['contain', 'cover', 'stretch'];
const AUDIO_POLICIES: Array<{ value: VideoMixWithOthers; label: string }> = [
	{ value: 'exclusive', label: '默认独占' },
	{ value: 'mix', label: '允许混音' },
	{ value: 'duck', label: '压低背景音' },
];
const SAMPLE_IDS: Array<VideoSampleId> = ['localMp4', 'localMov', 'remoteMp4', 'remoteHls'];

function VideoPlayerScreen({ initialSampleId = 'localMp4' }: VideoPlayerScreenProps) {
	const insets = useSafeAreaInsets();
	const { width, height } = useWindowDimensions();
	const videoRef = useRef<VideoRef>(null);

	const [sampleId, setSampleId] = useState<VideoSampleId>(initialSampleId);
	const [paused, setPaused] = useState(false);
	const [muted, setMuted] = useState(false);
	const [repeat, setRepeat] = useState(true);
	const [rateIndex, setRateIndex] = useState(1);
	const [resizeMode, setResizeMode] = useState<VideoResizeMode>('contain');
	const [surfaceType, setSurfaceType] = useState<VideoSurfaceType>('texture');
	const [mixWithOthers, setMixWithOthers] = useState<VideoMixWithOthers>('exclusive');
	const [fullscreen, setFullscreen] = useState(false);

	// Telemetry state
	const [duration, setDuration] = useState(0);
	const [currentTime, setCurrentTime] = useState(0);
	const [playableDuration, setPlayableDuration] = useState(0);
	const [naturalSize, setNaturalSize] = useState('—');
	const [orientation, setOrientation] = useState('—');
	const [readyForDisplay, setReadyForDisplay] = useState(false);
	const [buffering, setBuffering] = useState(false);
	const [isPlaying, setIsPlaying] = useState(false);
	const [endCount, setEndCount] = useState(0);
	const [errorText, setErrorText] = useState<string | null>(null);

	const sample = VIDEO_SAMPLES[sampleId];
	const rate = RATES[rateIndex];

	React.useEffect(() => {
		if (!fullscreen) {
			return;
		}
		const sub = BackHandler.addEventListener('hardwareBackPress', () => {
			setFullscreen(false);
			return true;
		});
		return () => sub.remove();
	}, [fullscreen]);

	const resetTelemetryForNewSource = useCallback(() => {
		setDuration(0);
		setCurrentTime(0);
		setPlayableDuration(0);
		setNaturalSize('—');
		setOrientation('—');
		setReadyForDisplay(false);
		setBuffering(false);
		setEndCount(0);
		setErrorText(null);
	}, []);

	const handleSelectSample = useCallback(
		(nextId: VideoSampleId) => {
			if (nextId === sampleId) {
				return;
			}
			resetTelemetryForNewSource();
			setSampleId(nextId);
			setPaused(false);
		},
		[resetTelemetryForNewSource, sampleId],
	);

	const handleLoad = useCallback((event: VideoLoadEvent) => {
		setDuration(event.duration);
		setCurrentTime(event.currentTime);
		setNaturalSize(
			event.naturalWidth > 0 ? `${event.naturalWidth}×${event.naturalHeight}` : '未知',
		);
		setOrientation(event.orientation);
		setErrorText(null);
	}, []);

	const handleProgress = useCallback((event: VideoProgressEvent) => {
		setCurrentTime(event.currentTime);
		setPlayableDuration(event.playableDuration);
		if (event.seekableDuration > 0) {
			setDuration(prev => (prev > 0 ? prev : event.seekableDuration));
		}
	}, []);

	const handleError = useCallback((event: VideoErrorEvent) => {
		setErrorText(`[${event.code}] ${event.message}`);
	}, []);

	const handleSeek = useCallback((seconds: number, tolerance = 0) => {
		videoRef.current?.seek(seconds, tolerance);
	}, []);

	const handleCycleRate = useCallback(() => {
		setRateIndex(prev => (prev + 1) % RATES.length);
	}, []);

	const inlineStageHeight = Math.round(((width - 32) * 9) / 16);

	return (
		<GestureHandlerRootView style={[styles.screen, fullscreen && styles.screenFullscreen]}>
			<StatusBar barStyle={fullscreen ? 'light-content' : 'dark-content'} />

			{!fullscreen ? (
				<View style={{ paddingTop: insets.top }}>
					<DemoTopBar
						title="Video 播放器"
						subtitle="AVPlayer / Media3 + Reanimated 控制条"
						right={<DemoPill label={sample.badge} color={sample.accent} />}
					/>
				</View>
			) : null}

			{/* Single mounted <Video /> instance — expands seamlessly into fullscreen without reloading */}
			<View
				style={
					fullscreen
						? [styles.fullscreenStage, { width, height }]
						: [styles.inlineStageWrap]
				}
			>
				<View
					style={
						fullscreen
							? styles.fullscreenVideoBox
							: [styles.inlineVideoBox, { height: inlineStageHeight }]
					}
				>
					<Video
						ref={videoRef}
						style={StyleSheet.absoluteFill}
						source={sample.source}
						paused={paused}
						muted={muted}
						rate={rate}
						repeat={repeat}
						resizeMode={resizeMode}
						surfaceType={surfaceType}
						mixWithOthers={mixWithOthers}
						progressUpdateInterval={120}
						onLoadStart={resetTelemetryForNewSource}
						onLoad={handleLoad}
						onReadyForDisplay={() => setReadyForDisplay(true)}
						onProgress={handleProgress}
						onBuffer={({ isBuffering }) => setBuffering(isBuffering)}
						onPlaybackStateChange={({ isPlaying: playing }) => setIsPlaying(playing)}
						onEnd={() => {
							setEndCount(prev => prev + 1);
							if (!repeat) {
								setPaused(true);
							}
						}}
						onError={handleError}
					/>
					<VideoControlsOverlay
						title={sample.title}
						paused={paused}
						muted={muted}
						buffering={buffering}
						readyForDisplay={readyForDisplay}
						hasError={Boolean(errorText)}
						duration={duration}
						currentTime={currentTime}
						playableDuration={playableDuration}
						rate={rate}
						fullscreen={fullscreen}
						topInset={fullscreen ? insets.top : 0}
						bottomInset={fullscreen ? insets.bottom : 0}
						onTogglePlay={() => setPaused(prev => !prev)}
						onToggleMute={() => setMuted(prev => !prev)}
						onToggleFullscreen={() => setFullscreen(prev => !prev)}
						onCycleRate={handleCycleRate}
						onSeek={handleSeek}
					/>
				</View>
			</View>

			{!fullscreen ? (
				<ScrollView
					style={styles.scroll}
					contentContainerStyle={[
						styles.scrollContent,
						{ paddingBottom: insets.bottom + 28 },
					]}
					showsVerticalScrollIndicator={false}
				>
					{errorText ? (
						<View style={styles.errorBanner}>
							<Text style={styles.errorBannerText}>{errorText}</Text>
						</View>
					) : null}

					{/* Source switcher */}
					<DemoPanel>
						<Text style={styles.panelTitle}>切换片源</Text>
						<View style={styles.chipRow}>
							{SAMPLE_IDS.map(id => {
								const item = VIDEO_SAMPLES[id];
								const active = id === sampleId;
								return (
									<Pressable
										key={id}
										style={[styles.chip, active && styles.chipActive]}
										onPress={() => handleSelectSample(id)}
									>
										<Text style={[styles.chipText, active && styles.chipTextActive]}>
											{item.badge} · {id === 'localMp4'
												? '本地 MP4'
												: id === 'localMov'
												? '竖版 MOV'
												: id === 'remoteMp4'
												? '在线 MP4'
												: '在线 HLS'}
										</Text>
									</Pressable>
								);
							})}
						</View>
						<Text style={styles.helperCopy}>{sample.subtitle}</Text>
					</DemoPanel>

					{/* Playback & display controls */}
					<DemoPanel>
						<Text style={styles.panelTitle}>缩放、倍速与循环</Text>
						<View style={styles.controlBlock}>
							<Text style={styles.controlLabel}>resizeMode</Text>
							<View style={styles.chipRow}>
								{RESIZE_MODES.map(mode => (
									<Pressable
										key={mode}
										style={[styles.chip, resizeMode === mode && styles.chipActive]}
										onPress={() => setResizeMode(mode)}
									>
										<Text
											style={[
												styles.chipText,
												resizeMode === mode && styles.chipTextActive,
											]}
										>
											{mode}
										</Text>
									</Pressable>
								))}
							</View>
						</View>

						<View style={styles.controlBlock}>
							<Text style={styles.controlLabel}>播放策略</Text>
							<View style={styles.chipRow}>
								<Pressable
									style={[styles.chip, repeat && styles.chipActive]}
									onPress={() => setRepeat(prev => !prev)}
								>
									<Text style={[styles.chipText, repeat && styles.chipTextActive]}>
										{repeat ? '循环：开' : '循环：关'}
									</Text>
								</Pressable>
								<Pressable
									style={[styles.chip, muted && styles.chipActive]}
									onPress={() => setMuted(prev => !prev)}
								>
									<Text style={[styles.chipText, muted && styles.chipTextActive]}>
										{muted ? '静音（不抢焦点）' : '有声播放'}
									</Text>
								</Pressable>
								<Pressable
									style={styles.chip}
									onPress={() => videoRef.current?.seek(0, 0)}
								>
									<Text style={styles.chipText}>回到 00:00</Text>
								</Pressable>
							</View>
						</View>

						<View style={styles.controlBlock}>
							<Text style={styles.controlLabel}>背景音频共存（mixWithOthers）</Text>
							<View style={styles.chipRow}>
								{AUDIO_POLICIES.map(item => (
									<Pressable
										key={item.value}
										style={[
											styles.chip,
											mixWithOthers === item.value && styles.chipActive,
										]}
										onPress={() => setMixWithOthers(item.value)}
									>
										<Text
											style={[
												styles.chipText,
												mixWithOthers === item.value && styles.chipTextActive,
											]}
										>
											{item.label}
										</Text>
									</Pressable>
								))}
							</View>
						</View>

						{Platform.OS === 'android' ? (
							<View style={styles.controlBlock}>
								<Text style={styles.controlLabel}>Android 渲染载体（surfaceType）</Text>
								<View style={styles.chipRow}>
									{(['texture', 'surface'] as const).map(st => (
										<Pressable
											key={st}
											style={[
												styles.chip,
												surfaceType === st && styles.chipActive,
											]}
											onPress={() => setSurfaceType(st)}
										>
											<Text
												style={[
													styles.chipText,
													surfaceType === st && styles.chipTextActive,
												]}
											>
												{st === 'texture' ? 'TextureView（默认）' : 'SurfaceView'}
											</Text>
										</Pressable>
									))}
								</View>
							</View>
						) : null}
					</DemoPanel>

					{/* Live native telemetry */}
					<DemoPanel>
						<Text style={styles.panelTitle}>实时原生事件遥测</Text>
						<View style={styles.metricsGrid}>
							<MetricCell label="进度" value={`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`} />
							<MetricCell label="已缓冲" value={formatVideoTime(playableDuration)} />
							<MetricCell label="画面尺寸" value={naturalSize} />
							<MetricCell label="方向" value={orientation} />
							<MetricCell label="首帧上屏" value={readyForDisplay ? '已渲染' : '等待中'} />
							<MetricCell label="播放态" value={buffering ? '缓冲中' : isPlaying ? '播放中' : '已暂停'} />
							<MetricCell label="片尾/循环次数" value={String(endCount)} />
							<MetricCell label="倍速" value={`${rate}x`} />
						</View>
					</DemoPanel>
				</ScrollView>
			) : null}
		</GestureHandlerRootView>
	);
}

function MetricCell({ label, value }: { label: string; value: string }) {
	return (
		<View style={styles.metricCell}>
			<Text style={styles.metricLabel}>{label}</Text>
			<Text style={styles.metricValue} numberOfLines={1}>
				{value}
			</Text>
		</View>
	);
}

export default withNavigationItem({})(VideoPlayerScreen);

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	screenFullscreen: {
		backgroundColor: '#000000',
	},
	inlineStageWrap: {
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 6,
	},
	inlineVideoBox: {
		width: '100%',
		borderRadius: 16,
		overflow: 'hidden',
		backgroundColor: '#0F1117',
	},
	fullscreenStage: {
		backgroundColor: '#000000',
	},
	fullscreenVideoBox: {
		flex: 1,
		backgroundColor: '#000000',
	},
	scroll: {
		flex: 1,
	},
	scrollContent: {
		paddingHorizontal: 16,
		paddingTop: 10,
	},
	errorBanner: {
		backgroundColor: '#FEF2F2',
		borderWidth: 1,
		borderColor: '#FECACA',
		borderRadius: 12,
		padding: 12,
		marginBottom: 12,
	},
	errorBannerText: {
		color: '#B91C1C',
		fontSize: 12.5,
		fontWeight: '500',
	},
	panelTitle: {
		color: demoTheme.colors.text,
		fontSize: 14.5,
		fontWeight: '700',
		marginBottom: 10,
	},
	helperCopy: {
		color: demoTheme.colors.muted,
		fontSize: 12.5,
		lineHeight: 18,
		marginTop: 8,
	},
	controlBlock: {
		marginBottom: 12,
	},
	controlLabel: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		fontWeight: '600',
		marginBottom: 6,
	},
	chipRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		paddingHorizontal: 11,
		paddingVertical: 6.5,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.text,
	},
	chipText: {
		color: demoTheme.colors.text,
		fontSize: 12.5,
		fontWeight: '600',
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	metricsGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	metricCell: {
		width: '48%',
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderRadius: 10,
		paddingHorizontal: 10,
		paddingVertical: 8,
	},
	metricLabel: {
		color: demoTheme.colors.muted,
		fontSize: 11,
		fontWeight: '500',
	},
	metricValue: {
		color: demoTheme.colors.text,
		fontSize: 13.5,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
		marginTop: 2,
	},
});
