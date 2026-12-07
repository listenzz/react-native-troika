import type { EventSubscription } from 'react-native';
import NativeFileSystem, {
	type NativeBackgroundTransferEvent,
	type NativeFileStat,
	type NativeTransferProgressEvent,
} from './NativeFileSystem';
import type {
	AppendFileOptions,
	BackgroundDownloadOptions,
	BackgroundTransferEvent,
	BackgroundTransferEventType,
	BackgroundTransferNotificationOptions,
	BackgroundTransferState,
	BackgroundTransferTaskInfo,
	BackgroundUploadOptions,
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
	TransferDirection,
	TransferProgressEvent,
	UnlinkOptions,
	UploadFileOptions,
	UploadFileResult,
	WaitForBackgroundTaskOptions,
	WriteFileOptions,
} from './types';

export type {
	AppendFileOptions,
	BackgroundDownloadOptions,
	BackgroundTransferEvent,
	BackgroundTransferEventType,
	BackgroundTransferNotificationOptions,
	BackgroundTransferState,
	BackgroundTransferTaskInfo,
	BackgroundUploadOptions,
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
	WaitForBackgroundTaskOptions,
	WriteFileOptions,
} from './types';

let cachedDirs: Directories | null = null;
let taskSequence = 0;

const progressListeners = new Map<string, (event: TransferProgressEvent) => void>();
let progressSubscription: EventSubscription | null = null;

type BackgroundListener = (event: BackgroundTransferEvent) => void;
const publicBackgroundListeners = new Set<BackgroundListener>();
const taskBackgroundListeners = new Map<string, Set<BackgroundListener>>();
let backgroundSubscription: EventSubscription | null = null;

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

function ensureBackgroundSubscription(): void {
	if (backgroundSubscription != null) {
		return;
	}
	backgroundSubscription = NativeFileSystem.onBackgroundTransferEvent(
		(rawEvent: NativeBackgroundTransferEvent) => {
			if (publicBackgroundListeners.size === 0 && taskBackgroundListeners.size === 0) {
				return;
			}
			const rawTask = (rawEvent.task ?? {}) as Record<string, unknown>;
			const isEphemeral = Boolean(rawTask.ephemeral);
			const event: BackgroundTransferEvent = {
				type: normalizeBackgroundEventType(rawEvent.type),
				task: normalizeBackgroundTask(rawTask),
			};

			const scoped = taskBackgroundListeners.get(event.task.id);
			if (scoped && scoped.size > 0) {
				for (const listener of Array.from(scoped)) {
					try {
						listener(event);
					} catch {
						// Isolate subscriber errors so remaining listeners still receive events.
					}
				}
			}

			if (!isEphemeral && publicBackgroundListeners.size > 0) {
				for (const listener of Array.from(publicBackgroundListeners)) {
					try {
						listener(event);
					} catch {
						// Isolate subscriber errors so remaining listeners still receive events.
					}
				}
			}
		},
	);
}

function releaseBackgroundSubscriptionIfIdle(): void {
	if (
		publicBackgroundListeners.size === 0 &&
		taskBackgroundListeners.size === 0 &&
		backgroundSubscription != null
	) {
		backgroundSubscription.remove();
		backgroundSubscription = null;
	}
}

function addTaskBackgroundListener(taskId: string, listener: BackgroundListener): EventSubscription {
	let set = taskBackgroundListeners.get(taskId);
	if (!set) {
		set = new Set<BackgroundListener>();
		taskBackgroundListeners.set(taskId, set);
	}
	set.add(listener);
	ensureBackgroundSubscription();
	return {
		remove: () => {
			const current = taskBackgroundListeners.get(taskId);
			if (current) {
				current.delete(listener);
				if (current.size === 0) {
					taskBackgroundListeners.delete(taskId);
				}
			}
			releaseBackgroundSubscriptionIfIdle();
		},
	};
}

function nextTaskId(prefix: 'dl' | 'ul'): string {
	taskSequence += 1;
	return `fs-${prefix}-${taskSequence}`;
}

function nextBackgroundTaskId(prefix: 'bg-dl' | 'bg-ul'): string {
	taskSequence += 1;
	return `fs-${prefix}-${Date.now()}-${taskSequence}`;
}

function createFileSystemError(code: string, message: string): FileSystemError {
	const error = new Error(message) as FileSystemError;
	error.code = code;
	return error;
}

function createCancelledError(message = 'Transfer cancelled'): FileSystemError {
	const error = createFileSystemError('ECANCELLED', message);
	error.name = 'AbortError';
	return error;
}

function createTimeoutError(message = 'Transfer timed out'): FileSystemError {
	return createFileSystemError('ETIMEOUT', message);
}

function normalizeFileType(value: string): FileType {
	if (value === 'file' || value === 'directory') {
		return value;
	}
	return 'other';
}

function normalizeDirection(value: unknown): TransferDirection {
	return value === 'upload' ? 'upload' : 'download';
}

function normalizeBackgroundState(value: unknown): BackgroundTransferState {
	switch (value) {
		case 'pending':
		case 'running':
		case 'paused':
		case 'completed':
		case 'failed':
		case 'cancelled':
			return value;
		default:
			return 'failed';
	}
}

function normalizeBackgroundEventType(value: unknown): BackgroundTransferEventType {
	switch (value) {
		case 'state':
		case 'progress':
		case 'complete':
		case 'error':
		case 'cancelled':
			return value;
		default:
			return 'state';
	}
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

function normalizeStringRecord(raw: unknown): Record<string, string> {
	const out: Record<string, string> = {};
	if (raw && typeof raw === 'object') {
		for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
			if (value != null) {
				out[key] = String(value);
			}
		}
	}
	return out;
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

function normalizeBackgroundTask(raw: Record<string, unknown>): BackgroundTransferTaskInfo {
	const direction = normalizeDirection(raw.direction);
	const destination = typeof raw.destination === 'string' ? raw.destination : undefined;
	const filePath = typeof raw.filePath === 'string' ? raw.filePath : undefined;

	const rawDownloadResult =
		raw.downloadResult && typeof raw.downloadResult === 'object'
			? normalizeDownloadResult(raw.downloadResult as Record<string, unknown>, destination ?? '')
			: undefined;
	const rawUploadResult =
		raw.uploadResult && typeof raw.uploadResult === 'object'
			? normalizeUploadResult(raw.uploadResult as Record<string, unknown>)
			: undefined;

	return {
		id: String(raw.id ?? ''),
		direction,
		state: normalizeBackgroundState(raw.state),
		url: String(raw.url ?? ''),
		method: String(raw.method ?? (direction === 'upload' ? 'PUT' : 'GET')),
		destination,
		filePath,
		bytesTransferred: Number(raw.bytesTransferred ?? 0),
		totalBytes: Number(raw.totalBytes ?? -1),
		progress: Number(raw.progress ?? -1),
		canPause: Boolean(raw.canPause),
		canResume: Boolean(raw.canResume),
		metadata: normalizeStringRecord(raw.metadata),
		createdAt: Number(raw.createdAt ?? 0),
		updatedAt: Number(raw.updatedAt ?? 0),
		downloadResult: rawDownloadResult,
		uploadResult: rawUploadResult,
		errorCode: typeof raw.errorCode === 'string' ? raw.errorCode : undefined,
		errorMessage: typeof raw.errorMessage === 'string' ? raw.errorMessage : undefined,
	};
}

function serializeNotificationOptions(
	notification?: BackgroundTransferNotificationOptions,
): Record<string, string> | undefined {
	if (!notification) {
		return undefined;
	}
	const out: Record<string, string> = {};
	if (notification.title != null) {
		out.title = notification.title;
	}
	if (notification.text != null) {
		out.text = notification.text;
	}
	if (notification.channelId != null) {
		out.channelId = notification.channelId;
	}
	if (notification.channelName != null) {
		out.channelName = notification.channelName;
	}
	return out;
}

function buildBackgroundDownloadPayload(
	options: BackgroundDownloadOptions,
	ephemeral: boolean,
): Record<string, unknown> {
	const payload: Record<string, unknown> = {
		url: options.url,
		destination: options.destination,
		method: options.method ?? 'GET',
		headers: options.headers ?? {},
		atomic: options.atomic ?? true,
		createParentDirectories: options.createParentDirectories ?? true,
		progressIntervalMs: options.progressIntervalMs ?? 100,
		maxErrorBodyBytes: options.maxErrorBodyBytes ?? 16384,
		allowsCellular: options.allowsCellular ?? true,
		discretionary: options.discretionary ?? false,
		metadata: options.metadata ?? {},
		ephemeral,
	};
	const notification = serializeNotificationOptions(options.notification);
	if (notification) {
		payload.notification = notification;
	}
	return payload;
}

function buildBackgroundUploadPayload(
	options: BackgroundUploadOptions,
	ephemeral: boolean,
): Record<string, unknown> {
	const mode = options.mode ?? 'binary';
	const payload: Record<string, unknown> = {
		url: options.url,
		filePath: options.filePath,
		method: options.method ?? (mode === 'multipart' ? 'POST' : 'PUT'),
		mode,
		headers: options.headers ?? {},
		fieldName: options.fieldName ?? 'file',
		fileName: options.fileName ?? '',
		mimeType: options.mimeType ?? 'application/octet-stream',
		fields: options.fields ?? {},
		progressIntervalMs: options.progressIntervalMs ?? 100,
		maxResponseBodyBytes: options.maxResponseBodyBytes ?? 65536,
		allowsCellular: options.allowsCellular ?? true,
		discretionary: options.discretionary ?? false,
		metadata: options.metadata ?? {},
		ephemeral,
	};
	const notification = serializeNotificationOptions(options.notification);
	if (notification) {
		payload.notification = notification;
	}
	return payload;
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

// ============================================================================
// Persistent Background Transfer API
// ============================================================================

export function addBackgroundTransferListener(
	listener: (event: BackgroundTransferEvent) => void,
): EventSubscription {
	publicBackgroundListeners.add(listener);
	ensureBackgroundSubscription();
	return {
		remove: () => {
			publicBackgroundListeners.delete(listener);
			releaseBackgroundSubscriptionIfIdle();
		},
	};
}

export async function startBackgroundDownload(
	options: BackgroundDownloadOptions,
): Promise<BackgroundTransferTaskInfo> {
	const taskId = options.id?.trim() || nextBackgroundTaskId('bg-dl');
	const raw = (await NativeFileSystem.startBackgroundDownload(
		taskId,
		buildBackgroundDownloadPayload(options, false),
	)) as Record<string, unknown>;
	return normalizeBackgroundTask(raw);
}

export async function startBackgroundUpload(
	options: BackgroundUploadOptions,
): Promise<BackgroundTransferTaskInfo> {
	const taskId = options.id?.trim() || nextBackgroundTaskId('bg-ul');
	const raw = (await NativeFileSystem.startBackgroundUpload(
		taskId,
		buildBackgroundUploadPayload(options, false),
	)) as Record<string, unknown>;
	return normalizeBackgroundTask(raw);
}

export async function getBackgroundTasks(): Promise<BackgroundTransferTaskInfo[]> {
	const rawList = await NativeFileSystem.getBackgroundTasks();
	if (!Array.isArray(rawList)) {
		return [];
	}
	return rawList.map(item => normalizeBackgroundTask(item as Record<string, unknown>));
}

export async function getBackgroundTask(
	taskId: string,
): Promise<BackgroundTransferTaskInfo | null> {
	const raw = await NativeFileSystem.getBackgroundTask(taskId);
	if (!raw || typeof raw !== 'object') {
		return null;
	}
	return normalizeBackgroundTask(raw as Record<string, unknown>);
}

export async function pauseBackgroundTask(taskId: string): Promise<BackgroundTransferTaskInfo> {
	const raw = (await NativeFileSystem.pauseBackgroundTask(taskId)) as Record<string, unknown>;
	return normalizeBackgroundTask(raw);
}

export async function resumeBackgroundTask(taskId: string): Promise<BackgroundTransferTaskInfo> {
	const raw = (await NativeFileSystem.resumeBackgroundTask(taskId)) as Record<string, unknown>;
	return normalizeBackgroundTask(raw);
}

export function cancelBackgroundTask(taskId: string): Promise<void> {
	return NativeFileSystem.cancelBackgroundTask(taskId);
}

export function removeBackgroundTask(taskId: string): Promise<void> {
	return NativeFileSystem.removeBackgroundTask(taskId);
}

export function clearFinishedBackgroundTasks(): Promise<void> {
	return NativeFileSystem.clearFinishedBackgroundTasks();
}

interface ObserveBackgroundTaskOptions {
	taskId: string;
	signal?: AbortSignal;
	onProgress?: (event: TransferProgressEvent) => void;
	timeoutMs?: number;
	abortMessage: string;
	timeoutMessage?: string;
	removeOnSettle: boolean;
	init: () => Promise<BackgroundTransferTaskInfo | null>;
}

function observeBackgroundTask(
	options: ObserveBackgroundTaskOptions,
): Promise<BackgroundTransferTaskInfo> {
	const {
		taskId,
		signal,
		onProgress,
		timeoutMs = 0,
		abortMessage,
		timeoutMessage = 'Transfer timed out',
		removeOnSettle,
		init,
	} = options;

	if (signal?.aborted) {
		return Promise.reject(createCancelledError(abortMessage));
	}

	return new Promise<BackgroundTransferTaskInfo>((resolve, reject) => {
		let settled = false;
		let initialized = false;
		let subscription: EventSubscription | null = null;
		let timer: ReturnType<typeof setTimeout> | null = null;

		const cleanup = (removeRecord: boolean) => {
			if (subscription != null) {
				subscription.remove();
				subscription = null;
			}
			if (timer != null) {
				clearTimeout(timer);
				timer = null;
			}
			signal?.removeEventListener('abort', onAbort);
			if (removeRecord && initialized) {
				NativeFileSystem.removeBackgroundTask(taskId).catch(() => {});
			}
		};

		const settleResolve = (task: BackgroundTransferTaskInfo) => {
			if (settled) {
				return;
			}
			settled = true;
			cleanup(removeOnSettle);
			resolve(task);
		};

		const settleReject = (error: Error, removeRecord = removeOnSettle) => {
			if (settled) {
				return;
			}
			settled = true;
			cleanup(removeRecord);
			reject(error);
		};

		const handleSnapshot = (
			task: BackgroundTransferTaskInfo,
			eventType?: BackgroundTransferEventType,
		) => {
			if (
				onProgress &&
				(eventType === 'progress' || (eventType === 'complete' && task.progress >= 0))
			) {
				try {
					onProgress({
						taskId: task.id,
						direction: task.direction,
						bytesTransferred: task.bytesTransferred,
						totalBytes: task.totalBytes,
						progress: task.progress,
					});
				} catch {
					// Never let a user progress callback error prevent settling the task promise.
				}
			}
			if (task.state === 'completed') {
				settleResolve(task);
			} else if (task.state === 'failed') {
				settleReject(
					createFileSystemError(
						task.errorCode ?? 'EIO',
						task.errorMessage ?? 'Background transfer failed',
					),
				);
			} else if (task.state === 'cancelled') {
				settleReject(createCancelledError(task.errorMessage ?? 'Transfer cancelled'));
			}
		};

		const onAbort = () => {
			settleReject(createCancelledError(abortMessage), removeOnSettle);
		};

		subscription = addTaskBackgroundListener(taskId, event => {
			handleSnapshot(event.task, event.type);
		});
		signal?.addEventListener('abort', onAbort);

		if (timeoutMs > 0) {
			timer = setTimeout(() => {
				settleReject(createTimeoutError(timeoutMessage), removeOnSettle);
			}, timeoutMs);
		}

		init().then(
			task => {
				initialized = true;
				if (settled) {
					if (removeOnSettle && task != null) {
						NativeFileSystem.removeBackgroundTask(taskId).catch(() => {});
					}
					return;
				}
				if (task == null) {
					settleReject(
						createFileSystemError('ENOENT', `Background task not found: ${taskId}`),
						false,
					);
					return;
				}
				handleSnapshot(task, task.state === 'completed' ? 'complete' : undefined);
			},
			err => {
				settleReject(err instanceof Error ? err : new Error(String(err)), false);
			},
		);
	});
}

export function waitForBackgroundTask(
	taskId: string,
	options?: WaitForBackgroundTaskOptions,
): Promise<BackgroundTransferTaskInfo> {
	return observeBackgroundTask({
		taskId,
		signal: options?.signal,
		onProgress: options?.onProgress,
		abortMessage: 'Stopped waiting for background task',
		removeOnSettle: false,
		init: () => getBackgroundTask(taskId),
	});
}

// ============================================================================
// One-Shot Download & Upload (Foreground or Background)
// ============================================================================

export async function downloadFile(options: DownloadFileOptions): Promise<DownloadFileResult> {
	if (options.background) {
		const taskId = nextBackgroundTaskId('bg-dl');
		const task = await observeBackgroundTask({
			taskId,
			signal: options.signal,
			onProgress: options.onProgress,
			timeoutMs: options.timeoutMs,
			abortMessage: 'Transfer cancelled',
			timeoutMessage: `Download timed out after ${options.timeoutMs ?? 0}ms`,
			removeOnSettle: true,
			init: async () => {
				const raw = (await NativeFileSystem.startBackgroundDownload(
					taskId,
					buildBackgroundDownloadPayload(
						{
							id: taskId,
							url: options.url,
							destination: options.destination,
							method: options.method,
							headers: options.headers,
							atomic: options.atomic,
							createParentDirectories: options.createParentDirectories,
							progressIntervalMs: options.progressIntervalMs,
							maxErrorBodyBytes: options.maxErrorBodyBytes,
							allowsCellular: options.allowsCellular,
							discretionary: options.discretionary,
							notification: options.notification,
						},
						true,
					),
				)) as Record<string, unknown>;
				return normalizeBackgroundTask(raw);
			},
		});
		return (
			task.downloadResult ?? {
				statusCode: 0,
				bytesWritten: task.bytesTransferred,
				contentLength: task.totalBytes,
				headers: {},
				path: task.destination ?? options.destination,
			}
		);
	}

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
	if (options.background) {
		const taskId = nextBackgroundTaskId('bg-ul');
		const task = await observeBackgroundTask({
			taskId,
			signal: options.signal,
			onProgress: options.onProgress,
			timeoutMs: options.timeoutMs,
			abortMessage: 'Transfer cancelled',
			timeoutMessage: `Upload timed out after ${options.timeoutMs ?? 0}ms`,
			removeOnSettle: true,
			init: async () => {
				const raw = (await NativeFileSystem.startBackgroundUpload(
					taskId,
					buildBackgroundUploadPayload(
						{
							id: taskId,
							url: options.url,
							filePath: options.filePath,
							method: options.method,
							mode: options.mode,
							headers: options.headers,
							fieldName: options.fieldName,
							fileName: options.fileName,
							mimeType: options.mimeType,
							fields: options.fields,
							progressIntervalMs: options.progressIntervalMs,
							maxResponseBodyBytes: options.maxResponseBodyBytes,
							allowsCellular: options.allowsCellular,
							discretionary: options.discretionary,
							notification: options.notification,
						},
						true,
					),
				)) as Record<string, unknown>;
				return normalizeBackgroundTask(raw);
			},
		});
		return (
			task.uploadResult ?? {
				statusCode: 0,
				headers: {},
				body: '',
				bytesSent: task.bytesTransferred,
			}
		);
	}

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
	startBackgroundDownload,
	startBackgroundUpload,
	getBackgroundTasks,
	getBackgroundTask,
	pauseBackgroundTask,
	resumeBackgroundTask,
	cancelBackgroundTask,
	removeBackgroundTask,
	clearFinishedBackgroundTasks,
	addBackgroundTransferListener,
	waitForBackgroundTask,
};

export default FileSystem;
