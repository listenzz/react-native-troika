import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
	pickMedia(options: CodegenTypes.UnsafeObject): Promise<CodegenTypes.UnsafeObject>;
	captureMedia(options: CodegenTypes.UnsafeObject): Promise<CodegenTypes.UnsafeObject>;
	saveToLibrary(options: CodegenTypes.UnsafeObject): Promise<CodegenTypes.UnsafeObject>;
	isCameraAvailable(): Promise<boolean>;
	clearCache(): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNMediaPicker');
