import { Image, type EventSubscription } from 'react-native';
import NativeAudio, {
	type NativeAudioInterruptionEvent,
	type NativeAudioPlayerStatusEvent,
	type NativeAudioRecorderStatusEvent,
	type NativeAudioRouteChangeEvent,
	type NativeRemoteCommandEvent,
} from './NativeAudio';
import type {
	AndroidRecordingAudioSource,
	AudioError,
	AudioErrorCode,
	AudioErrorInfo,
	AudioFocusPolicy,
	AudioInterruptionEvent,
	AudioInterruptionMode,
	AudioInterruptionReason,
	AudioInterruptionType,
	AudioPlaybackState,
	AudioPlayer,
	AudioPlayerOptions,
	AudioPlayerStatus,
	AudioRecorder,
	AudioRecorderStatus,
	AudioRecordingState,
	AudioRouteChangeEvent,
	AudioRouteChangeReason,
	AudioRouteInfo,
	AudioRouteType,
	AudioSessionConfig,
	AudioSource,
	NowPlayingMetadata,
	NowPlayingOptions,
	RecordingFormat,
	RecordingOptions,
	RecordingPermissionStatus,
	RecordingResult,
	RecordingStopReason,
	RemoteCommandEvent,
	RemoteCommandType,
	ReplaceAudioSourceOptions,
	ResolvedAudioSessionConfig,
	SoundEffect,
	SoundEffectOptions,
	SoundEffectPlayOptions,
	SoundEffectSource,
} from './types';

interface ResolvedAudioSource {
	uri: string;
	headers?: Record<string, string>;
	isBundledAsset: boolean;
}

export interface ManagedAudioHandle<T> {
	readonly handle: T;
	mount(): void;
	unmount(): void;
}

export const RecordingPresets: {
	readonly VOICE_MESSAGE: Required<
		Pick<RecordingOptions, 'format' | 'sampleRate' | 'channels' | 'bitRate' | 'meteringEnabled'>
	>;
	readonly HIGH_QUALITY: Required<
		Pick<RecordingOptions, 'format' | 'sampleRate' | 'channels' | 'bitRate' | 'meteringEnabled'>
	>;
	readonly LOSSLESS_WAV: Required<
		Pick<RecordingOptions, 'format' | 'sampleRate' | 'channels' | 'meteringEnabled'>
	>;
} = {
	VOICE_MESSAGE: {
		format: 'm4a',
		sampleRate: 24000,
		channels: 1,
		bitRate: 64000,
		meteringEnabled: true,
	},
	HIGH_QUALITY: {
		format: 'm4a',
		sampleRate: 44100,
		channels: 2,
		bitRate: 128000,
		meteringEnabled: true,
	},
	LOSSLESS_WAV: {
		format: 'wav',
		sampleRate: 16000,
		channels: 1,
		meteringEnabled: true,
	},
};

const VALID_ERROR_CODES = new Set<AudioErrorCode>([
	'EINVAL',
	'ENOENT',
	'EPERMISSION',
	'EBUSY',
	'ESESSION',
	'ENETWORK',
	'EDECODER',
	'EIO',
	'EUNSUPPORTED',
	'ECANCELLED',
	'EFAILED',
]);

const VALID_INTERRUPTION_MODES = new Set<AudioInterruptionMode>([
	'doNotMix',
	'duckOthers',
	'mixWithOthers',
]);

const VALID_FOCUS_POLICIES = new Set<AudioFocusPolicy>(['inherit', 'exclusive', 'duck', 'mix']);

const VALID_REMOTE_COMMANDS = new Set<RemoteCommandType>([
	'play',
	'pause',
	'togglePlayPause',
	'stop',
	'next',
	'previous',
	'seek',
	'skipForward',
	'skipBackward',
]);

const VALID_RECORDING_SOURCES = new Set<AndroidRecordingAudioSource>([
	'mic',
	'voiceRecognition',
	'default',
]);

const URI_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const DEFAULT_NOW_PLAYING_CAPABILITIES: RemoteCommandType[] = [
	'play',
	'pause',
	'togglePlayPause',
	'seek',
];

let idSequence = 0;

function nextId(prefix: string): string {
	idSequence += 1;
	return `sdcx-${prefix}-${idSequence}`;
}

function clamp(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(min, Math.min(max, value));
}

function createAudioError<C extends AudioErrorCode>(code: C, message: string): AudioError<C> {
	const error = new Error(message) as AudioError<C>;
	error.name = 'AudioError';
	error.code = code;
	return error;
}

function normalizeErrorCode(raw: unknown): AudioErrorCode {
	if (typeof raw === 'string' && VALID_ERROR_CODES.has(raw as AudioErrorCode)) {
		return raw as AudioErrorCode;
	}
	return 'EFAILED';
}

function normalizeErrorInfo(code: unknown, message: unknown): AudioErrorInfo | undefined {
	if (typeof code !== 'string' || code.length === 0) {
		return undefined;
	}
	return {
		code: normalizeErrorCode(code),
		message: typeof message === 'string' && message.length > 0 ? message : 'Audio error',
	};
}

function normalizePlaybackState(raw: unknown): AudioPlaybackState {
	switch (raw) {
		case 'idle':
		case 'loading':
		case 'ready':
		case 'playing':
		case 'paused':
		case 'ended':
		case 'error':
			return raw;
		default:
			return 'idle';
	}
}

function normalizeRecordingState(raw: unknown): AudioRecordingState {
	switch (raw) {
		case 'idle':
		case 'recording':
		case 'paused':
		case 'stopped':
		case 'error':
			return raw;
		default:
			return 'idle';
	}
}

function normalizeStopReason(raw: unknown): RecordingStopReason | undefined {
	if (raw === 'user' || raw === 'maxDuration' || raw === 'interrupted') {
		return raw;
	}
	return undefined;
}

function normalizeRouteType(raw: unknown): AudioRouteType {
	switch (raw) {
		case 'speaker':
		case 'earpiece':
		case 'headphones':
		case 'bluetooth':
		case 'airplay':
		case 'usb':
			return raw;
		default:
			return 'unknown';
	}
}

function normalizeRouteChangeReason(raw: unknown): AudioRouteChangeReason {
	switch (raw) {
		case 'newDeviceAvailable':
		case 'oldDeviceUnavailable':
		case 'categoryChange':
		case 'override':
			return raw;
		default:
			return 'unknown';
	}
}

function normalizeInterruptionType(raw: unknown): AudioInterruptionType {
	return raw === 'ended' ? 'ended' : 'began';
}

function normalizeInterruptionReason(raw: unknown): AudioInterruptionReason {
	switch (raw) {
		case 'interruption':
		case 'focusLoss':
		case 'focusLossTransient':
		case 'duck':
		case 'focusGain':
		case 'mediaServicesReset':
			return raw;
		default:
			return 'unknown';
	}
}

function normalizeRemoteCommand(raw: unknown): RemoteCommandType | null {
	if (typeof raw === 'string' && VALID_REMOTE_COMMANDS.has(raw as RemoteCommandType)) {
		return raw as RemoteCommandType;
	}
	return null;
}

function normalizePermissionStatus(raw: unknown): RecordingPermissionStatus {
	if (raw === 'granted' || raw === 'denied') {
		return raw;
	}
	return 'undetermined';
}

function resolveAudioSource(source?: AudioSource | null): ResolvedAudioSource | null {
	if (source == null) {
		return null;
	}
	if (typeof source === 'number') {
		const resolved = Image.resolveAssetSource(source);
		const uri = resolved?.uri?.trim();
		if (!uri) {
			return null;
		}
		return {
			uri,
			isBundledAsset: true,
		};
	}
	if (typeof source === 'string') {
		const uri = source.trim();
		return uri ? { uri, isBundledAsset: false } : null;
	}
	if (typeof source !== 'object') {
		return null;
	}
	const uri = typeof source.uri === 'string' ? source.uri.trim() : '';
	if (!uri) {
		return null;
	}
	let headers: Record<string, string> | undefined;
	if (source.headers) {
		const normalized: Record<string, string> = {};
		for (const [key, val] of Object.entries(source.headers)) {
			if (key.length > 0 && val != null) {
				normalized[key] = String(val);
			}
		}
		if (Object.keys(normalized).length > 0) {
			headers = normalized;
		}
	}
	return {
		uri,
		headers,
		isBundledAsset: false,
	};
}

function serializeSource(resolved: ResolvedAudioSource | null): Record<string, unknown> {
	if (!resolved) {
		return {};
	}
	const result: Record<string, unknown> = {
		uri: resolved.uri,
		isBundledAsset: resolved.isBundledAsset,
	};
	if (resolved.headers) {
		result.headers = resolved.headers;
	}
	return result;
}

function validateOutputPath(rawPath: string): string {
	const trimmed = rawPath.trim();
	if (!trimmed) {
		throw createAudioError('EINVAL', 'Recording outputPath must be a non-empty path');
	}
	const match = URI_SCHEME_PATTERN.exec(trimmed);
	if (match) {
		const scheme = match[1].toLowerCase();
		if (scheme !== 'file') {
			throw createAudioError(
				'EINVAL',
				`Recording outputPath does not support URI scheme "${scheme}:". Pass a local file path or file:// URI`,
			);
		}
	}
	return trimmed;
}

function normalizePlayerStatus(
	playerId: string,
	raw: Record<string, unknown> | NativeAudioPlayerStatusEvent,
): AudioPlayerStatus {
	const rec = raw as Record<string, unknown>;
	const error = normalizeErrorInfo(rec.errorCode, rec.errorMessage);
	const status: AudioPlayerStatus = {
		playerId: typeof rec.playerId === 'string' && rec.playerId ? rec.playerId : playerId,
		state: normalizePlaybackState(rec.state),
		isLoaded: Boolean(rec.isLoaded),
		isPlaying: Boolean(rec.isPlaying),
		isBuffering: Boolean(rec.isBuffering),
		isSeeking: Boolean(rec.isSeeking),
		currentTime: Number(rec.currentTime ?? 0),
		duration: Number(rec.duration ?? 0),
		bufferedTime: Number(rec.bufferedTime ?? 0),
		volume: Number(rec.volume ?? 1),
		muted: Boolean(rec.muted),
		rate: Number(rec.rate ?? 1),
		loop: Boolean(rec.loop),
		didJustFinish: Boolean(rec.didJustFinish),
	};
	if (error) {
		status.error = error;
	}
	return status;
}

function normalizeRecorderStatus(
	recorderId: string,
	raw: Record<string, unknown> | NativeAudioRecorderStatusEvent,
): AudioRecorderStatus {
	const rec = raw as Record<string, unknown>;
	const error = normalizeErrorInfo(rec.errorCode, rec.errorMessage);
	const stopReason = normalizeStopReason(rec.stopReason);
	const uri = typeof rec.uri === 'string' && rec.uri.length > 0 ? rec.uri : undefined;
	const status: AudioRecorderStatus = {
		recorderId:
			typeof rec.recorderId === 'string' && rec.recorderId ? rec.recorderId : recorderId,
		state: normalizeRecordingState(rec.state),
		isRecording: Boolean(rec.isRecording),
		isPaused: Boolean(rec.isPaused),
		duration: Number(rec.duration ?? 0),
		metering: Number(rec.metering ?? -160),
		peakMetering: Number(rec.peakMetering ?? -160),
		normalizedLevel: clamp(Number(rec.normalizedLevel ?? 0), 0, 1, 0),
	};
	if (uri) {
		status.uri = uri;
	}
	if (stopReason) {
		status.stopReason = stopReason;
	}
	if (error) {
		status.error = error;
	}
	return status;
}

function normalizeRouteInfo(raw: Record<string, unknown>): AudioRouteInfo {
	const type = normalizeRouteType(raw.type);
	return {
		type,
		name: typeof raw.name === 'string' ? raw.name : '',
		isBluetooth: Boolean(raw.isBluetooth),
		isHeadphones: Boolean(raw.isHeadphones),
		isEarpiece: Boolean(raw.isEarpiece),
		isSpeaker: Boolean(raw.isSpeaker),
	};
}

function normalizeSessionConfigResponse(raw: Record<string, unknown>): ResolvedAudioSessionConfig {
	const interruptionMode =
		raw.interruptionMode === 'duckOthers' || raw.interruptionMode === 'mixWithOthers'
			? raw.interruptionMode
			: 'doNotMix';
	return {
		playsInSilentMode: raw.playsInSilentMode !== false,
		interruptionMode,
		staysActiveInBackground: Boolean(raw.staysActiveInBackground),
		playThroughEarpiece: Boolean(raw.playThroughEarpiece),
		allowsBluetooth: raw.allowsBluetooth !== false,
		autoResumeAfterInterruption: Boolean(raw.autoResumeAfterInterruption),
		disableAudioSessionManagement: Boolean(raw.disableAudioSessionManagement),
	};
}

// ============================================================================
// Centralized Native Event Dispatchers (lazy subscribe / auto-unsubscribe)
// ============================================================================

const playerStatusHandlers = new Map<string, (status: AudioPlayerStatus) => void>();
let playerStatusSub: EventSubscription | null = null;

function registerPlayerStatusHandler(
	playerId: string,
	handler: (status: AudioPlayerStatus) => void,
): void {
	playerStatusHandlers.set(playerId, handler);
	if (playerStatusSub == null) {
		playerStatusSub = NativeAudio.onPlayerStatus((event: NativeAudioPlayerStatusEvent) => {
			const target = playerStatusHandlers.get(event.playerId);
			if (target) {
				target(normalizePlayerStatus(event.playerId, event));
			}
		});
	}
}

function unregisterPlayerStatusHandler(playerId: string): void {
	playerStatusHandlers.delete(playerId);
	if (playerStatusHandlers.size === 0 && playerStatusSub != null) {
		playerStatusSub.remove();
		playerStatusSub = null;
	}
}

const recorderStatusHandlers = new Map<string, (status: AudioRecorderStatus) => void>();
let recorderStatusSub: EventSubscription | null = null;

function registerRecorderStatusHandler(
	recorderId: string,
	handler: (status: AudioRecorderStatus) => void,
): void {
	recorderStatusHandlers.set(recorderId, handler);
	if (recorderStatusSub == null) {
		recorderStatusSub = NativeAudio.onRecorderStatus((event: NativeAudioRecorderStatusEvent) => {
			const target = recorderStatusHandlers.get(event.recorderId);
			if (target) {
				target(normalizeRecorderStatus(event.recorderId, event));
			}
		});
	}
}

function unregisterRecorderStatusHandler(recorderId: string): void {
	recorderStatusHandlers.delete(recorderId);
	if (recorderStatusHandlers.size === 0 && recorderStatusSub != null) {
		recorderStatusSub.remove();
		recorderStatusSub = null;
	}
}

const interruptionListeners = new Set<(event: AudioInterruptionEvent) => void>();
let interruptionSub: EventSubscription | null = null;

function ensureInterruptionSub(): void {
	if (interruptionSub != null) {
		return;
	}
	interruptionSub = NativeAudio.onAudioInterruption((raw: NativeAudioInterruptionEvent) => {
		const event: AudioInterruptionEvent = {
			type: normalizeInterruptionType(raw.type),
			shouldResume: Boolean(raw.shouldResume),
			reason: normalizeInterruptionReason(raw.reason),
		};
		for (const listener of Array.from(interruptionListeners)) {
			listener(event);
		}
	});
}

function releaseInterruptionSubIfIdle(): void {
	if (interruptionListeners.size === 0 && interruptionSub != null) {
		interruptionSub.remove();
		interruptionSub = null;
	}
}

const routeChangeListeners = new Set<(event: AudioRouteChangeEvent) => void>();
let routeChangeSub: EventSubscription | null = null;

function ensureRouteChangeSub(): void {
	if (routeChangeSub != null) {
		return;
	}
	routeChangeSub = NativeAudio.onAudioRouteChange((raw: NativeAudioRouteChangeEvent) => {
		const event: AudioRouteChangeEvent = {
			reason: normalizeRouteChangeReason(raw.reason),
			route: normalizeRouteInfo(raw as unknown as Record<string, unknown>),
		};
		for (const listener of Array.from(routeChangeListeners)) {
			listener(event);
		}
	});
}

function releaseRouteChangeSubIfIdle(): void {
	if (routeChangeListeners.size === 0 && routeChangeSub != null) {
		routeChangeSub.remove();
		routeChangeSub = null;
	}
}

const globalRemoteCommandListeners = new Set<(event: RemoteCommandEvent) => void>();
const playerRemoteCommandListeners = new Map<string, Set<(event: RemoteCommandEvent) => void>>();
let remoteCommandSub: EventSubscription | null = null;

function ensureRemoteCommandSub(): void {
	if (remoteCommandSub != null) {
		return;
	}
	remoteCommandSub = NativeAudio.onRemoteCommand((raw: NativeRemoteCommandEvent) => {
		const command = normalizeRemoteCommand(raw.command);
		if (!command) {
			return;
		}
		const event: RemoteCommandEvent = {
			playerId: raw.playerId,
			command,
		};
		if (command === 'seek' && Number.isFinite(raw.position) && raw.position >= 0) {
			event.position = raw.position;
		}
		if (
			(command === 'skipForward' || command === 'skipBackward') &&
			Number.isFinite(raw.interval) &&
			raw.interval > 0
		) {
			event.interval = raw.interval;
		}
		for (const listener of Array.from(globalRemoteCommandListeners)) {
			listener(event);
		}
		const scoped = playerRemoteCommandListeners.get(raw.playerId);
		if (scoped) {
			for (const listener of Array.from(scoped)) {
				listener(event);
			}
		}
	});
}

function releaseRemoteCommandSubIfIdle(): void {
	if (
		globalRemoteCommandListeners.size === 0 &&
		playerRemoteCommandListeners.size === 0 &&
		remoteCommandSub != null
	) {
		remoteCommandSub.remove();
		remoteCommandSub = null;
	}
}

// ============================================================================
// Public Error Helpers
// ============================================================================

export function isAudioError(error: unknown): error is AudioError;
export function isAudioError<C extends AudioErrorCode>(
	error: unknown,
	code: C,
): error is AudioError<C>;
export function isAudioError(error: unknown, code?: AudioErrorCode): error is AudioError {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const errCode = (error as { code?: unknown }).code;
	if (typeof errCode !== 'string' || !VALID_ERROR_CODES.has(errCode as AudioErrorCode)) {
		return false;
	}
	return code === undefined ? true : errCode === code;
}

// ============================================================================
// AudioPlayer
// ============================================================================

function buildPlayerOptionsPayload(options?: AudioPlayerOptions): Record<string, unknown> {
	const focusPolicy =
		options?.audioFocusPolicy && VALID_FOCUS_POLICIES.has(options.audioFocusPolicy)
			? options.audioFocusPolicy
			: 'inherit';
	return {
		loop: Boolean(options?.loop),
		volume: clamp(options?.volume ?? 1, 0, 1, 1),
		muted: Boolean(options?.muted),
		rate: clamp(options?.rate ?? 1, 0.25, 4, 1),
		preservesPitch: options?.preservesPitch !== false,
		progressIntervalMs: clamp(options?.progressIntervalMs ?? 250, 50, 60000, 250),
		autoPlay: Boolean(options?.autoPlay),
		audioFocusPolicy: focusPolicy,
		playInBackground: Boolean(options?.playInBackground),
	};
}

function createInitialPlayerStatus(
	playerId: string,
	hasSource: boolean,
	invalidSource: boolean,
	options?: AudioPlayerOptions,
): AudioPlayerStatus {
	const status: AudioPlayerStatus = {
		playerId,
		state: invalidSource ? 'error' : hasSource ? 'loading' : 'idle',
		isLoaded: false,
		isPlaying: false,
		isBuffering: hasSource,
		isSeeking: false,
		currentTime: 0,
		duration: 0,
		bufferedTime: 0,
		volume: clamp(options?.volume ?? 1, 0, 1, 1),
		muted: Boolean(options?.muted),
		rate: clamp(options?.rate ?? 1, 0.25, 4, 1),
		loop: Boolean(options?.loop),
		didJustFinish: false,
	};
	if (invalidSource) {
		status.error = {
			code: 'EINVAL',
			message: 'Audio source URI is empty',
		};
	}
	return status;
}

export function createManagedAudioPlayer(
	source?: AudioSource | null,
	options?: AudioPlayerOptions,
): ManagedAudioHandle<AudioPlayer> {
	const playerId = nextId('player');
	const resolvedSource = resolveAudioSource(source);
	const invalidInitialSource = source != null && resolvedSource == null;
	const serializedInitialSource = serializeSource(resolvedSource);
	const serializedOptions = buildPlayerOptionsPayload(options);
	const listeners = new Set<(status: AudioPlayerStatus) => void>();

	let released = false;
	let mounted = false;
	let nativeCreated = false;
	let mountSeq = 0;
	let statusEventVersion = 0;
	let opChain: Promise<void> = Promise.resolve();
	let currentStatus = createInitialPlayerStatus(
		playerId,
		resolvedSource != null,
		invalidInitialSource,
		options,
	);

	const updateStatus = (next: AudioPlayerStatus) => {
		currentStatus = next;
		for (const listener of Array.from(listeners)) {
			listener(next);
		}
	};

	const handleStatusEvent = (status: AudioPlayerStatus) => {
		if (!released && mounted) {
			statusEventVersion += 1;
			updateStatus(status);
		}
	};

	const mount = (): void => {
		if (released || mounted) {
			return;
		}
		mounted = true;
		const mySeq = ++mountSeq;
		registerPlayerStatusHandler(playerId, handleStatusEvent);

		opChain = opChain
			.catch(() => {})
			.then(async () => {
				if (released || !mounted || mountSeq !== mySeq) {
					return;
				}
				const eventVerBeforeCreate = statusEventVersion;
				nativeCreated = true;
				try {
					await NativeAudio.createPlayer(
						playerId,
						serializedInitialSource,
						serializedOptions,
					);
				} catch (err) {
					if (
						!released &&
						mounted &&
						mountSeq === mySeq &&
						statusEventVersion === eventVerBeforeCreate
					) {
						const code = normalizeErrorCode((err as AudioError | undefined)?.code);
						const message =
							err instanceof Error && err.message
								? err.message
								: 'Failed to initialize player';
						updateStatus({
							...currentStatus,
							state: 'error',
							isLoaded: false,
							isPlaying: false,
							isBuffering: false,
							error: { code, message },
						});
					}
				}
			});
	};

	const unmount = (): void => {
		if (released || !mounted) {
			return;
		}
		mounted = false;
		const mySeq = ++mountSeq;
		unregisterPlayerStatusHandler(playerId);

		opChain = opChain
			.catch(() => {})
			.then(async () => {
				if (released || mounted || mountSeq !== mySeq || !nativeCreated) {
					return;
				}
				nativeCreated = false;
				try {
					await NativeAudio.releasePlayer(playerId);
				} catch {
					// Release is idempotent
				}
			});
	};

	const ensureReady = async (): Promise<void> => {
		if (released || (!mounted && mountSeq > 0)) {
			throw createAudioError('ECANCELLED', 'AudioPlayer has already been released');
		}
		if (!mounted) {
			mount();
		}
		let observed = opChain;
		await observed;
		while (observed !== opChain) {
			observed = opChain;
			await observed;
		}
		if (released || !mounted) {
			throw createAudioError('ECANCELLED', 'AudioPlayer has already been released');
		}
	};

	const player: AudioPlayer = {
		get id() {
			return playerId;
		},
		get status() {
			return currentStatus;
		},
		get isReleased() {
			return released || (!mounted && mountSeq > 0);
		},

		async replace(
			nextSource: AudioSource,
			replaceOptions?: ReplaceAudioSourceOptions,
		): Promise<void> {
			await ensureReady();
			const resolved = resolveAudioSource(nextSource);
			if (!resolved) {
				throw createAudioError('EINVAL', 'Audio source URI is empty');
			}
			let initialPosition = 0;
			if (replaceOptions?.initialPosition !== undefined) {
				if (
					!Number.isFinite(replaceOptions.initialPosition) ||
					replaceOptions.initialPosition < 0
				) {
					throw createAudioError(
						'EINVAL',
						'initialPosition must be a non-negative finite number',
					);
				}
				initialPosition = replaceOptions.initialPosition;
			}
			await NativeAudio.replacePlayerSource(playerId, serializeSource(resolved), {
				autoPlay: Boolean(replaceOptions?.autoPlay),
				initialPosition,
			});
		},

		async play(): Promise<void> {
			await ensureReady();
			await NativeAudio.playPlayer(playerId);
		},

		async pause(): Promise<void> {
			await ensureReady();
			await NativeAudio.pausePlayer(playerId);
		},

		async stop(): Promise<void> {
			await ensureReady();
			await NativeAudio.stopPlayer(playerId);
		},

		async seekTo(seconds: number): Promise<void> {
			await ensureReady();
			if (!Number.isFinite(seconds)) {
				throw createAudioError('EINVAL', 'Seek position must be a finite number');
			}
			await NativeAudio.seekPlayer(playerId, Math.max(0, seconds));
		},

		async setVolume(volume: number): Promise<void> {
			await ensureReady();
			if (!Number.isFinite(volume)) {
				throw createAudioError('EINVAL', 'Volume must be a finite number');
			}
			await NativeAudio.setPlayerVolume(playerId, clamp(volume, 0, 1, 1));
		},

		async setMuted(muted: boolean): Promise<void> {
			await ensureReady();
			await NativeAudio.setPlayerMuted(playerId, Boolean(muted));
		},

		async setRate(rate: number, preservesPitch = true): Promise<void> {
			await ensureReady();
			if (!Number.isFinite(rate)) {
				throw createAudioError('EINVAL', 'Rate must be a finite number');
			}
			await NativeAudio.setPlayerRate(
				playerId,
				clamp(rate, 0.25, 4, 1),
				Boolean(preservesPitch),
			);
		},

		async setLoop(loop: boolean): Promise<void> {
			await ensureReady();
			await NativeAudio.setPlayerLoop(playerId, Boolean(loop));
		},

		async setNowPlaying(
			metadata: NowPlayingMetadata,
			npOptions?: NowPlayingOptions,
		): Promise<void> {
			await ensureReady();
			if (!metadata || typeof metadata !== 'object') {
				throw createAudioError('EINVAL', 'NowPlaying metadata must be an object');
			}
			if (
				metadata.duration !== undefined &&
				(!Number.isFinite(metadata.duration) || metadata.duration < 0)
			) {
				throw createAudioError(
					'EINVAL',
					'NowPlaying duration must be a non-negative finite number',
				);
			}
			if (
				npOptions?.skipInterval !== undefined &&
				(!Number.isFinite(npOptions.skipInterval) || npOptions.skipInterval <= 0)
			) {
				throw createAudioError(
					'EINVAL',
					'NowPlaying skipInterval must be a positive finite number',
				);
			}

			const payload: Record<string, unknown> = {
				title: metadata.title ?? '',
				artist: metadata.artist ?? '',
				album: metadata.album ?? '',
				artwork: metadata.artwork ?? '',
			};
			if (metadata.duration !== undefined) {
				payload.duration = metadata.duration;
			}

			let capabilities: RemoteCommandType[];
			if (npOptions?.capabilities !== undefined) {
				capabilities = npOptions.capabilities.filter(c => VALID_REMOTE_COMMANDS.has(c));
			} else {
				capabilities = DEFAULT_NOW_PLAYING_CAPABILITIES;
			}

			const optionsPayload: Record<string, unknown> = {
				capabilities,
				skipInterval: clamp(npOptions?.skipInterval ?? 15, 1, 300, 15),
				autoHandleCommands: npOptions?.autoHandleCommands !== false,
				androidSmallIcon: npOptions?.androidSmallIcon ?? '',
			};
			await NativeAudio.setNowPlaying(playerId, payload, optionsPayload);
		},

		async clearNowPlaying(): Promise<void> {
			await ensureReady();
			await NativeAudio.clearNowPlaying(playerId);
		},

		async getStatus(): Promise<AudioPlayerStatus> {
			await ensureReady();
			const ver = statusEventVersion;
			const raw = (await NativeAudio.getPlayerStatus(playerId)) as Record<string, unknown>;
			const status = normalizePlayerStatus(playerId, raw);
			if (!released && mounted && statusEventVersion === ver) {
				updateStatus(status);
			}
			return status;
		},

		addListener(listener: (status: AudioPlayerStatus) => void): () => void {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},

		addRemoteCommandListener(listener: (event: RemoteCommandEvent) => void): () => void {
			let set = playerRemoteCommandListeners.get(playerId);
			if (!set) {
				set = new Set();
				playerRemoteCommandListeners.set(playerId, set);
			}
			set.add(listener);
			ensureRemoteCommandSub();
			return () => {
				const scoped = playerRemoteCommandListeners.get(playerId);
				if (scoped) {
					scoped.delete(listener);
					if (scoped.size === 0) {
						playerRemoteCommandListeners.delete(playerId);
					}
				}
				releaseRemoteCommandSubIfIdle();
			};
		},

		async release(): Promise<void> {
			if (released) {
				return;
			}
			released = true;
			mounted = false;
			mountSeq += 1;
			listeners.clear();
			unregisterPlayerStatusHandler(playerId);
			playerRemoteCommandListeners.delete(playerId);
			releaseRemoteCommandSubIfIdle();
			const releaseTask = opChain
				.catch(() => {})
				.then(async () => {
					if (!nativeCreated) {
						return;
					}
					nativeCreated = false;
					try {
						await NativeAudio.releasePlayer(playerId);
					} catch {
						// Release is idempotent
					}
				});
			opChain = releaseTask;
			await releaseTask;
		},
	};

	return { handle: player, mount, unmount };
}

export function createAudioPlayer(
	source?: AudioSource | null,
	options?: AudioPlayerOptions,
): AudioPlayer {
	const managed = createManagedAudioPlayer(source, options);
	managed.mount();
	return managed.handle;
}

// ============================================================================
// SoundEffect (Low-latency Polyphonic SFX Pool)
// ============================================================================

export async function createSoundEffect(
	source: SoundEffectSource,
	options?: SoundEffectOptions,
): Promise<SoundEffect> {
	const resolved = resolveAudioSource(source);
	if (!resolved) {
		throw createAudioError('EINVAL', 'Sound effect source URI is empty');
	}
	const schemeMatch = URI_SCHEME_PATTERN.exec(resolved.uri);
	if (schemeMatch) {
		const scheme = schemeMatch[1].toLowerCase();
		const isLocalScheme = scheme === 'file' || scheme === 'content' || scheme === 'asset';
		const isBundledDevServer =
			resolved.isBundledAsset && (scheme === 'http' || scheme === 'https');
		if (!isLocalScheme && !isBundledDevServer) {
			throw createAudioError(
				'EINVAL',
				'SoundEffect only supports bundled assets or local files; use createAudioPlayer for remote URLs',
			);
		}
	}
	if (options?.volume !== undefined && !Number.isFinite(options.volume)) {
		throw createAudioError('EINVAL', 'SoundEffect volume must be a finite number');
	}
	if (options?.maxStreams !== undefined && !Number.isFinite(options.maxStreams)) {
		throw createAudioError('EINVAL', 'SoundEffect maxStreams must be a finite number');
	}

	const soundId = nextId('sfx');
	const defaultVolume = clamp(options?.volume ?? 1, 0, 1, 1);
	const maxStreams = Math.round(clamp(options?.maxStreams ?? 4, 1, 16, 4));

	await NativeAudio.loadSoundEffect(soundId, serializeSource(resolved), {
		maxStreams,
	});

	let unloaded = false;

	return {
		get id() {
			return soundId;
		},
		get isUnloaded() {
			return unloaded;
		},
		play(playOptions?: SoundEffectPlayOptions): number {
			if (unloaded) {
				return 0;
			}
			const volume = clamp(playOptions?.volume ?? defaultVolume, 0, 1, defaultVolume);
			const rate = clamp(playOptions?.rate ?? 1, 0.5, 2, 1);
			const loop = Boolean(playOptions?.loop);
			return NativeAudio.playSoundEffect(soundId, volume, rate, loop);
		},
		stop(streamId?: number): void {
			if (unloaded) {
				return;
			}
			if (streamId === undefined) {
				NativeAudio.stopSoundEffect(soundId, 0);
				return;
			}
			if (!Number.isFinite(streamId) || streamId <= 0) {
				return;
			}
			NativeAudio.stopSoundEffect(soundId, streamId);
		},
		async unload(): Promise<void> {
			if (unloaded) {
				return;
			}
			unloaded = true;
			await NativeAudio.unloadSoundEffect(soundId);
		},
	};
}

// ============================================================================
// AudioRecorder
// ============================================================================

function serializeRecordingOptions(
	base?: RecordingOptions,
	override?: RecordingOptions,
): Record<string, unknown> {
	const merged: RecordingOptions = {
		...base,
		...override,
	};

	const rawFormat = merged.format ?? 'm4a';
	if (rawFormat !== 'm4a' && rawFormat !== 'wav') {
		throw createAudioError('EINVAL', `Unsupported recording format: ${String(rawFormat)}`);
	}
	const format: RecordingFormat = rawFormat;

	if (merged.channels !== undefined && merged.channels !== 1 && merged.channels !== 2) {
		throw createAudioError('EINVAL', 'Recording channels must be 1 or 2');
	}
	if (merged.sampleRate !== undefined && !Number.isFinite(merged.sampleRate)) {
		throw createAudioError('EINVAL', 'Recording sampleRate must be a finite number');
	}
	if (merged.bitRate !== undefined && !Number.isFinite(merged.bitRate)) {
		throw createAudioError('EINVAL', 'Recording bitRate must be a finite number');
	}
	if (merged.meteringIntervalMs !== undefined && !Number.isFinite(merged.meteringIntervalMs)) {
		throw createAudioError('EINVAL', 'Recording meteringIntervalMs must be a finite number');
	}
	if (
		merged.audioSource !== undefined &&
		!VALID_RECORDING_SOURCES.has(merged.audioSource)
	) {
		throw createAudioError(
			'EINVAL',
			`Unsupported recording audioSource: ${String(merged.audioSource)}`,
		);
	}
	if (
		merged.maxDuration !== undefined &&
		(!Number.isFinite(merged.maxDuration) || merged.maxDuration <= 0)
	) {
		throw createAudioError('EINVAL', 'Recording maxDuration must be a positive finite number');
	}

	const defaultSampleRate = format === 'wav' ? 16000 : 24000;
	const payload: Record<string, unknown> = {
		format,
		sampleRate: Math.round(
			clamp(merged.sampleRate ?? defaultSampleRate, 8000, 48000, defaultSampleRate),
		),
		channels: merged.channels === 2 ? 2 : 1,
		bitRate: Math.round(clamp(merged.bitRate ?? 64000, 16000, 320000, 64000)),
		meteringEnabled: merged.meteringEnabled !== false,
		meteringIntervalMs: Math.round(clamp(merged.meteringIntervalMs ?? 80, 30, 1000, 80)),
		audioSource: merged.audioSource ?? 'mic',
	};
	if (merged.outputPath !== undefined) {
		payload.outputPath = validateOutputPath(merged.outputPath);
	}
	if (merged.maxDuration !== undefined) {
		payload.maxDuration = merged.maxDuration;
	}
	return payload;
}

function createInitialRecorderStatus(recorderId: string): AudioRecorderStatus {
	return {
		recorderId,
		state: 'idle',
		isRecording: false,
		isPaused: false,
		duration: 0,
		metering: -160,
		peakMetering: -160,
		normalizedLevel: 0,
	};
}

export function createManagedAudioRecorder(
	defaultOptions?: RecordingOptions,
): ManagedAudioHandle<AudioRecorder> {
	const recorderId = nextId('recorder');
	const listeners = new Set<(status: AudioRecorderStatus) => void>();

	let released = false;
	let mounted = false;
	let nativeUsed = false;
	let mountSeq = 0;
	let statusEventVersion = 0;
	let opChain: Promise<void> = Promise.resolve();
	let currentStatus = createInitialRecorderStatus(recorderId);

	const updateStatus = (next: AudioRecorderStatus) => {
		currentStatus = next;
		for (const listener of Array.from(listeners)) {
			listener(next);
		}
	};

	const handleStatusEvent = (status: AudioRecorderStatus) => {
		if (!released && mounted) {
			statusEventVersion += 1;
			updateStatus(status);
		}
	};

	const mount = (): void => {
		if (released || mounted) {
			return;
		}
		mounted = true;
		mountSeq += 1;
		registerRecorderStatusHandler(recorderId, handleStatusEvent);
	};

	const unmount = (): void => {
		if (released || !mounted) {
			return;
		}
		mounted = false;
		const mySeq = ++mountSeq;
		unregisterRecorderStatusHandler(recorderId);

		opChain = opChain
			.catch(() => {})
			.then(async () => {
				if (released || mounted || mountSeq !== mySeq || !nativeUsed) {
					return;
				}
				nativeUsed = false;
				try {
					await NativeAudio.releaseRecorder(recorderId);
				} catch {
					// Release is idempotent
				}
			});
	};

	const ensureActive = async (): Promise<void> => {
		if (released || (!mounted && mountSeq > 0)) {
			throw createAudioError('ECANCELLED', 'AudioRecorder has already been released');
		}
		if (!mounted) {
			mount();
		}
		let observed = opChain;
		await observed;
		while (observed !== opChain) {
			observed = opChain;
			await observed;
		}
		if (released || !mounted) {
			throw createAudioError('ECANCELLED', 'AudioRecorder has already been released');
		}
	};

	const recorder: AudioRecorder = {
		get id() {
			return recorderId;
		},
		get status() {
			return currentStatus;
		},
		get isReleased() {
			return released || (!mounted && mountSeq > 0);
		},

		async start(options?: RecordingOptions): Promise<{ uri: string }> {
			await ensureActive();
			const payload = serializeRecordingOptions(defaultOptions, options);
			nativeUsed = true;
			const raw = (await NativeAudio.startRecorder(recorderId, payload)) as Record<
				string,
				unknown
			>;
			return { uri: String(raw.uri ?? '') };
		},

		async pause(): Promise<void> {
			await ensureActive();
			await NativeAudio.pauseRecorder(recorderId);
		},

		async resume(): Promise<void> {
			await ensureActive();
			await NativeAudio.resumeRecorder(recorderId);
		},

		async stop(): Promise<RecordingResult> {
			await ensureActive();
			const raw = (await NativeAudio.stopRecorder(recorderId)) as Record<string, unknown>;
			return {
				uri: String(raw.uri ?? ''),
				duration: Number(raw.duration ?? 0),
				fileSize: Number(raw.fileSize ?? 0),
				format: raw.format === 'wav' ? 'wav' : 'm4a',
				sampleRate: Number(raw.sampleRate ?? 24000),
				channels: Number(raw.channels ?? 1),
				stopReason: normalizeStopReason(raw.stopReason) ?? 'user',
			};
		},

		async cancel(): Promise<void> {
			await ensureActive();
			await NativeAudio.cancelRecorder(recorderId);
		},

		async getStatus(): Promise<AudioRecorderStatus> {
			await ensureActive();
			const ver = statusEventVersion;
			const raw = (await NativeAudio.getRecorderStatus(recorderId)) as Record<
				string,
				unknown
			>;
			const status = normalizeRecorderStatus(recorderId, raw);
			if (!released && mounted && statusEventVersion === ver) {
				updateStatus(status);
			}
			return status;
		},

		addListener(listener: (status: AudioRecorderStatus) => void): () => void {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},

		async release(): Promise<void> {
			if (released) {
				return;
			}
			released = true;
			mounted = false;
			mountSeq += 1;
			listeners.clear();
			unregisterRecorderStatusHandler(recorderId);
			const releaseTask = opChain
				.catch(() => {})
				.then(async () => {
					if (!nativeUsed) {
						return;
					}
					nativeUsed = false;
					try {
						await NativeAudio.releaseRecorder(recorderId);
					} catch {
						// Release is idempotent
					}
				});
			opChain = releaseTask;
			await releaseTask;
		},
	};

	return { handle: recorder, mount, unmount };
}

export function createAudioRecorder(defaultOptions?: RecordingOptions): AudioRecorder {
	const managed = createManagedAudioRecorder(defaultOptions);
	managed.mount();
	return managed.handle;
}

// ============================================================================
// Global Audio Namespace
// ============================================================================

export async function configureSession(config: AudioSessionConfig): Promise<void> {
	if (!config || typeof config !== 'object') {
		throw createAudioError('EINVAL', 'AudioSessionConfig must be an object');
	}
	const payload: Record<string, unknown> = {};
	if (config.playsInSilentMode !== undefined) {
		payload.playsInSilentMode = Boolean(config.playsInSilentMode);
	}
	if (config.interruptionMode !== undefined) {
		if (!VALID_INTERRUPTION_MODES.has(config.interruptionMode)) {
			throw createAudioError(
				'EINVAL',
				`Unsupported interruptionMode: ${String(config.interruptionMode)}`,
			);
		}
		payload.interruptionMode = config.interruptionMode;
	}
	if (config.staysActiveInBackground !== undefined) {
		payload.staysActiveInBackground = Boolean(config.staysActiveInBackground);
	}
	if (config.playThroughEarpiece !== undefined) {
		payload.playThroughEarpiece = Boolean(config.playThroughEarpiece);
	}
	if (config.allowsBluetooth !== undefined) {
		payload.allowsBluetooth = Boolean(config.allowsBluetooth);
	}
	if (config.autoResumeAfterInterruption !== undefined) {
		payload.autoResumeAfterInterruption = Boolean(config.autoResumeAfterInterruption);
	}
	if (config.disableAudioSessionManagement !== undefined) {
		payload.disableAudioSessionManagement = Boolean(config.disableAudioSessionManagement);
	}
	await NativeAudio.configureSession(payload);
}

export async function getSessionConfig(): Promise<ResolvedAudioSessionConfig> {
	const raw = (await NativeAudio.getSessionConfig()) as Record<string, unknown>;
	return normalizeSessionConfigResponse(raw);
}

export async function getAudioRoute(): Promise<AudioRouteInfo> {
	const raw = (await NativeAudio.getAudioRoute()) as Record<string, unknown>;
	return normalizeRouteInfo(raw);
}

export async function getRecordingPermissionStatus(): Promise<RecordingPermissionStatus> {
	const raw = await NativeAudio.getRecordingPermissionStatus();
	return normalizePermissionStatus(raw);
}

export async function requestRecordingPermission(): Promise<RecordingPermissionStatus> {
	const raw = await NativeAudio.requestRecordingPermission();
	return normalizePermissionStatus(raw);
}

export async function clearNowPlaying(): Promise<void> {
	await NativeAudio.clearNowPlaying('');
}

export async function clearTempRecordings(): Promise<void> {
	await NativeAudio.clearTempRecordings();
}

export function addInterruptionListener(
	listener: (event: AudioInterruptionEvent) => void,
): () => void {
	interruptionListeners.add(listener);
	ensureInterruptionSub();
	return () => {
		interruptionListeners.delete(listener);
		releaseInterruptionSubIfIdle();
	};
}

export function addRouteChangeListener(
	listener: (event: AudioRouteChangeEvent) => void,
): () => void {
	routeChangeListeners.add(listener);
	ensureRouteChangeSub();
	return () => {
		routeChangeListeners.delete(listener);
		releaseRouteChangeSubIfIdle();
	};
}

export function addRemoteCommandListener(
	listener: (event: RemoteCommandEvent) => void,
): () => void {
	globalRemoteCommandListeners.add(listener);
	ensureRemoteCommandSub();
	return () => {
		globalRemoteCommandListeners.delete(listener);
		releaseRemoteCommandSubIfIdle();
	};
}

export const Audio = {
	configureSession,
	getSessionConfig,
	getAudioRoute,
	getRecordingPermissionStatus,
	requestRecordingPermission,
	clearNowPlaying,
	clearTempRecordings,
	addInterruptionListener,
	addRouteChangeListener,
	addRemoteCommandListener,
	createAudioPlayer,
	createSoundEffect,
	createAudioRecorder,
	isAudioError,
	RecordingPresets,
};

export default Audio;
