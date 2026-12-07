import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeShareResult = {
	action: string;
	activityType?: string;
};

export interface Spec extends TurboModule {
	share(options: CodegenTypes.UnsafeObject): Promise<NativeShareResult>;
	previewFile(options: CodegenTypes.UnsafeObject): Promise<void>;
	openWith(options: CodegenTypes.UnsafeObject): Promise<NativeShareResult>;
	canPreviewFile(path: string, mimeType: string): Promise<boolean>;
	clearCache(): Promise<void>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNShare');
