import type { CodegenTypes, TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export type NativeFileStat = {
	name: string;
	path: string;
	size: CodegenTypes.Double;
	mtime: CodegenTypes.Double;
	type: string;
	isFile: boolean;
	isDirectory: boolean;
};

export type NativeStorageInfo = {
	freeBytes: CodegenTypes.Double;
	totalBytes: CodegenTypes.Double;
};

export type NativeTransferProgressEvent = {
	taskId: string;
	direction: string;
	bytesTransferred: CodegenTypes.Double;
	totalBytes: CodegenTypes.Double;
	progress: CodegenTypes.Double;
};

export type NativeBackgroundTransferEvent = {
	type: string;
	task: CodegenTypes.UnsafeObject;
};

export interface Spec extends TurboModule {
	getConstants(): {
		documentDir: string;
		cacheDir: string;
		temporaryDir: string;
		libraryDir: string;
		mainBundleDir: string;
		externalDocumentDir: string;
		externalCacheDir: string;
	};

	exists(path: string): Promise<boolean>;
	stat(path: string): Promise<NativeFileStat>;
	readDir(path: string): Promise<NativeFileStat[]>;
	mkdir(path: string, recursive: boolean, excludeFromBackup: boolean): Promise<void>;
	unlink(path: string, recursive: boolean, ignoreNotFound: boolean): Promise<void>;
	copyFile(
		source: string,
		destination: string,
		overwrite: boolean,
		createParentDirectories: boolean,
	): Promise<void>;
	moveFile(
		source: string,
		destination: string,
		overwrite: boolean,
		createParentDirectories: boolean,
	): Promise<void>;
	readFile(path: string, encoding: string): Promise<string>;
	writeFile(
		path: string,
		contents: string,
		encoding: string,
		atomic: boolean,
		createParentDirectories: boolean,
	): Promise<void>;
	appendFile(
		path: string,
		contents: string,
		encoding: string,
		createParentDirectories: boolean,
	): Promise<void>;
	concatFiles(
		sources: string[],
		destination: string,
		separator: string,
		overwrite: boolean,
		createParentDirectories: boolean,
	): Promise<CodegenTypes.Double>;
	hash(path: string, algorithm: string): Promise<string>;
	readAsset(assetPath: string, encoding: string): Promise<string>;
	getStorageInfo(): Promise<NativeStorageInfo>;

	downloadFile(
		taskId: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;
	uploadFile(
		taskId: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;
	cancelTask(taskId: string): void;

	startBackgroundDownload(
		taskId: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;
	startBackgroundUpload(
		taskId: string,
		options: CodegenTypes.UnsafeObject,
	): Promise<CodegenTypes.UnsafeObject>;
	getBackgroundTasks(): Promise<CodegenTypes.UnsafeObject[]>;
	getBackgroundTask(taskId: string): Promise<CodegenTypes.UnsafeObject | null>;
	pauseBackgroundTask(taskId: string): Promise<CodegenTypes.UnsafeObject>;
	resumeBackgroundTask(taskId: string): Promise<CodegenTypes.UnsafeObject>;
	cancelBackgroundTask(taskId: string): Promise<void>;
	removeBackgroundTask(taskId: string): Promise<void>;
	clearFinishedBackgroundTasks(): Promise<void>;

	readonly onTransferProgress: CodegenTypes.EventEmitter<NativeTransferProgressEvent>;
	readonly onBackgroundTransferEvent: CodegenTypes.EventEmitter<NativeBackgroundTransferEvent>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('RNFileSystem');
