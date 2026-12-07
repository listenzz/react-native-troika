import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
	ActivityIndicator,
	type LayoutChangeEvent,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';
import { formatVideoTime } from './videoSamples';

interface VideoControlsOverlayProps {
	title?: string;
	paused: boolean;
	muted: boolean;
	buffering: boolean;
	readyForDisplay: boolean;
	hasError?: boolean;
	duration: number;
	currentTime: number;
	playableDuration: number;
	rate: number;
	fullscreen: boolean;
	topInset?: number;
	bottomInset?: number;
	onTogglePlay: () => void;
	onToggleMute: () => void;
	onToggleFullscreen: () => void;
	onCycleRate: () => void;
	onSeek: (seconds: number, tolerance?: number) => void;
}

export function VideoControlsOverlay({
	title,
	paused,
	muted,
	buffering,
	readyForDisplay,
	hasError = false,
	duration,
	currentTime,
	playableDuration,
	rate,
	fullscreen,
	topInset = 0,
	bottomInset = 0,
	onTogglePlay,
	onToggleMute,
	onToggleFullscreen,
	onCycleRate,
	onSeek,
}: VideoControlsOverlayProps) {
	const [controlsVisible, setControlsVisible] = useState(true);
	const [isScrubbing, setIsScrubbing] = useState(false);
	const [scrubSeconds, setScrubSeconds] = useState(0);
	const [skipFeedback, setSkipFeedback] = useState<string | null>(null);

	const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const lastScrubSeekRef = useRef(0);

	const hudOpacity = useSharedValue(1);
	const posterOpacity = useSharedValue(readyForDisplay || hasError ? 0 : 1);
	const trackWidth = useSharedValue(1);
	const scrubRatio = useSharedValue(0);
	const scrubbingSV = useSharedValue(0);
	const surfaceWidth = useSharedValue(1);

	const effectiveTime = isScrubbing ? scrubSeconds : currentTime;
	const safeDuration = duration > 0 ? duration : 0;
	const progressRatio = safeDuration > 0 ? Math.max(0, Math.min(1, effectiveTime / safeDuration)) : 0;
	const bufferedRatio =
		safeDuration > 0 ? Math.max(progressRatio, Math.min(1, playableDuration / safeDuration)) : 0;

	const clearHideTimer = useCallback(() => {
		if (hideTimerRef.current) {
			clearTimeout(hideTimerRef.current);
			hideTimerRef.current = null;
		}
	}, []);

	const scheduleAutoHide = useCallback(() => {
		clearHideTimer();
		if (paused || isScrubbing) {
			return;
		}
		hideTimerRef.current = setTimeout(() => {
			setControlsVisible(false);
		}, 3200);
	}, [clearHideTimer, isScrubbing, paused]);

	useEffect(() => {
		hudOpacity.value = withTiming(controlsVisible ? 1 : 0, { duration: 180 });
	}, [controlsVisible, hudOpacity]);

	useEffect(() => {
		posterOpacity.value = withTiming(readyForDisplay || hasError ? 0 : 1, { duration: 220 });
	}, [hasError, posterOpacity, readyForDisplay]);

	useEffect(() => {
		if (paused) {
			clearHideTimer();
			setControlsVisible(true);
		} else if (controlsVisible) {
			scheduleAutoHide();
		}
		return clearHideTimer;
	}, [clearHideTimer, controlsVisible, paused, scheduleAutoHide]);

	useEffect(() => {
		return () => {
			if (feedbackTimerRef.current) {
				clearTimeout(feedbackTimerRef.current);
			}
		};
	}, []);

	const showSkipBadge = useCallback((label: string) => {
		setSkipFeedback(label);
		if (feedbackTimerRef.current) {
			clearTimeout(feedbackTimerRef.current);
		}
		feedbackTimerRef.current = setTimeout(() => {
			setSkipFeedback(null);
		}, 650);
	}, []);

	const handleToggleHud = useCallback(() => {
		setControlsVisible(prev => {
			const next = !prev;
			if (next) {
				scheduleAutoHide();
			} else {
				clearHideTimer();
			}
			return next;
		});
	}, [clearHideTimer, scheduleAutoHide]);

	const handleDoubleTapAt = useCallback(
		(x: number, width: number) => {
			if (safeDuration <= 0) {
				onTogglePlay();
				return;
			}
			const ratio = width > 0 ? x / width : 0.5;
			if (ratio < 0.35) {
				const target = Math.max(0, currentTime - 5);
				onSeek(target, 0);
				showSkipBadge('-5s');
			} else if (ratio > 0.65) {
				const target = Math.min(safeDuration, currentTime + 5);
				onSeek(target, 0);
				showSkipBadge('+5s');
			} else {
				onTogglePlay();
			}
		},
		[currentTime, onSeek, onTogglePlay, safeDuration, showSkipBadge],
	);

	const handleScrubStart = useCallback(
		(ratio: number) => {
			clearHideTimer();
			setControlsVisible(true);
			setIsScrubbing(true);
			setScrubSeconds(ratio * safeDuration);
		},
		[clearHideTimer, safeDuration],
	);

	const handleScrubUpdate = useCallback(
		(ratio: number) => {
			const target = ratio * safeDuration;
			setScrubSeconds(target);
			const now = Date.now();
			if (now - lastScrubSeekRef.current >= 90 && safeDuration > 0) {
				lastScrubSeekRef.current = now;
				onSeek(target, 0.25);
			}
		},
		[onSeek, safeDuration],
	);

	const handleScrubEnd = useCallback(
		(ratio: number) => {
			const target = ratio * safeDuration;
			setScrubSeconds(target);
			setIsScrubbing(false);
			if (safeDuration > 0) {
				onSeek(target, 0);
			}
			scheduleAutoHide();
		},
		[onSeek, safeDuration, scheduleAutoHide],
	);

	const doubleTapGesture = Gesture.Tap()
		.numberOfTaps(2)
		.maxDuration(260)
		.onEnd(event => {
			runOnJS(handleDoubleTapAt)(event.x, surfaceWidth.value);
		});

	const singleTapGesture = Gesture.Tap()
		.numberOfTaps(1)
		.onEnd(() => {
			runOnJS(handleToggleHud)();
		});

	const surfaceTapGesture = Gesture.Exclusive(doubleTapGesture, singleTapGesture);

	const scrubberPan = Gesture.Pan()
		.hitSlop({ top: 14, bottom: 14, left: 8, right: 8 })
		.onBegin(event => {
			const ratio = Math.max(0, Math.min(1, event.x / Math.max(1, trackWidth.value)));
			scrubbingSV.value = 1;
			scrubRatio.value = ratio;
			runOnJS(handleScrubStart)(ratio);
		})
		.onUpdate(event => {
			const ratio = Math.max(0, Math.min(1, event.x / Math.max(1, trackWidth.value)));
			scrubRatio.value = ratio;
			runOnJS(handleScrubUpdate)(ratio);
		})
		.onFinalize(event => {
			const ratio = Math.max(0, Math.min(1, event.x / Math.max(1, trackWidth.value)));
			scrubbingSV.value = 0;
			scrubRatio.value = ratio;
			runOnJS(handleScrubEnd)(ratio);
		});

	const hudAnimatedStyle = useAnimatedStyle(() => ({
		opacity: hudOpacity.value,
	}));

	const posterAnimatedStyle = useAnimatedStyle(() => ({
		opacity: posterOpacity.value,
	}));

	const thumbAnimatedStyle = useAnimatedStyle(() => {
		const ratio = scrubbingSV.value > 0.5 ? scrubRatio.value : progressRatio;
		const x = ratio * trackWidth.value;
		const scale = withTiming(scrubbingSV.value > 0.5 ? 1.35 : 1, { duration: 110 });
		return {
			transform: [{ translateX: x - 7 }, { scale }],
		};
	}, [progressRatio]);

	const fillAnimatedStyle = useAnimatedStyle(() => {
		const ratio = scrubbingSV.value > 0.5 ? scrubRatio.value : progressRatio;
		return {
			width: ratio * trackWidth.value,
		};
	}, [progressRatio]);

	const handleSurfaceLayout = useCallback(
		(event: LayoutChangeEvent) => {
			surfaceWidth.value = Math.max(1, event.nativeEvent.layout.width);
		},
		[surfaceWidth],
	);

	const handleTrackLayout = useCallback(
		(event: LayoutChangeEvent) => {
			trackWidth.value = Math.max(1, event.nativeEvent.layout.width);
		},
		[trackWidth],
	);

	return (
		<View style={styles.root} pointerEvents="box-none" onLayout={handleSurfaceLayout}>
			{/* Smooth cover veil that fades out automatically on native onReadyForDisplay */}
			<Animated.View style={[styles.posterVeil, posterAnimatedStyle]} pointerEvents="none">
				<ActivityIndicator size="small" color="#FFFFFF" />
				<Text style={styles.posterText}>正在解码首帧…</Text>
			</Animated.View>

			{/* Gesture surface for tap-to-toggle & double-tap ±5s */}
			<GestureDetector gesture={surfaceTapGesture}>
				<View style={StyleSheet.absoluteFill} />
			</GestureDetector>

			{buffering && readyForDisplay ? (
				<View style={styles.centerBadge} pointerEvents="none">
					<ActivityIndicator size="small" color="#FFFFFF" />
				</View>
			) : null}

			{skipFeedback ? (
				<View style={styles.skipBadge} pointerEvents="none">
					<Text style={styles.skipBadgeText}>{skipFeedback}</Text>
				</View>
			) : null}

			{/* Auto-hiding HUD */}
			<Animated.View
				style={[styles.hudLayer, hudAnimatedStyle]}
				pointerEvents={controlsVisible ? 'box-none' : 'none'}
			>
				{/* Top bar */}
				<View style={[styles.topBar, { paddingTop: 10 + topInset }]}>
					<Text style={styles.titleText} numberOfLines={1}>
						{title ?? ''}
					</Text>
					<View style={styles.topRightActions}>
						<Pressable
							style={({ pressed }) => [styles.hudChip, pressed && styles.pressed]}
							onPress={() => {
								onCycleRate();
								scheduleAutoHide();
							}}
						>
							<Text style={styles.hudChipText}>{rate}x</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
							onPress={() => {
								onToggleMute();
								scheduleAutoHide();
							}}
							hitSlop={8}
						>
							<VolumeIcon muted={muted} />
						</Pressable>
					</View>
				</View>

				{/* Center play/pause */}
				<View style={styles.centerRow} pointerEvents="box-none">
					<Pressable
						style={({ pressed }) => [styles.centerPlayBtn, pressed && styles.pressed]}
						onPress={() => {
							onTogglePlay();
							scheduleAutoHide();
						}}
					>
						<PlayPauseIcon paused={paused} size={26} />
					</Pressable>
				</View>

				{/* Bottom scrubber & fullscreen */}
				<View style={[styles.bottomBar, { paddingBottom: 10 + bottomInset }]}>
					<Text style={styles.timeText}>{formatVideoTime(effectiveTime)}</Text>

					<GestureDetector gesture={scrubberPan}>
						<View style={styles.scrubberHitArea} onLayout={handleTrackLayout}>
							<View style={styles.scrubberTrack}>
								<View
									style={[
										styles.scrubberBuffered,
										{ width: `${Math.round(bufferedRatio * 1000) / 10}%` },
									]}
								/>
								<Animated.View style={[styles.scrubberFill, fillAnimatedStyle]} />
							</View>
							<Animated.View style={[styles.scrubberThumb, thumbAnimatedStyle]} />
						</View>
					</GestureDetector>

					<Text style={styles.timeText}>{formatVideoTime(safeDuration)}</Text>

					<Pressable
						style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
						onPress={() => {
							onToggleFullscreen();
							scheduleAutoHide();
						}}
						hitSlop={8}
					>
						<FullscreenIcon fullscreen={fullscreen} />
					</Pressable>
				</View>
			</Animated.View>
		</View>
	);
}

function PlayPauseIcon({ paused, size = 22 }: { paused: boolean; size?: number }) {
	return (
		<Svg width={size} height={size} viewBox="0 0 24 24">
			{paused ? (
				<Polygon points="7,4.5 19.5,12 7,19.5" fill="#FFFFFF" />
			) : (
				<>
					<Rect x="6" y="4.5" width="4.2" height="15" rx="1.4" fill="#FFFFFF" />
					<Rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" fill="#FFFFFF" />
				</>
			)}
		</Svg>
	);
}

function VolumeIcon({ muted }: { muted: boolean }) {
	return (
		<Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
			<Path
				d="M11 5L6 9H3v6h3l5 4V5z"
				stroke="#FFFFFF"
				strokeWidth={1.9}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
			{muted ? (
				<>
					<Path d="M16 9l5 6" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" />
					<Path d="M21 9l-5 6" stroke="#FFFFFF" strokeWidth={1.9} strokeLinecap="round" />
				</>
			) : (
				<Path
					d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.8a9 9 0 0 1 0 12.4"
					stroke="#FFFFFF"
					strokeWidth={1.9}
					strokeLinecap="round"
				/>
			)}
		</Svg>
	);
}

function FullscreenIcon({ fullscreen }: { fullscreen: boolean }) {
	return (
		<Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
			{fullscreen ? (
				<>
					<Path
						d="M9 4v4a1 1 0 0 1-1 1H4M15 4v4a1 1 0 0 0 1 1h4M9 20v-4a1 1 0 0 0-1-1H4M15 20v-4a1 1 0 0 1 1-1h4"
						stroke="#FFFFFF"
						strokeWidth={1.9}
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</>
			) : (
				<Path
					d="M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4"
					stroke="#FFFFFF"
					strokeWidth={1.9}
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			)}
		</Svg>
	);
}

const styles = StyleSheet.create({
	root: {
		...StyleSheet.absoluteFill,
	},
	posterVeil: {
		...StyleSheet.absoluteFill,
		backgroundColor: '#0F1117',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
	},
	posterText: {
		color: 'rgba(255,255,255,0.72)',
		fontSize: 12,
		fontWeight: '500',
	},
	centerBadge: {
		position: 'absolute',
		alignSelf: 'center',
		top: '50%',
		marginTop: -20,
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: 'rgba(0,0,0,0.52)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	skipBadge: {
		position: 'absolute',
		alignSelf: 'center',
		top: '50%',
		marginTop: -18,
		paddingHorizontal: 14,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: 'rgba(0,0,0,0.68)',
	},
	skipBadgeText: {
		color: '#FFFFFF',
		fontSize: 14,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	hudLayer: {
		...StyleSheet.absoluteFill,
		justifyContent: 'space-between',
	},
	topBar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingBottom: 10,
		backgroundColor: 'rgba(0,0,0,0.34)',
		gap: 10,
	},
	titleText: {
		flex: 1,
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	topRightActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	hudChip: {
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: 999,
		backgroundColor: 'rgba(255,255,255,0.2)',
	},
	hudChipText: {
		color: '#FFFFFF',
		fontSize: 11.5,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	centerRow: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	centerPlayBtn: {
		width: 54,
		height: 54,
		borderRadius: 27,
		backgroundColor: 'rgba(0,0,0,0.52)',
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.22)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	bottomBar: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 12,
		paddingTop: 10,
		backgroundColor: 'rgba(0,0,0,0.42)',
		gap: 8,
	},
	timeText: {
		color: 'rgba(255,255,255,0.92)',
		fontSize: 11.5,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
		minWidth: 38,
		textAlign: 'center',
	},
	scrubberHitArea: {
		flex: 1,
		height: 28,
		justifyContent: 'center',
	},
	scrubberTrack: {
		height: 3.5,
		borderRadius: 2,
		backgroundColor: 'rgba(255,255,255,0.28)',
		overflow: 'hidden',
	},
	scrubberBuffered: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		backgroundColor: 'rgba(255,255,255,0.45)',
	},
	scrubberFill: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		backgroundColor: '#FFFFFF',
	},
	scrubberThumb: {
		position: 'absolute',
		left: 0,
		width: 14,
		height: 14,
		borderRadius: 7,
		backgroundColor: '#FFFFFF',
		shadowColor: '#000000',
		shadowOpacity: 0.35,
		shadowRadius: 3,
		shadowOffset: { width: 0, height: 1 },
	},
	iconBtn: {
		width: 30,
		height: 30,
		borderRadius: 15,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: 'rgba(255,255,255,0.12)',
	},
	pressed: {
		opacity: 0.65,
	},
});
