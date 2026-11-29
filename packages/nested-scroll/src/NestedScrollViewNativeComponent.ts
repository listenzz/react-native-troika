import type React from 'react';
import type { HostComponent, ViewProps } from 'react-native';
import { codegenNativeCommands, codegenNativeComponent } from 'react-native';

export interface NativeProps extends ViewProps {
	//iOS Only
	bounces?: boolean;
}

export interface NativeCommands {
	scrollToTop: (
		viewRef: React.ElementRef<HostComponent<NativeProps>>,
		animated: boolean,
	) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
	supportedCommands: ['scrollToTop'],
});

export default codegenNativeComponent<NativeProps>('NestedScrollView', {
	interfaceOnly: true,
}) as HostComponent<NativeProps>;
