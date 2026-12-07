import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeArchiveProgressEvent = {
	taskId: string;
	operation: string;
	currentEntry: string;
	processedEntries: CodegenTypes.Double;
	totalEntries: CodegenTypes.Double;
	processedBytes: CodegenTypes.Double;
	totalBytes: CodegenTypes.Double;
	progress: CodegenTypes.Double;
};

export type NativeArchiveEntry = {
	path: string;
	type: string;
	size: CodegenTypes.Double;
	compressedSize: CodegenTypes.Double;
	mtime: CodegenTypes.Double;
	isFile: boolean;
	isDirectory: boolean;
};

export interface Spec extends TurboModule {
	detectFormat(path: string): Promise<string>;
	listEntries(
		taskId: string,
		source: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<NativeArchiveEntry[]>;

	createArchive(
		taskId: string,
		format: string,
		sources: string[],
		destination: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;

	extract(
		taskId: string,
		source: string,
		destination: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;

	gzip(
		taskId: string,
		source: string,
		destination: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;

	gunzip(
		taskId: string,
		source: string,
		destination: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;

	cancelTask(taskId: string): void;

	readonly onArchiveProgress: CodegenTypes.EventEmitter<NativeArchiveProgressEvent>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNArchive');
