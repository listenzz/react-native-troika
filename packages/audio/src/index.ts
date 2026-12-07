export * from './types';
export {
	Audio,
	RecordingPresets,
	addInterruptionListener,
	addRemoteCommandListener,
	addRouteChangeListener,
	clearNowPlaying,
	clearTempRecordings,
	configureSession,
	createAudioPlayer,
	createAudioRecorder,
	createSoundEffect,
	default,
	getAudioRoute,
	getRecordingPermissionStatus,
	getSessionConfig,
	isAudioError,
	requestRecordingPermission,
} from './audio';
export {
	useAudioPlayer,
	useAudioRecorder,
	useAudioRoute,
	type UseAudioPlayerResult,
	type UseAudioRecorderResult,
} from './hooks';
