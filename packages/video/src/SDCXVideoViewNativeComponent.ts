import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';
import { codegenNativeCommands, codegenNativeComponent } from 'react-native';

export type VideoHeaderEntry = Readonly<{
	name: string;
	value: string;
}>;

export type OnLoadStartEventPayload = Readonly<{
	uri: string;
}>;

export type OnLoadEventPayload = Readonly<{
	duration: CodegenTypes.Double;
	currentTime: CodegenTypes.Double;
	naturalWidth: CodegenTypes.Int32;
	naturalHeight: CodegenTypes.Int32;
	orientation: string;
}>;

export type OnProgressEventPayload = Readonly<{
	currentTime: CodegenTypes.Double;
	playableDuration: CodegenTypes.Double;
	seekableDuration: CodegenTypes.Double;
}>;

export type OnBufferEventPayload = Readonly<{
	isBuffering: boolean;
}>;

export type OnPlaybackStateChangeEventPayload = Readonly<{
	isPlaying: boolean;
	isSeeking: boolean;
}>;

export type OnErrorEventPayload = Readonly<{
	code: string;
	message: string;
}>;

export interface OnEmptyEventPayload {}

export interface NativeProps extends ViewProps {
	sourceUri?: string;
	sourceType?: string;
	sourceHeaders?: ReadonlyArray<VideoHeaderEntry>;
	paused?: CodegenTypes.WithDefault<boolean, false>;
	muted?: CodegenTypes.WithDefault<boolean, false>;
	volume?: CodegenTypes.WithDefault<CodegenTypes.Float, 1>;
	rate?: CodegenTypes.WithDefault<CodegenTypes.Float, 1>;
	repeat?: CodegenTypes.WithDefault<boolean, false>;
	resizeMode?: CodegenTypes.WithDefault<'contain' | 'cover' | 'stretch', 'contain'>;
	surfaceType?: CodegenTypes.WithDefault<'texture' | 'surface', 'texture'>;
	progressUpdateInterval?: CodegenTypes.WithDefault<CodegenTypes.Float, 250>;
	playInBackground?: CodegenTypes.WithDefault<boolean, false>;
	ignoreSilentSwitch?: CodegenTypes.WithDefault<'ignore' | 'obey', 'ignore'>;
	mixWithOthers?: CodegenTypes.WithDefault<'exclusive' | 'mix' | 'duck', 'exclusive'>;
	disableAudioSessionManagement?: CodegenTypes.WithDefault<boolean, false>;
	allowsExternalPlayback?: CodegenTypes.WithDefault<boolean, false>;
	onLoadStart?: CodegenTypes.DirectEventHandler<OnLoadStartEventPayload>;
	onLoad?: CodegenTypes.DirectEventHandler<OnLoadEventPayload>;
	onReadyForDisplay?: CodegenTypes.DirectEventHandler<OnEmptyEventPayload>;
	onProgress?: CodegenTypes.DirectEventHandler<OnProgressEventPayload>;
	onBuffer?: CodegenTypes.DirectEventHandler<OnBufferEventPayload>;
	onPlaybackStateChange?: CodegenTypes.DirectEventHandler<OnPlaybackStateChangeEventPayload>;
	onEnd?: CodegenTypes.DirectEventHandler<OnEmptyEventPayload>;
	onError?: CodegenTypes.DirectEventHandler<OnErrorEventPayload>;
}

export interface NativeCommands {
	seek: (
		viewRef: React.ElementRef<HostComponent<NativeProps>>,
		time: CodegenTypes.Double,
		tolerance: CodegenTypes.Double,
	) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
	supportedCommands: ['seek'],
});

export default codegenNativeComponent<NativeProps>('SDCXVideoView') as HostComponent<NativeProps>;
