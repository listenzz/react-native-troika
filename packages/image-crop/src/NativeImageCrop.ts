import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeImageInfo = {
	width: CodegenTypes.Double;
	height: CodegenTypes.Double;
	orientation: CodegenTypes.Double;
	previewUri: string;
	previewWidth: CodegenTypes.Double;
	previewHeight: CodegenTypes.Double;
	isTempPreview: boolean;
};

export type NativeCropOptions = {
	left: CodegenTypes.Double;
	top: CodegenTypes.Double;
	width: CodegenTypes.Double;
	height: CodegenTypes.Double;
	rotation: CodegenTypes.Double;
	circular: boolean;
	format: string;
	quality: CodegenTypes.Double;
	maxOutputSize: CodegenTypes.Double;
};

export type NativeCropResult = {
	uri: string;
	width: CodegenTypes.Double;
	height: CodegenTypes.Double;
};

export interface Spec extends TurboModule {
	getImageInfo(uri: string, previewMaxSize: CodegenTypes.Double): Promise<NativeImageInfo>;
	cropImage(uri: string, options: NativeCropOptions): Promise<NativeCropResult>;
	cleanupTempFile(uri: string): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNImageCrop');
