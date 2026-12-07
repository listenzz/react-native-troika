export type FileEncoding = 'utf8' | 'base64';

export type HashAlgorithm = 'md5' | 'sha1' | 'sha256' | 'sha512';

export type FileType = 'file' | 'directory' | 'other';

export type FileSystemErrorCode =
	| 'ENOENT'
	| 'EEXIST'
	| 'EISDIR'
	| 'ENOTDIR'
	| 'EINVAL'
	| 'EENCODING'
	| 'ECANCELLED'
	| 'ETIMEOUT'
	| 'ENETWORK'
	| 'EIO';

export interface FileSystemError extends Error {
	code?: FileSystemErrorCode | string;
}

export interface Directories {
	/** App private documents directory (iOS: Documents, Android: filesDir). */
	readonly document: string;
	/** App cache directory (iOS: Library/Caches, Android: cacheDir). */
	readonly cache: string;
	/** App temporary directory (iOS: tmp, Android: cacheDir/tmp). */
	readonly temporary: string;
	/** App library/support directory (iOS: Library, Android: filesDir). */
	readonly library: string;
	/** iOS main bundle directory; empty string on Android (use readAsset). */
	readonly mainBundle: string;
	/** Android app-specific external files directory; empty string on iOS or when unmounted. */
	readonly externalDocument: string;
	/** Android app-specific external cache directory; empty string on iOS or when unmounted. */
	readonly externalCache: string;
}

export interface FileStat {
	/** Entry basename. */
	name: string;
	/** Normalized absolute path without trailing slash (except "/"). */
	path: string;
	/** File size in bytes (0 for directories). */
	size: number;
	/** Last modification timestamp in Unix milliseconds. */
	mtime: number;
	/** Entry kind. */
	type: FileType;
	isFile: boolean;
	isDirectory: boolean;
}

export interface StorageInfo {
	/** Available bytes for app storage. */
	freeBytes: number;
	/** Total volume bytes. */
	totalBytes: number;
}

export interface MkdirOptions {
	/** Create intermediate directories as needed. Default: true. */
	recursive?: boolean;
	/** Mark directory as excluded from iCloud/iTunes backup (iOS only). Default: false. */
	excludeFromBackup?: boolean;
}

export interface UnlinkOptions {
	/** Delete directories recursively. Default: true. */
	recursive?: boolean;
	/** Resolve silently when target path does not exist. Default: false. */
	ignoreNotFound?: boolean;
}

export interface CopyMoveOptions {
	/** Overwrite destination if it already exists. Default: true. */
	overwrite?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
}

export interface WriteFileOptions {
	/** Content encoding. Default: 'utf8'. */
	encoding?: FileEncoding;
	/** Write to sibling temporary file then atomically replace target. Default: true. */
	atomic?: boolean;
	/** Create parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
}

export interface AppendFileOptions {
	/** Content encoding. Default: 'utf8'. */
	encoding?: FileEncoding;
	/** Create parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
}

export interface ConcatFilesOptions {
	/** Optional UTF-8 separator written between concatenated source files. */
	separator?: string;
	/** Overwrite destination if it already exists. Default: true. */
	overwrite?: boolean;
	/** Create parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
}

export type TransferDirection = 'download' | 'upload';

export type BackgroundTransferState =
	| 'pending'
	| 'running'
	| 'paused'
	| 'completed'
	| 'failed'
	| 'cancelled';

export type BackgroundTransferEventType =
	| 'state'
	| 'progress'
	| 'complete'
	| 'error'
	| 'cancelled';

export interface BackgroundTransferNotificationOptions {
	/** Notification title shown on Android foreground service. */
	title?: string;
	/** Notification body text shown on Android foreground service. */
	text?: string;
	/** Notification channel ID on Android 8+. Default: 'sdcx_file_system_transfer'. */
	channelId?: string;
	/** Notification channel display name on Android 8+. Default: 'Background Transfers'. */
	channelName?: string;
}

export interface TransferProgressEvent {
	/** Unique transfer task identifier. */
	taskId: string;
	/** Transfer direction. */
	direction: TransferDirection;
	/** Bytes transferred so far. */
	bytesTransferred: number;
	/** Expected total bytes, or -1 if unknown. */
	totalBytes: number;
	/** Normalized progress in [0, 1], or -1 when totalBytes is unknown. */
	progress: number;
}

export interface DownloadFileOptions {
	/** Remote HTTP(S) URL. */
	url: string;
	/** Target local file path (plain path or file:// URI). */
	destination: string;
	/** HTTP method. Default: 'GET'. */
	method?: string;
	/** Optional request headers. */
	headers?: Record<string, string>;
	/**
	 * Download to a sibling temp file and atomically replace destination only on 2xx.
	 * Temp file is automatically deleted on non-2xx, error, timeout, or cancel.
	 * Default: true.
	 */
	atomic?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
	/** Connect timeout in milliseconds (foreground mode only). Default: 15000. */
	connectTimeoutMs?: number;
	/** Read/inactivity timeout in milliseconds (foreground mode only). Default: 30000. */
	readTimeoutMs?: number;
	/** Total wall-clock timeout in milliseconds (0 disables total timeout). Default: 0. */
	timeoutMs?: number;
	/** Minimum interval in milliseconds between progress callbacks. Default: 100. */
	progressIntervalMs?: number;
	/**
	 * Maximum bytes of response body captured as UTF-8 `errorBody` on non-2xx responses.
	 * Set to 0 to skip capturing error body. Default: 16384.
	 */
	maxErrorBodyBytes?: number;
	/**
	 * Execute transfer using the native background transfer engine so it continues
	 * when the app is backgrounded or the screen locks.
	 * Ephemeral one-shot tasks are isolated from `getBackgroundTasks()` and `addBackgroundTransferListener()`.
	 * For persistent recovery across app restarts and pause/resume, use `startBackgroundDownload`.
	 * Default: false.
	 */
	background?: boolean;
	/**
	 * Allow transfer over cellular / metered networks (used when `background: true`).
	 * Default: true.
	 */
	allowsCellular?: boolean;
	/**
	 * iOS only: allow the system to defer transfer for optimal power/network conditions
	 * (used when `background: true`). Default: false.
	 */
	discretionary?: boolean;
	/** Optional Android foreground service notification customization (used when `background: true`). */
	notification?: BackgroundTransferNotificationOptions;
	/** Optional AbortSignal for cooperative cancellation. */
	signal?: AbortSignal;
	/** Optional transfer progress callback. */
	onProgress?: (event: TransferProgressEvent) => void;
}

export interface DownloadFileResult {
	/** HTTP status code. */
	statusCode: number;
	/** Total bytes written to destination (0 on non-2xx). */
	bytesWritten: number;
	/** Content-Length reported by server, or -1 if unknown. */
	contentLength: number;
	/** Response headers with lowercase keys. */
	headers: Record<string, string>;
	/** Captured response body (up to maxErrorBodyBytes) when statusCode is non-2xx. */
	errorBody?: string;
	/** Normalized destination path. */
	path: string;
}

export type UploadMode = 'binary' | 'multipart';

export interface UploadFileOptions {
	/** Remote HTTP(S) URL. */
	url: string;
	/** Local file path (or content:// URI on Android). */
	filePath: string;
	/** HTTP method. Default: 'PUT' for binary mode, 'POST' for multipart mode. */
	method?: string;
	/**
	 * 'binary': streams raw file bytes as request body (ideal for S3 presigned PUT).
	 * 'multipart': streams multipart/form-data body with optional fields.
	 * Default: 'binary'.
	 */
	mode?: UploadMode;
	/** Optional request headers. */
	headers?: Record<string, string>;
	/** Multipart form field name (multipart mode only). Default: 'file'. */
	fieldName?: string;
	/** Multipart uploaded filename (multipart mode only). Defaults to source basename. */
	fileName?: string;
	/** Content-Type of uploaded file. Default: 'application/octet-stream'. */
	mimeType?: string;
	/** Extra form fields (multipart mode only). */
	fields?: Record<string, string>;
	/** Connect timeout in milliseconds (foreground mode only). Default: 15000. */
	connectTimeoutMs?: number;
	/** Read/write timeout in milliseconds (foreground mode only). Default: 60000. */
	readTimeoutMs?: number;
	/** Total wall-clock timeout in milliseconds (0 disables total timeout). Default: 0. */
	timeoutMs?: number;
	/** Minimum interval in milliseconds between progress callbacks. Default: 100. */
	progressIntervalMs?: number;
	/** Maximum bytes of response body captured as UTF-8 string. Default: 65536. */
	maxResponseBodyBytes?: number;
	/**
	 * Execute transfer using the native background transfer engine so it continues
	 * when the app is backgrounded or the screen locks.
	 * Ephemeral one-shot tasks are isolated from `getBackgroundTasks()` and `addBackgroundTransferListener()`.
	 * For persistent recovery across app restarts, use `startBackgroundUpload`.
	 * Default: false.
	 */
	background?: boolean;
	/**
	 * Allow transfer over cellular / metered networks (used when `background: true`).
	 * Default: true.
	 */
	allowsCellular?: boolean;
	/**
	 * iOS only: allow the system to defer transfer for optimal power/network conditions
	 * (used when `background: true`). Default: false.
	 */
	discretionary?: boolean;
	/** Optional Android foreground service notification customization (used when `background: true`). */
	notification?: BackgroundTransferNotificationOptions;
	/** Optional AbortSignal for cooperative cancellation. */
	signal?: AbortSignal;
	/** Optional transfer progress callback. */
	onProgress?: (event: TransferProgressEvent) => void;
}

export interface UploadFileResult {
	/** HTTP status code. */
	statusCode: number;
	/** Response headers with lowercase keys. */
	headers: Record<string, string>;
	/** Captured response body (up to maxResponseBodyBytes). */
	body: string;
	/** Total bytes sent. */
	bytesSent: number;
}

export interface BackgroundDownloadOptions {
	/**
	 * Optional stable task identifier. If omitted, a unique ID is generated.
	 * Rejects with `EEXIST` if an active (pending/running/paused) task with the same ID already exists.
	 */
	id?: string;
	/** Remote HTTP(S) URL. */
	url: string;
	/** Target local file path (plain path or file:// URI). */
	destination: string;
	/** HTTP method. Default: 'GET'. */
	method?: string;
	/** Optional request headers. */
	headers?: Record<string, string>;
	/**
	 * Download to a temp file and atomically replace destination only on 2xx.
	 * Default: true.
	 */
	atomic?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
	/** Minimum interval in milliseconds between progress events. Default: 100. */
	progressIntervalMs?: number;
	/**
	 * Maximum bytes of response body captured as UTF-8 `errorBody` on non-2xx responses.
	 * Set to 0 to skip capturing error body. Default: 16384.
	 */
	maxErrorBodyBytes?: number;
	/**
	 * Allow transfer over cellular / metered networks.
	 * Set to false to require Wi-Fi / unmetered network. Default: true.
	 */
	allowsCellular?: boolean;
	/**
	 * iOS only: allow the system to defer transfer for optimal power/network conditions.
	 * Default: false.
	 */
	discretionary?: boolean;
	/** Optional user-defined metadata persisted alongside the task across app restarts. */
	metadata?: Record<string, string>;
	/** Optional Android foreground service notification customization. */
	notification?: BackgroundTransferNotificationOptions;
}

export interface BackgroundUploadOptions {
	/**
	 * Optional stable task identifier. If omitted, a unique ID is generated.
	 * Rejects with `EEXIST` if an active (pending/running/paused) task with the same ID already exists.
	 */
	id?: string;
	/** Remote HTTP(S) URL. */
	url: string;
	/** Local file path (or content:// URI on Android). */
	filePath: string;
	/** HTTP method. Default: 'PUT' for binary mode, 'POST' for multipart mode. */
	method?: string;
	/**
	 * 'binary': streams raw file bytes as request body.
	 * 'multipart': builds multipart/form-data body with optional fields.
	 * Default: 'binary'.
	 */
	mode?: UploadMode;
	/** Optional request headers. */
	headers?: Record<string, string>;
	/** Multipart form field name (multipart mode only). Default: 'file'. */
	fieldName?: string;
	/** Multipart uploaded filename (multipart mode only). Defaults to source basename. */
	fileName?: string;
	/** Content-Type of uploaded file. Default: 'application/octet-stream'. */
	mimeType?: string;
	/** Extra form fields (multipart mode only). */
	fields?: Record<string, string>;
	/** Minimum interval in milliseconds between progress events. Default: 100. */
	progressIntervalMs?: number;
	/** Maximum bytes of response body captured as UTF-8 string. Default: 65536. */
	maxResponseBodyBytes?: number;
	/**
	 * Allow transfer over cellular / metered networks.
	 * Set to false to require Wi-Fi / unmetered network. Default: true.
	 */
	allowsCellular?: boolean;
	/**
	 * iOS only: allow the system to defer transfer for optimal power/network conditions.
	 * Default: false.
	 */
	discretionary?: boolean;
	/** Optional user-defined metadata persisted alongside the task across app restarts. */
	metadata?: Record<string, string>;
	/** Optional Android foreground service notification customization. */
	notification?: BackgroundTransferNotificationOptions;
}

export interface BackgroundTransferTaskInfo {
	/** Unique task identifier. */
	id: string;
	/** Transfer direction. */
	direction: TransferDirection;
	/** Current lifecycle state. */
	state: BackgroundTransferState;
	/** Remote URL. */
	url: string;
	/** HTTP method. */
	method: string;
	/** Destination path (download tasks). */
	destination?: string;
	/** Source file path (upload tasks). */
	filePath?: string;
	/** Bytes transferred so far. */
	bytesTransferred: number;
	/** Expected total bytes, or -1 if unknown. */
	totalBytes: number;
	/** Normalized progress in [0, 1], or -1 when totalBytes is unknown. */
	progress: number;
	/** Whether the task can currently be paused. */
	canPause: boolean;
	/** Whether the task can currently be resumed. */
	canResume: boolean;
	/** User-defined persisted metadata. */
	metadata: Record<string, string>;
	/** Task creation timestamp (Unix ms). */
	createdAt: number;
	/** Last state/progress update timestamp (Unix ms). */
	updatedAt: number;
	/** Download completion payload when state === 'completed' and direction === 'download'. */
	downloadResult?: DownloadFileResult;
	/** Upload completion payload when state === 'completed' and direction === 'upload'. */
	uploadResult?: UploadFileResult;
	/** Error code when state === 'failed' or 'cancelled'. */
	errorCode?: FileSystemErrorCode | string;
	/** Error message when state === 'failed' or 'cancelled'. */
	errorMessage?: string;
}

export interface BackgroundTransferEvent {
	/** Event kind. */
	type: BackgroundTransferEventType;
	/** Latest task snapshot. */
	task: BackgroundTransferTaskInfo;
}

export interface WaitForBackgroundTaskOptions {
	/**
	 * Optional AbortSignal to stop waiting (detaches listener and rejects with ECANCELLED).
	 * Does NOT cancel the underlying persistent background task; call `cancelBackgroundTask` to cancel it.
	 */
	signal?: AbortSignal;
	/** Optional progress callback forwarded while waiting. */
	onProgress?: (event: TransferProgressEvent) => void;
}
