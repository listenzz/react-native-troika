import type { ViewProps } from 'react-native';

export type VideoResizeMode = 'contain' | 'cover' | 'stretch';
export type VideoSurfaceType = 'texture' | 'surface';
export type VideoIgnoreSilentSwitch = 'ignore' | 'obey';
export type VideoMixWithOthers = 'exclusive' | 'mix' | 'duck';
export type VideoOrientation = 'landscape' | 'portrait' | 'square';
export type VideoErrorCode =
	| 'INVALID_SOURCE'
	| 'IO_ERROR'
	| 'NETWORK_ERROR'
	| 'DECODER_ERROR'
	| 'PLAYBACK_ERROR';

export interface VideoSourceObject {
	/**
	 * Video URI: remote `http(s)://` (MP4/MOV/HLS `.m3u8`), local path (`/path/...`, `file://`),
	 * Android `content://` / `asset://` / `android.resource://`, or Metro asset URI.
	 */
	uri: string;
	/** Optional HTTP request headers attached to remote requests and HLS segments. */
	headers?: Record<string, string>;
	/** Optional container/stream hint when URI lacks an extension (e.g. `'hls'`, `'mp4'`, `'application/x-mpegURL'`). */
	type?: string;
}

/** Accepts Metro `require('./clip.mp4')`, a URI/path string, or a structured source object. */
export type VideoSource = number | string | VideoSourceObject;

export interface VideoLoadStartEvent {
	uri: string;
}

export interface VideoLoadEvent {
	/** Total media duration in seconds (`0` for live or unknown duration). */
	duration: number;
	/** Current playback position in seconds. */
	currentTime: number;
	/** Upright display width in pixels after rotation metadata is applied. */
	naturalWidth: number;
	/** Upright display height in pixels after rotation metadata is applied. */
	naturalHeight: number;
	/** Visual orientation derived from `naturalWidth` and `naturalHeight`. */
	orientation: VideoOrientation;
}

export interface VideoProgressEvent {
	/** Current playback position in seconds. */
	currentTime: number;
	/** Buffered ahead position in seconds. */
	playableDuration: number;
	/** Seekable duration in seconds. */
	seekableDuration: number;
}

export interface VideoBufferEvent {
	isBuffering: boolean;
}

export interface VideoPlaybackStateEvent {
	isPlaying: boolean;
	isSeeking: boolean;
}

export interface VideoErrorEvent {
	code: VideoErrorCode;
	message: string;
}

export interface VideoRef {
	/**
	 * Seek to `seconds`.
	 * @param seconds Target position in seconds (clamped to `>= 0`).
	 * @param tolerance Optional tolerance in seconds (`0` for exact frame seek; e.g. `0.25` for fast scrubbing). Defaults to `0`.
	 */
	seek: (seconds: number, tolerance?: number) => void;
}

export interface VideoProps extends ViewProps {
	/** Media source (`require(...)`, URI/file path string, or `{ uri, headers?, type? }`). */
	source?: VideoSource | null;
	/** Whether playback is paused. Defaults to `false`. */
	paused?: boolean;
	/** Mute audio output. Muted playback never interrupts other apps' audio. Defaults to `false`. */
	muted?: boolean;
	/** Audio output volume (`0` to `1`). Defaults to `1`. */
	volume?: number;
	/** Playback speed multiplier (`0.25` to `4.0`). Defaults to `1`. */
	rate?: number;
	/** Seamlessly loop when playback reaches the end. Defaults to `false`. */
	repeat?: boolean;
	/** Video scaling mode inside the view bounds. Defaults to `'contain'`. */
	resizeMode?: VideoResizeMode;
	/**
	 * Android rendering surface type.
	 * `'texture'` (default) uses `TextureView` for rounded corners, `PagerView`, and animations;
	 * `'surface'` uses `SurfaceView` for lower composition overhead on full-bleed playback.
	 */
	surfaceType?: VideoSurfaceType;
	/** Interval in milliseconds between `onProgress` callbacks (`50` to `60000`). Defaults to `250`. */
	progressUpdateInterval?: number;
	/** Continue playback when the app moves to background. Defaults to `false`. */
	playInBackground?: boolean;
	/**
	 * iOS hardware silent switch policy for unmuted playback.
	 * Note: when `mixWithOthers="duck"`, iOS requires the `Playback` category and cannot obey the silent switch.
	 * Defaults to `'ignore'`.
	 */
	ignoreSilentSwitch?: VideoIgnoreSilentSwitch;
	/** Audio focus / mixing policy with background audio from other apps. Defaults to `'exclusive'`. */
	mixWithOthers?: VideoMixWithOthers;
	/** Disable all native `AVAudioSession` / Android `AudioFocus` management (e.g. when using WebRTC/Agora). Defaults to `false`. */
	disableAudioSessionManagement?: boolean;
	/** Allow iOS AirPlay external playback. Defaults to `false`. */
	allowsExternalPlayback?: boolean;
	/** Called when loading a new source begins. */
	onLoadStart?: (event: VideoLoadStartEvent) => void;
	/** Called once media metadata and natural dimensions are ready. */
	onLoad?: (event: VideoLoadEvent) => void;
	/** Called when the first video frame has been rendered to screen (ideal for fading out a JS poster). */
	onReadyForDisplay?: () => void;
	/** Called periodically during playback and after seeks complete. */
	onProgress?: (event: VideoProgressEvent) => void;
	/** Called when buffering state toggles. */
	onBuffer?: (event: VideoBufferEvent) => void;
	/** Called when playback running or seeking state changes. */
	onPlaybackStateChange?: (event: VideoPlaybackStateEvent) => void;
	/** Called when playback reaches the end (including loop boundaries when `repeat` is `true`). */
	onEnd?: () => void;
	/** Called when loading or decoding fails. */
	onError?: (event: VideoErrorEvent) => void;
}
