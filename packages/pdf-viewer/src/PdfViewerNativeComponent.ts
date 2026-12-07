import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';
import { codegenNativeComponent, codegenNativeCommands } from 'react-native';

export type OnLoadCompleteEventPayload = Readonly<{
	pageCount: CodegenTypes.Int32;
	pageWidth: CodegenTypes.Float;
	pageHeight: CodegenTypes.Float;
}>;

export type OnPageChangeEventPayload = Readonly<{
	page: CodegenTypes.Int32;
	pageCount: CodegenTypes.Int32;
}>;

export type OnScaleChangeEventPayload = Readonly<{
	scale: CodegenTypes.Float;
}>;

export type OnErrorEventPayload = Readonly<{
	code: string;
	message: string;
}>;

export interface NativeProps extends ViewProps {
	source?: string;
	pageSpacing?: CodegenTypes.WithDefault<CodegenTypes.Float, 0>;
	minZoom?: CodegenTypes.WithDefault<CodegenTypes.Float, 1>;
	maxZoom?: CodegenTypes.WithDefault<CodegenTypes.Float, 5>;
	singlePage?: CodegenTypes.WithDefault<boolean, false>;
	initialPage?: CodegenTypes.WithDefault<CodegenTypes.Int32, 0>;
	showsVerticalScrollIndicator?: CodegenTypes.WithDefault<boolean, true>;
	onLoadComplete?: CodegenTypes.DirectEventHandler<OnLoadCompleteEventPayload>;
	onPageChange?: CodegenTypes.DirectEventHandler<OnPageChangeEventPayload>;
	onScaleChange?: CodegenTypes.DirectEventHandler<OnScaleChangeEventPayload>;
	onError?: CodegenTypes.DirectEventHandler<OnErrorEventPayload>;
}

export interface NativeCommands {
	scrollToPage: (
		viewRef: React.ElementRef<HostComponent<NativeProps>>,
		page: CodegenTypes.Int32,
		animated: boolean,
	) => void;
	setZoom: (
		viewRef: React.ElementRef<HostComponent<NativeProps>>,
		scale: CodegenTypes.Float,
		animated: boolean,
	) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
	supportedCommands: ['scrollToPage', 'setZoom'],
});

export default codegenNativeComponent<NativeProps>('PdfViewer') as HostComponent<NativeProps>;
