import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeAudioPlayerStatusEvent = {
	playerId: string;
	state: string;
	isLoaded: boolean;
	isPlaying: boolean;
	isBuffering: boolean;
	isSeeking: boolean;
	currentTime: CodegenTypes.Double;
	duration: CodegenTypes.Double;
	bufferedTime: CodegenTypes.Double;
	volume: CodegenTypes.Double;
	muted: boolean;
	rate: CodegenTypes.Double;
	loop: boolean;
	didJustFinish: boolean;
	errorCode: string;
	errorMessage: string;
};

export type NativeAudioRecorderStatusEvent = {
	recorderId: string;
	state: string;
	isRecording: boolean;
	isPaused: boolean;
	duration: CodegenTypes.Double;
	metering: CodegenTypes.Double;
	peakMetering: CodegenTypes.Double;
	normalizedLevel: CodegenTypes.Double;
	uri: string;
	stopReason: string;
	errorCode: string;
	errorMessage: string;
};

export type NativeAudioInterruptionEvent = {
	type: string;
	shouldResume: boolean;
	reason: string;
};

export type NativeAudioRouteChangeEvent = {
	reason: string;
	type: string;
	name: string;
	isBluetooth: boolean;
	isHeadphones: boolean;
	isEarpiece: boolean;
	isSpeaker: boolean;
};

export type NativeRemoteCommandEvent = {
	playerId: string;
	command: string;
	position: CodegenTypes.Double;
	interval: CodegenTypes.Double;
};

export interface Spec extends TurboModule {
	configureSession(config: CodegenTypes.UnsafeObject): Promise<void>;
	getSessionConfig(): Promise<CodegenTypes.UnsafeObject>;
	getAudioRoute(): Promise<CodegenTypes.UnsafeObject>;
	getRecordingPermissionStatus(): Promise<string>;
	requestRecordingPermission(): Promise<string>;
	clearTempRecordings(): Promise<void>;

	createPlayer(
		playerId: string,
		source: CodegenTypes.UnsafeObject,
		options: CodegenTypes.UnsafeObject,
	): Promise<void>;
	replacePlayerSource(
		playerId: string,
		source: CodegenTypes.UnsafeObject,
		options: CodegenTypes.UnsafeObject,
	): Promise<void>;
	playPlayer(playerId: string): Promise<void>;
	pausePlayer(playerId: string): Promise<void>;
	stopPlayer(playerId: string): Promise<void>;
	seekPlayer(playerId: string, seconds: CodegenTypes.Double): Promise<void>;
	setPlayerVolume(playerId: string, volume: CodegenTypes.Double): Promise<void>;
	setPlayerMuted(playerId: string, muted: boolean): Promise<void>;
	setPlayerRate(
		playerId: string,
		rate: CodegenTypes.Double,
		preservesPitch: boolean,
	): Promise<void>;
	setPlayerLoop(playerId: string, loop: boolean): Promise<void>;
	getPlayerStatus(playerId: string): Promise<CodegenTypes.UnsafeObject>;
	releasePlayer(playerId: string): Promise<void>;

	setNowPlaying(
		playerId: string,
		metadata: CodegenTypes.UnsafeObject,
		options: CodegenTypes.UnsafeObject,
	): Promise<void>;
	clearNowPlaying(playerId: string): Promise<void>;

	loadSoundEffect(
		soundId: string,
		source: CodegenTypes.UnsafeObject,
		options: CodegenTypes.UnsafeObject,
	): Promise<void>;
	playSoundEffect(
		soundId: string,
		volume: CodegenTypes.Double,
		rate: CodegenTypes.Double,
		loop: boolean,
	): CodegenTypes.Double;
	stopSoundEffect(soundId: string, streamId: CodegenTypes.Double): boolean;
	unloadSoundEffect(soundId: string): Promise<void>;

	startRecorder(
		recorderId: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;
	pauseRecorder(recorderId: string): Promise<void>;
	resumeRecorder(recorderId: string): Promise<void>;
	stopRecorder(recorderId: string): Promise<CodegenTypes.UnsafeObject>;
	cancelRecorder(recorderId: string): Promise<void>;
	getRecorderStatus(recorderId: string): Promise<CodegenTypes.UnsafeObject>;
	releaseRecorder(recorderId: string): Promise<void>;

	readonly onPlayerStatus: CodegenTypes.EventEmitter<NativeAudioPlayerStatusEvent>;
	readonly onRecorderStatus: CodegenTypes.EventEmitter<NativeAudioRecorderStatusEvent>;
	readonly onAudioInterruption: CodegenTypes.EventEmitter<NativeAudioInterruptionEvent>;
	readonly onAudioRouteChange: CodegenTypes.EventEmitter<NativeAudioRouteChangeEvent>;
	readonly onRemoteCommand: CodegenTypes.EventEmitter<NativeRemoteCommandEvent>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNAudio');
