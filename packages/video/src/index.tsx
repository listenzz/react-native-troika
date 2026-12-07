import React, { useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import { Image, type NativeSyntheticEvent } from 'react-native';
import SDCXVideoViewNativeComponent, {
	Commands,
	type OnBufferEventPayload,
	type OnErrorEventPayload,
	type OnLoadEventPayload,
	type OnLoadStartEventPayload,
	type OnPlaybackStateChangeEventPayload,
	type OnProgressEventPayload,
	type VideoHeaderEntry,
} from './SDCXVideoViewNativeComponent';
import type {
	VideoErrorCode,
	VideoOrientation,
	VideoProps,
	VideoRef,
	VideoSource,
} from './types';

export * from './types';

interface ResolvedVideoSource {
	uri: string;
	type?: string;
	headers?: ReadonlyArray<VideoHeaderEntry>;
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(min, Math.min(max, value));
}

function normalizeOrientation(raw: string): VideoOrientation {
	if (raw === 'portrait' || raw === 'square') {
		return raw;
	}
	return 'landscape';
}

function normalizeErrorCode(raw: string): VideoErrorCode {
	switch (raw) {
		case 'INVALID_SOURCE':
		case 'IO_ERROR':
		case 'NETWORK_ERROR':
		case 'DECODER_ERROR':
		case 'PLAYBACK_ERROR':
			return raw;
		default:
			return 'PLAYBACK_ERROR';
	}
}

function resolveVideoSource(source?: VideoSource | null): ResolvedVideoSource | null {
	if (source == null) {
		return null;
	}
	if (typeof source === 'number') {
		const resolved = Image.resolveAssetSource(source);
		const uri = resolved?.uri?.trim();
		if (!uri) {
			return null;
		}
		return { uri };
	}
	if (typeof source === 'string') {
		const uri = source.trim();
		return uri ? { uri } : null;
	}
	const uri = source.uri?.trim();
	if (!uri) {
		return null;
	}
	let headers: Array<VideoHeaderEntry> | undefined;
	if (source.headers) {
		const entries = Object.entries(source.headers)
			.filter(([key, val]) => key.length > 0 && val != null)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([name, val]) => ({ name, value: String(val) }));
		if (entries.length > 0) {
			headers = entries;
		}
	}
	const type = source.type?.trim();
	return {
		uri,
		type: type || undefined,
		headers,
	};
}

function headersEqual(
	a?: ReadonlyArray<VideoHeaderEntry>,
	b?: ReadonlyArray<VideoHeaderEntry>,
): boolean {
	if (a === b) {
		return true;
	}
	if (!a || !b || a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		if (a[i].name !== b[i].name || a[i].value !== b[i].value) {
			return false;
		}
	}
	return true;
}

export const Video: React.ForwardRefExoticComponent<VideoProps & React.RefAttributes<VideoRef>> =
	React.forwardRef<VideoRef, VideoProps>(
		(
			{
				source,
				paused = false,
				muted = false,
				volume = 1,
				rate = 1,
				repeat = false,
				resizeMode = 'contain',
				surfaceType = 'texture',
				progressUpdateInterval = 250,
				playInBackground = false,
				ignoreSilentSwitch = 'ignore',
				mixWithOthers = 'exclusive',
				disableAudioSessionManagement = false,
				allowsExternalPlayback = false,
				onLoadStart,
				onLoad,
				onReadyForDisplay,
				onProgress,
				onBuffer,
				onPlaybackStateChange,
				onEnd,
				onError,
				...rest
			},
			ref,
		) => {
			const nativeRef = useRef<React.ComponentRef<typeof SDCXVideoViewNativeComponent>>(null);
			const prevSourceRef = useRef<ResolvedVideoSource | null>(null);

			const resolvedSource = useMemo(() => {
				const next = resolveVideoSource(source);
				const prev = prevSourceRef.current;
				if (
					prev &&
					next &&
					prev.uri === next.uri &&
					prev.type === next.type &&
					headersEqual(prev.headers, next.headers)
				) {
					return prev;
				}
				prevSourceRef.current = next;
				return next;
			}, [source]);

			const clampedVolume = clampNumber(volume, 0, 1, 1);
			const clampedRate = clampNumber(rate, 0.25, 4, 1);
			const clampedProgressInterval = clampNumber(progressUpdateInterval, 50, 60000, 250);

			useImperativeHandle(
				ref,
				() => ({
					seek: (seconds: number, tolerance = 0) => {
						if (!nativeRef.current || !Number.isFinite(seconds)) {
							return;
						}
						const target = Math.max(0, seconds);
						const safeTolerance = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 0;
						Commands.seek(nativeRef.current, target, safeTolerance);
					},
				}),
				[],
			);

			const handleLoadStart = useCallback(
				(event: NativeSyntheticEvent<OnLoadStartEventPayload>) => {
					onLoadStart?.(event.nativeEvent);
				},
				[onLoadStart],
			);

			const handleLoad = useCallback(
				(event: NativeSyntheticEvent<OnLoadEventPayload>) => {
					const payload = event.nativeEvent;
					onLoad?.({
						duration: payload.duration,
						currentTime: payload.currentTime,
						naturalWidth: payload.naturalWidth,
						naturalHeight: payload.naturalHeight,
						orientation: normalizeOrientation(payload.orientation),
					});
				},
				[onLoad],
			);

			const handleReadyForDisplay = useCallback(() => {
				onReadyForDisplay?.();
			}, [onReadyForDisplay]);

			const handleProgress = useCallback(
				(event: NativeSyntheticEvent<OnProgressEventPayload>) => {
					onProgress?.(event.nativeEvent);
				},
				[onProgress],
			);

			const handleBuffer = useCallback(
				(event: NativeSyntheticEvent<OnBufferEventPayload>) => {
					onBuffer?.(event.nativeEvent);
				},
				[onBuffer],
			);

			const handlePlaybackStateChange = useCallback(
				(event: NativeSyntheticEvent<OnPlaybackStateChangeEventPayload>) => {
					onPlaybackStateChange?.(event.nativeEvent);
				},
				[onPlaybackStateChange],
			);

			const handleEnd = useCallback(() => {
				onEnd?.();
			}, [onEnd]);

			const handleError = useCallback(
				(event: NativeSyntheticEvent<OnErrorEventPayload>) => {
					const payload = event.nativeEvent;
					onError?.({
						code: normalizeErrorCode(payload.code),
						message: payload.message,
					});
				},
				[onError],
			);

			return (
				<SDCXVideoViewNativeComponent
					{...rest}
					ref={nativeRef}
					sourceUri={resolvedSource?.uri}
					sourceType={resolvedSource?.type}
					sourceHeaders={resolvedSource?.headers}
					paused={paused}
					muted={muted}
					volume={clampedVolume}
					rate={clampedRate}
					repeat={repeat}
					resizeMode={resizeMode}
					surfaceType={surfaceType}
					progressUpdateInterval={clampedProgressInterval}
					playInBackground={playInBackground}
					ignoreSilentSwitch={ignoreSilentSwitch}
					mixWithOthers={mixWithOthers}
					disableAudioSessionManagement={disableAudioSessionManagement}
					allowsExternalPlayback={allowsExternalPlayback}
					onLoadStart={onLoadStart ? handleLoadStart : undefined}
					onLoad={onLoad ? handleLoad : undefined}
					onReadyForDisplay={onReadyForDisplay ? handleReadyForDisplay : undefined}
					onProgress={onProgress ? handleProgress : undefined}
					onBuffer={onBuffer ? handleBuffer : undefined}
					onPlaybackStateChange={
						onPlaybackStateChange ? handlePlaybackStateChange : undefined
					}
					onEnd={onEnd ? handleEnd : undefined}
					onError={onError ? handleError : undefined}
				/>
			);
		},
	);

Video.displayName = 'Video';

export default Video;
