import type React from 'react';
import type { CodegenTypes, ColorValue, HostComponent, ViewProps } from 'react-native';
import { codegenNativeCommands, codegenNativeComponent } from 'react-native';

export interface NativeProps extends ViewProps {
	effect?: CodegenTypes.WithDefault<'blur' | 'glass', 'blur'>;
	blurType?: string;
	intensity?: CodegenTypes.WithDefault<CodegenTypes.Float, 100>;
	overlayColor?: ColorValue;
	reducedTransparencyFallbackColor?: ColorValue;
	enabled?: CodegenTypes.WithDefault<boolean, true>;
	blurMode?: CodegenTypes.WithDefault<'realtime' | 'static', 'realtime'>;
	blurRadius?: CodegenTypes.WithDefault<CodegenTypes.Float, 0>;
	downsampleFactor?: CodegenTypes.WithDefault<CodegenTypes.Float, 4>;
	saturation?: CodegenTypes.WithDefault<CodegenTypes.Float, 1.25>;
	blurTargetId?: string;
	glassStyle?: CodegenTypes.WithDefault<'regular' | 'clear', 'regular'>;
	interactive?: CodegenTypes.WithDefault<boolean, false>;
	tintColor?: ColorValue;
}

export interface NativeCommands {
	update: (viewRef: React.ElementRef<HostComponent<NativeProps>>) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
	supportedCommands: ['update'],
});

export default codegenNativeComponent<NativeProps>('SDCXBlurView') as HostComponent<NativeProps>;
