import type { EventSubscription } from 'react-native';
import NativeFileSystem, {
	type NativeFileStat,
	type NativeTransferProgressEvent,
} from './NativeFileSystem';
import type {
	AppendFileOptions,
	ConcatFilesOptions,
	CopyMoveOptions,
	Directories,
	DownloadFileOptions,
	DownloadFileResult,
	FileEncoding,
	FileStat,
	FileSystemError,
	FileType,
	HashAlgorithm,
	MkdirOptions,
	StorageInfo,
	TransferProgressEvent,
	UnlinkOptions,
	UploadFileOptions,
	UploadFileResult,
	WriteFileOptions,
} from './types';

export type {
	AppendFileOptions,
	ConcatFilesOptions,
	CopyMoveOptions,
	Directories,
	DownloadFileOptions,
	DownloadFileResult,
	FileEncoding,
	FileStat,
	FileSystemError,
	FileSystemErrorCode,
	FileType,
	HashAlgorithm,
	MkdirOptions,
	StorageInfo,
	TransferDirection,
	TransferProgressEvent,
	UnlinkOptions,
	UploadFileOptions,
	UploadFileResult,
	UploadMode,
	WriteFileOptions,
} from './types';

let cachedDirs: Directories | null = null;
let taskSequence = 0;

const progressListeners = new Map<string, (event: TransferProgressEvent) => void>();
let progressSubscription: EventSubscription | null = null;

function ensureProgressSubscription(): void {
	if (progressSubscription != null) {
		return;
	}
	progressSubscription = NativeFileSystem.onTransferProgress(
		(event: NativeTransferProgressEvent) => {
			const listener = progressListeners.get(event.taskId);
			if (!listener) {
				return;
			}
			listener({
				taskId: event.taskId,
				direction: event.direction === 'upload' ? 'upload' : 'download',
				bytesTransferred: event.bytesTransferred,
				totalBytes: event.totalBytes,
				progress: event.progress,
			});
		},
	);
}

function releaseProgressSubscriptionIfIdle(): void {
	if (progressListeners.size === 0 && progressSubscription != null) {
		progressSubscription.remove();
		progressSubscription = null;
	}
}

function nextTaskId(prefix: 'dl' | 'ul'): string {
	taskSequence += 1;
	return `fs-${prefix}-${taskSequence}`;
}

function createCancelledError(message = 'Transfer cancelled'): FileSystemError {
	const error = new Error(message) as FileSystemError;
	error.code = 'ECANCELLED';
	error.name = 'AbortError';
	return error;
}

function normalizeFileType(value: string): FileType {
	if (value === 'file' || value === 'directory') {
		return value;
	}
	return 'other';
}

function normalizeStat(raw: NativeFileStat): FileStat {
	const type = normalizeFileType(raw.type);
	return {
		name: raw.name,
		path: raw.path,
		size: raw.size,
		mtime: raw.mtime,
		type,
		isFile: Boolean(raw.isFile),
		isDirectory: Boolean(raw.isDirectory),
	};
}

function normalizeHeaders(raw: unknown): Record<string, string> {
	const headers: Record<string, string> = {};
	if (raw && typeof raw === 'object') {
		for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
			if (typeof value === 'string') {
				headers[key.toLowerCase()] = value;
			} else if (value != null) {
				headers[key.toLowerCase()] = String(value);
			}
		}
	}
	return headers;
}

function normalizeDownloadResult(
	raw: Record<string, unknown>,
	fallbackPath = '',
): DownloadFileResult {
	return {
		statusCode: Number(raw.statusCode ?? 0),
		bytesWritten: Number(raw.bytesWritten ?? 0),
		contentLength: Number(raw.contentLength ?? -1),
		headers: normalizeHeaders(raw.headers),
		errorBody: typeof raw.errorBody === 'string' ? raw.errorBody : undefined,
		path: String(raw.path ?? fallbackPath),
	};
}

function normalizeUploadResult(raw: Record<string, unknown>): UploadFileResult {
	return {
		statusCode: Number(raw.statusCode ?? 0),
		headers: normalizeHeaders(raw.headers),
		body: typeof raw.body === 'string' ? raw.body : '',
		bytesSent: Number(raw.bytesSent ?? 0),
	};
}

function resolveDirectories(): Directories {
	if (cachedDirs == null) {
		const constants = NativeFileSystem.getConstants();
		cachedDirs = Object.freeze({
			document: constants.documentDir,
			cache: constants.cacheDir,
			temporary: constants.temporaryDir,
			library: constants.libraryDir,
			mainBundle: constants.mainBundleDir,
			externalDocument: constants.externalDocumentDir,
			externalCache: constants.externalCacheDir,
		});
	}
	return cachedDirs;
}

/**
 * Lazy-backed directory constants so importing the module never touches native eagerly.
 */
export const Dirs: Directories = {
	get document(): string {
		return resolveDirectories().document;
	},
	get cache(): string {
		return resolveDirectories().cache;
	},
	get temporary(): string {
		return resolveDirectories().temporary;
	},
	get library(): string {
		return resolveDirectories().library;
	},
	get mainBundle(): string {
		return resolveDirectories().mainBundle;
	},
	get externalDocument(): string {
		return resolveDirectories().externalDocument;
	},
	get externalCache(): string {
		return resolveDirectories().externalCache;
	},
};

export function joinPath(...segments: string[]): string {
	const cleaned: string[] = [];
	let leadingSlash = false;

	for (let i = 0; i < segments.length; i += 1) {
		const segment = segments[i];
		if (!segment) {
			continue;
		}
		if (cleaned.length === 0 && !leadingSlash && segment.startsWith('/')) {
			leadingSlash = true;
		}
		const trimmed = segment.replace(/^\/+|\/+$/g, '');
		if (trimmed.length > 0) {
			cleaned.push(trimmed);
		}
	}

	const joined = cleaned.join('/');
	return leadingSlash ? `/${joined}` : joined;
}

export function toFileUri(path: string): string {
	if (!path) {
		return '';
	}
	if (path.startsWith('file://') || path.startsWith('content://')) {
		return path;
	}
	const encoded = path
		.split('/')
		.map(segment => encodeURIComponent(segment))
		.join('/');
	return `file://${encoded}`;
}

export function stripFileUri(path: string): string {
	if (!path.startsWith('file://')) {
		return path;
	}
	let stripped = path.slice('file://'.length);
	if (stripped.startsWith('localhost/')) {
		stripped = stripped.slice('localhost'.length);
	}
	try {
		return decodeURIComponent(stripped);
	} catch {
		return stripped;
	}
}

export function isCancelledError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const err = error as FileSystemError;
	return err.code === 'ECANCELLED' || err.name === 'AbortError';
}

export function isTimeoutError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}
	return (error as FileSystemError).code === 'ETIMEOUT';
}

export function isNotFoundError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}
	return (error as FileSystemError).code === 'ENOENT';
}

export function exists(path: string): Promise<boolean> {
	return NativeFileSystem.exists(path);
}

export async function stat(path: string): Promise<FileStat> {
	const raw = await NativeFileSystem.stat(path);
	return normalizeStat(raw);
}

export async function readDir(path: string): Promise<FileStat[]> {
	const entries = await NativeFileSystem.readDir(path);
	return entries.map(normalizeStat);
}

export function mkdir(path: string, options?: MkdirOptions): Promise<void> {
	const recursive = options?.recursive ?? true;
	const excludeFromBackup = options?.excludeFromBackup ?? false;
	return NativeFileSystem.mkdir(path, recursive, excludeFromBackup);
}

export function unlink(path: string, options?: UnlinkOptions): Promise<void> {
	const recursive = options?.recursive ?? true;
	const ignoreNotFound = options?.ignoreNotFound ?? false;
	return NativeFileSystem.unlink(path, recursive, ignoreNotFound);
}

export function copyFile(
	source: string,
	destination: string,
	options?: CopyMoveOptions,
): Promise<void> {
	const overwrite = options?.overwrite ?? true;
	const createParentDirectories = options?.createParentDirectories ?? true;
	return NativeFileSystem.copyFile(source, destination, overwrite, createParentDirectories);
}

export function moveFile(
	source: string,
	destination: string,
	options?: CopyMoveOptions,
): Promise<void> {
	const overwrite = options?.overwrite ?? true;
	const createParentDirectories = options?.createParentDirectories ?? true;
	return NativeFileSystem.moveFile(source, destination, overwrite, createParentDirectories);
}

export function readFile(path: string, encoding: FileEncoding = 'utf8'): Promise<string> {
	return NativeFileSystem.readFile(path, encoding);
}

export function writeFile(
	path: string,
	contents: string,
	options?: WriteFileOptions | FileEncoding,
): Promise<void> {
	const resolved: WriteFileOptions =
		typeof options === 'string' ? { encoding: options } : options ?? {};
	const encoding = resolved.encoding ?? 'utf8';
	const atomic = resolved.atomic ?? true;
	const createParentDirectories = resolved.createParentDirectories ?? true;
	return NativeFileSystem.writeFile(path, contents, encoding, atomic, createParentDirectories);
}

export function appendFile(
	path: string,
	contents: string,
	options?: AppendFileOptions | FileEncoding,
): Promise<void> {
	const resolved: AppendFileOptions =
		typeof options === 'string' ? { encoding: options } : options ?? {};
	const encoding = resolved.encoding ?? 'utf8';
	const createParentDirectories = resolved.createParentDirectories ?? true;
	return NativeFileSystem.appendFile(path, contents, encoding, createParentDirectories);
}

export function concatFiles(
	sources: string[],
	destination: string,
	options?: ConcatFilesOptions,
): Promise<number> {
	const separator = options?.separator ?? '';
	const overwrite = options?.overwrite ?? true;
	const createParentDirectories = options?.createParentDirectories ?? true;
	return NativeFileSystem.concatFiles(
		sources,
		destination,
		separator,
		overwrite,
		createParentDirectories,
	);
}

export function hash(path: string, algorithm: HashAlgorithm): Promise<string> {
	return NativeFileSystem.hash(path, algorithm);
}

export function readAsset(assetPath: string, encoding: FileEncoding = 'base64'): Promise<string> {
	return NativeFileSystem.readAsset(assetPath, encoding);
}

export function getStorageInfo(): Promise<StorageInfo> {
	return NativeFileSystem.getStorageInfo();
}

export async function downloadFile(options: DownloadFileOptions): Promise<DownloadFileResult> {
	const { signal, onProgress } = options;
	if (signal?.aborted) {
		throw createCancelledError();
	}

	const taskId = nextTaskId('dl');
	if (onProgress) {
		progressListeners.set(taskId, onProgress);
		ensureProgressSubscription();
	}

	const onAbort = () => {
		NativeFileSystem.cancelTask(taskId);
	};
	signal?.addEventListener('abort', onAbort);

	try {
		const raw = (await NativeFileSystem.downloadFile(taskId, {
			url: options.url,
			destination: options.destination,
			method: options.method ?? 'GET',
			headers: options.headers ?? {},
			atomic: options.atomic ?? true,
			createParentDirectories: options.createParentDirectories ?? true,
			connectTimeoutMs: options.connectTimeoutMs ?? 15000,
			readTimeoutMs: options.readTimeoutMs ?? 30000,
			timeoutMs: options.timeoutMs ?? 0,
			progressIntervalMs: options.progressIntervalMs ?? 100,
			maxErrorBodyBytes: options.maxErrorBodyBytes ?? 16384,
			emitProgress: onProgress != null,
		})) as Record<string, unknown>;

		return normalizeDownloadResult(raw, options.destination);
	} finally {
		signal?.removeEventListener('abort', onAbort);
		if (onProgress) {
			progressListeners.delete(taskId);
			releaseProgressSubscriptionIfIdle();
		}
	}
}

export async function uploadFile(options: UploadFileOptions): Promise<UploadFileResult> {
	const { signal, onProgress } = options;
	if (signal?.aborted) {
		throw createCancelledError();
	}

	const mode = options.mode ?? 'binary';
	const taskId = nextTaskId('ul');
	if (onProgress) {
		progressListeners.set(taskId, onProgress);
		ensureProgressSubscription();
	}

	const onAbort = () => {
		NativeFileSystem.cancelTask(taskId);
	};
	signal?.addEventListener('abort', onAbort);

	try {
		const raw = (await NativeFileSystem.uploadFile(taskId, {
			url: options.url,
			filePath: options.filePath,
			method: options.method ?? (mode === 'multipart' ? 'POST' : 'PUT'),
			mode,
			headers: options.headers ?? {},
			fieldName: options.fieldName ?? 'file',
			fileName: options.fileName ?? '',
			mimeType: options.mimeType ?? 'application/octet-stream',
			fields: options.fields ?? {},
			connectTimeoutMs: options.connectTimeoutMs ?? 15000,
			readTimeoutMs: options.readTimeoutMs ?? 60000,
			timeoutMs: options.timeoutMs ?? 0,
			progressIntervalMs: options.progressIntervalMs ?? 100,
			maxResponseBodyBytes: options.maxResponseBodyBytes ?? 65536,
			emitProgress: onProgress != null,
		})) as Record<string, unknown>;

		return normalizeUploadResult(raw);
	} finally {
		signal?.removeEventListener('abort', onAbort);
		if (onProgress) {
			progressListeners.delete(taskId);
			releaseProgressSubscriptionIfIdle();
		}
	}
}

export const FileSystem = {
	Dirs,
	joinPath,
	toFileUri,
	stripFileUri,
	isCancelledError,
	isTimeoutError,
	isNotFoundError,
	exists,
	stat,
	readDir,
	mkdir,
	unlink,
	copyFile,
	moveFile,
	readFile,
	writeFile,
	appendFile,
	concatFiles,
	hash,
	readAsset,
	getStorageInfo,
	downloadFile,
	uploadFile,
};

export default FileSystem;
