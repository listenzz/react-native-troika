import { useEffect, useRef, useState } from 'react';
import {
	addRouteChangeListener,
	createManagedAudioPlayer,
	createManagedAudioRecorder,
	getAudioRoute,
	type ManagedAudioHandle,
} from './audio';
import type {
	AudioPlayer,
	AudioPlayerOptions,
	AudioPlayerStatus,
	AudioRecorder,
	AudioRecorderStatus,
	AudioRouteInfo,
	AudioSource,
	RecordingOptions,
} from './types';

export interface UseAudioPlayerResult {
	player: AudioPlayer;
	status: AudioPlayerStatus;
}

export function useAudioPlayer(
	initialSource?: AudioSource | null,
	options?: AudioPlayerOptions,
): UseAudioPlayerResult {
	const managedRef = useRef<ManagedAudioHandle<AudioPlayer> | null>(null);
	if (managedRef.current == null) {
		managedRef.current = createManagedAudioPlayer(initialSource, options);
	}
	const managed = managedRef.current;
	const [status, setStatus] = useState<AudioPlayerStatus>(() => managed.handle.status);

	useEffect(() => {
		managed.mount();
		setStatus(managed.handle.status);
		const unsub = managed.handle.addListener(next => {
			setStatus(next);
		});
		return () => {
			unsub();
			managed.unmount();
		};
	}, [managed]);

	return { player: managed.handle, status };
}

export interface UseAudioRecorderResult {
	recorder: AudioRecorder;
	status: AudioRecorderStatus;
}

export function useAudioRecorder(options?: RecordingOptions): UseAudioRecorderResult {
	const managedRef = useRef<ManagedAudioHandle<AudioRecorder> | null>(null);
	if (managedRef.current == null) {
		managedRef.current = createManagedAudioRecorder(options);
	}
	const managed = managedRef.current;
	const [status, setStatus] = useState<AudioRecorderStatus>(() => managed.handle.status);

	useEffect(() => {
		managed.mount();
		setStatus(managed.handle.status);
		const unsub = managed.handle.addListener(next => {
			setStatus(next);
		});
		return () => {
			unsub();
			managed.unmount();
		};
	}, [managed]);

	return { recorder: managed.handle, status };
}

const DEFAULT_ROUTE: AudioRouteInfo = {
	type: 'speaker',
	name: '',
	isBluetooth: false,
	isHeadphones: false,
	isEarpiece: false,
	isSpeaker: true,
};

export function useAudioRoute(): AudioRouteInfo {
	const [route, setRoute] = useState<AudioRouteInfo>(DEFAULT_ROUTE);

	useEffect(() => {
		let mounted = true;
		let receivedLiveEvent = false;

		const unsub = addRouteChangeListener(event => {
			if (mounted) {
				receivedLiveEvent = true;
				setRoute(event.route);
			}
		});

		getAudioRoute()
			.then(info => {
				if (mounted && !receivedLiveEvent) {
					setRoute(info);
				}
			})
			.catch(() => {});

		return () => {
			mounted = false;
			unsub();
		};
	}, []);

	return route;
}
