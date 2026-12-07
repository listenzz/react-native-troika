export type AudioErrorCode =
	| 'EINVAL'
	| 'ENOENT'
	| 'EPERMISSION'
	| 'EBUSY'
	| 'ESESSION'
	| 'ENETWORK'
	| 'EDECODER'
	| 'EIO'
	| 'EUNSUPPORTED'
	| 'ECANCELLED'
	| 'EFAILED';

export interface AudioError<C extends AudioErrorCode = AudioErrorCode> extends Error {
	code: C;
}

export interface AudioErrorInfo {
	code: AudioErrorCode;
	message: string;
}

export interface AudioSourceObject {
	uri: string;
	headers?: Record<string, string>;
}

/**
 * 支持 Metro `require('./track.m4a')`、本地文件路径、`file://`、`content://`、`asset://`
 * 以及远程 HTTP(S) / HLS `.m3u8` URL。
 */
export type AudioSource = number | string | AudioSourceObject;

export type AudioFocusPolicy = 'inherit' | 'exclusive' | 'duck' | 'mix';

export type AudioInterruptionMode = 'doNotMix' | 'duckOthers' | 'mixWithOthers';

export interface AudioSessionConfig {
	/** iOS 静音开关开启时是否依然允许播放（默认 true） */
	playsInSilentMode?: boolean;
	/** 与其他 App 音频的共存策略（默认 'doNotMix'） */
	interruptionMode?: AudioInterruptionMode;
	/** 退后台是否保持音频会话活跃（默认 false） */
	staysActiveInBackground?: boolean;
	/** 是否强制听筒播放（微信语音消息场景，无外接耳机/蓝牙时生效，默认 false） */
	playThroughEarpiece?: boolean;
	/** iOS 录音/听筒会话下是否允许蓝牙耳机/音响路由（默认 true） */
	allowsBluetooth?: boolean;
	/** 来电/短暂中断结束后是否自动恢复播放（默认 false） */
	autoResumeAfterInterruption?: boolean;
	/** 完全关闭原生音频会话与焦点管理（与 Agora / WebRTC 等共存时开启，默认 false） */
	disableAudioSessionManagement?: boolean;
}

export interface ResolvedAudioSessionConfig {
	playsInSilentMode: boolean;
	interruptionMode: AudioInterruptionMode;
	staysActiveInBackground: boolean;
	playThroughEarpiece: boolean;
	allowsBluetooth: boolean;
	autoResumeAfterInterruption: boolean;
	disableAudioSessionManagement: boolean;
}

export type AudioRouteType =
	| 'speaker'
	| 'earpiece'
	| 'headphones'
	| 'bluetooth'
	| 'airplay'
	| 'usb'
	| 'unknown';

export interface AudioRouteInfo {
	type: AudioRouteType;
	name: string;
	isBluetooth: boolean;
	isHeadphones: boolean;
	isEarpiece: boolean;
	isSpeaker: boolean;
}

export type AudioRouteChangeReason =
	| 'newDeviceAvailable'
	| 'oldDeviceUnavailable'
	| 'categoryChange'
	| 'override'
	| 'unknown';

export interface AudioRouteChangeEvent {
	reason: AudioRouteChangeReason;
	route: AudioRouteInfo;
}

export type AudioInterruptionType = 'began' | 'ended';

export type AudioInterruptionReason =
	| 'interruption'
	| 'focusLoss'
	| 'focusLossTransient'
	| 'duck'
	| 'focusGain'
	| 'mediaServicesReset'
	| 'unknown';

export interface AudioInterruptionEvent {
	type: AudioInterruptionType;
	shouldResume: boolean;
	reason: AudioInterruptionReason;
}

export type RecordingPermissionStatus = 'granted' | 'denied' | 'undetermined';

export type AudioPlaybackState =
	| 'idle'
	| 'loading'
	| 'ready'
	| 'playing'
	| 'paused'
	| 'ended'
	| 'error';

export interface AudioPlayerOptions {
	loop?: boolean;
	volume?: number;
	muted?: boolean;
	rate?: number;
	preservesPitch?: boolean;
	progressIntervalMs?: number;
	autoPlay?: boolean;
	audioFocusPolicy?: AudioFocusPolicy;
	playInBackground?: boolean;
}

export interface ReplaceAudioSourceOptions {
	autoPlay?: boolean;
	initialPosition?: number;
}

export interface AudioPlayerStatus {
	playerId: string;
	state: AudioPlaybackState;
	isLoaded: boolean;
	isPlaying: boolean;
	isBuffering: boolean;
	isSeeking: boolean;
	currentTime: number;
	duration: number;
	bufferedTime: number;
	volume: number;
	muted: boolean;
	rate: number;
	loop: boolean;
	didJustFinish: boolean;
	error?: AudioErrorInfo;
}

export type RemoteCommandType =
	| 'play'
	| 'pause'
	| 'togglePlayPause'
	| 'stop'
	| 'next'
	| 'previous'
	| 'seek'
	| 'skipForward'
	| 'skipBackward';

export interface RemoteCommandEvent {
	playerId: string;
	command: RemoteCommandType;
	/** 仅当 command === 'seek' 时有效（单位：秒） */
	position?: number;
	/** 仅当 command === 'skipForward' | 'skipBackward' 时有效（单位：秒） */
	interval?: number;
}

export interface NowPlayingMetadata {
	title: string;
	artist?: string;
	album?: string;
	/** 本地文件路径、`file://` 或远程 HTTP(S) 图片 URL */
	artwork?: string;
	/** 可选显式时长（秒），不传时默认同步当前播放器时长 */
	duration?: number;
}

export interface NowPlayingOptions {
	capabilities?: RemoteCommandType[];
	/** 快进/快退步长（秒，默认 15） */
	skipInterval?: number;
	/** 是否由原生自动响应 play/pause/seek/skip 指令（默认 true） */
	autoHandleCommands?: boolean;
	/** Android 专属：通知小图标资源名（可选，默认使用库内置单色图标） */
	androidSmallIcon?: string;
}

export interface AudioPlayer {
	readonly id: string;
	readonly status: AudioPlayerStatus;
	readonly isReleased: boolean;
	replace(source: AudioSource, options?: ReplaceAudioSourceOptions): Promise<void>;
	play(): Promise<void>;
	pause(): Promise<void>;
	stop(): Promise<void>;
	seekTo(seconds: number): Promise<void>;
	setVolume(volume: number): Promise<void>;
	setMuted(muted: boolean): Promise<void>;
	setRate(rate: number, preservesPitch?: boolean): Promise<void>;
	setLoop(loop: boolean): Promise<void>;
	setNowPlaying(metadata: NowPlayingMetadata, options?: NowPlayingOptions): Promise<void>;
	clearNowPlaying(): Promise<void>;
	getStatus(): Promise<AudioPlayerStatus>;
	addListener(listener: (status: AudioPlayerStatus) => void): () => void;
	addRemoteCommandListener(listener: (event: RemoteCommandEvent) => void): () => void;
	release(): Promise<void>;
}

/** 短音效源：仅支持 Metro `require(...)` 或本地路径 / `file://` / `content://` / `asset://` */
export type SoundEffectSource = number | string | { uri: string };

export interface SoundEffectOptions {
	/** 最大同时叠加发声流数量（1–16，默认 4） */
	maxStreams?: number;
	/** 默认播放音量（0–1，默认 1） */
	volume?: number;
}

export interface SoundEffectPlayOptions {
	volume?: number;
	/** 播放倍速/音高倍率（0.5–2.0，默认 1.0） */
	rate?: number;
	loop?: boolean;
}

export interface SoundEffect {
	readonly id: string;
	readonly isUnloaded: boolean;
	/** 同步触发播放，返回 streamId（失败返回 0） */
	play(options?: SoundEffectPlayOptions): number;
	/** 同步停止指定 streamId 或该音效全部发声流 */
	stop(streamId?: number): void;
	unload(): Promise<void>;
}

export type RecordingFormat = 'm4a' | 'wav';

export type AndroidRecordingAudioSource = 'mic' | 'voiceRecognition' | 'default';

export interface RecordingOptions {
	/** 录音编码格式：`'m4a'` (AAC) 或 `'wav'` (16-bit PCM)，默认 `'m4a'` */
	format?: RecordingFormat;
	sampleRate?: number;
	channels?: 1 | 2;
	bitRate?: number;
	outputPath?: string;
	meteringEnabled?: boolean;
	meteringIntervalMs?: number;
	/** 最大录音时长（秒），到达后自动安全停止 */
	maxDuration?: number;
	audioSource?: AndroidRecordingAudioSource;
}

export type AudioRecordingState = 'idle' | 'recording' | 'paused' | 'stopped' | 'error';

export type RecordingStopReason = 'user' | 'maxDuration' | 'interrupted';

export interface AudioRecorderStatus {
	recorderId: string;
	state: AudioRecordingState;
	isRecording: boolean;
	isPaused: boolean;
	duration: number;
	/** 平均声压电平（dBFS，范围 [-160, 0]） */
	metering: number;
	/** 峰值声压电平（dBFS，范围 [-160, 0]） */
	peakMetering: number;
	/** 感知归一化电平（[0, 1]，可直接驱动波形柱高度） */
	normalizedLevel: number;
	uri?: string;
	stopReason?: RecordingStopReason;
	error?: AudioErrorInfo;
}

export interface RecordingResult {
	uri: string;
	duration: number;
	fileSize: number;
	format: RecordingFormat;
	sampleRate: number;
	channels: number;
	stopReason: RecordingStopReason;
}

export interface AudioRecorder {
	readonly id: string;
	readonly status: AudioRecorderStatus;
	readonly isReleased: boolean;
	start(options?: RecordingOptions): Promise<{ uri: string }>;
	pause(): Promise<void>;
	resume(): Promise<void>;
	stop(): Promise<RecordingResult>;
	cancel(): Promise<void>;
	getStatus(): Promise<AudioRecorderStatus>;
	addListener(listener: (status: AudioRecorderStatus) => void): () => void;
	release(): Promise<void>;
}
