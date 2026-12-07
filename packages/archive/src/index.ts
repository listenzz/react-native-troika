import { Platform, type EventSubscription } from 'react-native';
import NativeArchive, {
	type NativeArchiveEntry,
	type NativeArchiveProgressEvent,
} from './NativeArchive';
import type {
	ArchiveEntry,
	ArchiveEntryType,
	ArchiveError,
	ArchiveErrorCode,
	ArchiveOperation,
	ArchiveProgressEvent,
	ArchiveResult,
	CommonTaskOptions,
	ContainerArchiveFormat,
	CreateArchiveOptions,
	DetectedArchiveFormat,
	ExtractOptions,
	ExtractResult,
	GunzipOptions,
	GzipOptions,
	GzipResult,
	ListEntriesOptions,
	SymlinkPolicy,
	TarGzOptions,
	TarOptions,
	ZipOptions,
} from './types';

export type {
	ArchiveEntry,
	ArchiveEntryType,
	ArchiveError,
	ArchiveErrorCode,
	ArchiveFormat,
	ArchiveOperation,
	ArchiveProgressEvent,
	ArchiveResult,
	CommonTaskOptions,
	ContainerArchiveFormat,
	CreateArchiveOptions,
	DetectedArchiveFormat,
	ExtractOptions,
	ExtractResult,
	GunzipOptions,
	GzipOptions,
	GzipResult,
	ListEntriesOptions,
	SymlinkPolicy,
	TarGzOptions,
	TarOptions,
	ZipOptions,
} from './types';

const DEFAULT_MAX_ENTRIES = 100_000;
const DEFAULT_MAX_TOTAL_BYTES = 1024 * 1024 * 1024; // 1 GiB
const DEFAULT_PROGRESS_INTERVAL_MS = 100;

const URI_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

const VALID_ERROR_CODES = new Set<ArchiveErrorCode>([
	'ENOENT',
	'EEXIST',
	'EISDIR',
	'ENOTDIR',
	'EINVAL',
	'ECANCELLED',
	'ECORRUPT',
	'EUNSUPPORTED',
	'EENCRYPTED',
	'EPATH_TRAVERSAL',
	'ELIMIT_EXCEEDED',
	'EIO',
]);

const VALID_CONTAINER_FORMAT_OPTIONS = new Set<'auto' | ContainerArchiveFormat>([
	'auto',
	'zip',
	'tar',
	'tar.gz',
]);

const VALID_SYMLINK_POLICIES = new Set<SymlinkPolicy>(['skip', 'reject']);

let taskSequence = 0;

const progressListeners = new Map<string, (event: ArchiveProgressEvent) => void>();
let progressSubscription: EventSubscription | null = null;

function createArchiveError<C extends ArchiveErrorCode>(code: C, message: string): ArchiveError<C> {
	const error = new Error(message) as ArchiveError<C>;
	error.code = code;
	return error;
}

function ensureProgressSubscription(): void {
	if (progressSubscription != null) {
		return;
	}
	progressSubscription = NativeArchive.onArchiveProgress(
		(event: NativeArchiveProgressEvent) => {
			const listener = progressListeners.get(event.taskId);
			if (!listener) {
				return;
			}
			listener({
				taskId: event.taskId,
				operation: normalizeOperation(event.operation),
				currentEntry: event.currentEntry,
				processedEntries: event.processedEntries,
				totalEntries: event.totalEntries,
				processedBytes: event.processedBytes,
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

function nextTaskId(prefix: string): string {
	taskSequence += 1;
	return `arc-${prefix}-${taskSequence}`;
}

function validateReadableSourcePath(rawPath: unknown, fieldName: string): string {
	if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
		throw createArchiveError('EINVAL', `${fieldName} must be a non-empty string.`);
	}
	const trimmed = rawPath.trim();
	const schemeMatch = URI_SCHEME_PATTERN.exec(trimmed);
	if (schemeMatch) {
		const scheme = schemeMatch[1].toLowerCase();
		if (scheme === 'file') {
			return trimmed;
		}
		if (scheme === 'content') {
			if (Platform.OS !== 'android') {
				throw createArchiveError('EINVAL', 'content:// URIs are not supported on iOS.');
			}
			return trimmed;
		}
		throw createArchiveError(
			'EINVAL',
			`${fieldName} does not support URI scheme "${scheme}:". Pass a local file path or file:// URI.`,
		);
	}
	return rawPath;
}

function validateLocalFilePath(rawPath: unknown, fieldName: string): string {
	if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
		throw createArchiveError('EINVAL', `${fieldName} must be a non-empty string.`);
	}
	const trimmed = rawPath.trim();
	const schemeMatch = URI_SCHEME_PATTERN.exec(trimmed);
	if (schemeMatch) {
		const scheme = schemeMatch[1].toLowerCase();
		if (scheme === 'file') {
			return trimmed;
		}
		throw createArchiveError(
			'EINVAL',
			`${fieldName} does not support URI scheme "${scheme}:". Pass a local filesystem path or file:// URI.`,
		);
	}
	return rawPath;
}

function validateSources(source: string | string[]): string[] {
	const rawList = Array.isArray(source) ? source : [source];
	if (rawList.length === 0) {
		throw createArchiveError('EINVAL', 'At least one source path is required.');
	}
	return rawList.map((item, idx) => validateLocalFilePath(item, `source[${idx}]`));
}

function validateCompressionLevel(
	value: number | undefined,
	min: number,
	max: number,
): number {
	if (value === undefined) {
		return 6;
	}
	if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
		throw createArchiveError('EINVAL', `level must be an integer between ${min} and ${max}.`);
	}
	return value;
}

function validateNonNegativeInt(
	value: number | undefined,
	fieldName: string,
	fallback: number,
): number {
	if (value === undefined) {
		return fallback;
	}
	if (
		typeof value !== 'number' ||
		!Number.isInteger(value) ||
		value < 0 ||
		value > Number.MAX_SAFE_INTEGER
	) {
		throw createArchiveError('EINVAL', `${fieldName} must be a non-negative integer.`);
	}
	return value;
}

function validateProgressIntervalMs(value: number | undefined): number {
	if (value === undefined) {
		return DEFAULT_PROGRESS_INTERVAL_MS;
	}
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		throw createArchiveError('EINVAL', 'progressIntervalMs must be a positive finite number.');
	}
	return Math.max(1, Math.round(value));
}

function validateFormatOption(value: unknown): 'auto' | ContainerArchiveFormat {
	if (value === undefined) {
		return 'auto';
	}
	if (
		typeof value !== 'string' ||
		!VALID_CONTAINER_FORMAT_OPTIONS.has(value as 'auto' | ContainerArchiveFormat)
	) {
		throw createArchiveError(
			'EINVAL',
			'format must be one of "auto", "zip", "tar", or "tar.gz".',
		);
	}
	return value as 'auto' | ContainerArchiveFormat;
}

function validateSymlinkPolicy(value: unknown): SymlinkPolicy {
	if (value === undefined) {
		return 'skip';
	}
	if (typeof value !== 'string' || !VALID_SYMLINK_POLICIES.has(value as SymlinkPolicy)) {
		throw createArchiveError('EINVAL', 'symlinkPolicy must be "skip" or "reject".');
	}
	return value as SymlinkPolicy;
}

function normalizeOperation(value: string): ArchiveOperation {
	switch (value) {
		case 'zip':
		case 'unzip':
		case 'gzip':
		case 'gunzip':
		case 'tar':
		case 'untar':
		case 'tar.gz':
		case 'untar.gz':
			return value;
		default:
			return 'unzip';
	}
}

function normalizeDetectedFormat(value: string): DetectedArchiveFormat {
	switch (value) {
		case 'zip':
		case 'gzip':
		case 'tar':
		case 'tar.gz':
			return value;
		default:
			return 'unknown';
	}
}

function normalizeContainerFormat(
	value: unknown,
	fallback: ContainerArchiveFormat,
): ContainerArchiveFormat {
	if (value === 'zip' || value === 'tar' || value === 'tar.gz') {
		return value;
	}
	return fallback;
}

function normalizeEntryType(value: string): ArchiveEntryType {
	if (value === 'file' || value === 'directory' || value === 'symlink') {
		return value;
	}
	return 'other';
}

function normalizeEntry(raw: NativeArchiveEntry): ArchiveEntry {
	const type = normalizeEntryType(raw.type);
	return {
		path: raw.path,
		type,
		size: Number(raw.size ?? 0),
		compressedSize: Number(raw.compressedSize ?? -1),
		mtime: Number(raw.mtime ?? 0),
		isFile: Boolean(raw.isFile),
		isDirectory: Boolean(raw.isDirectory),
	};
}

function normalizeArchiveResult(
	raw: Record<string, unknown>,
	fallbackPath: string,
	fallbackFormat: ContainerArchiveFormat,
): ArchiveResult {
	return {
		path: String(raw.path ?? fallbackPath),
		format: normalizeContainerFormat(raw.format, fallbackFormat),
		entryCount: Number(raw.entryCount ?? 0),
		uncompressedBytes: Number(raw.uncompressedBytes ?? 0),
		compressedBytes: Number(raw.compressedBytes ?? 0),
	};
}

function normalizeExtractResult(
	raw: Record<string, unknown>,
	fallbackPath: string,
	fallbackFormat: ContainerArchiveFormat,
): ExtractResult {
	return {
		path: String(raw.path ?? fallbackPath),
		format: normalizeContainerFormat(raw.format, fallbackFormat),
		entryCount: Number(raw.entryCount ?? 0),
		bytesWritten: Number(raw.bytesWritten ?? 0),
	};
}

function normalizeGzipResult(raw: Record<string, unknown>, fallbackPath: string): GzipResult {
	return {
		path: String(raw.path ?? fallbackPath),
		bytesRead: Number(raw.bytesRead ?? 0),
		bytesWritten: Number(raw.bytesWritten ?? 0),
	};
}

function buildCreateArchiveNativeOptions(
	options: CreateArchiveOptions | undefined,
	level?: number,
): Record<string, unknown> {
	const payload: Record<string, unknown> = {
		includeRootDir: options?.includeRootDir ?? false,
		overwrite: options?.overwrite ?? true,
		createParentDirectories: options?.createParentDirectories ?? true,
		atomic: options?.atomic ?? true,
		progressIntervalMs: validateProgressIntervalMs(options?.progressIntervalMs),
		emitProgress: options?.onProgress != null,
	};
	if (level !== undefined) {
		payload.level = level;
	}
	return payload;
}

function buildExtractNativeOptions(
	format: 'auto' | ContainerArchiveFormat,
	options: Omit<ExtractOptions, 'format'> | undefined,
): Record<string, unknown> {
	return {
		format,
		overwrite: options?.overwrite ?? true,
		symlinkPolicy: validateSymlinkPolicy(options?.symlinkPolicy),
		maxEntries: validateNonNegativeInt(options?.maxEntries, 'maxEntries', DEFAULT_MAX_ENTRIES),
		maxTotalBytes: validateNonNegativeInt(
			options?.maxTotalBytes,
			'maxTotalBytes',
			DEFAULT_MAX_TOTAL_BYTES,
		),
		progressIntervalMs: validateProgressIntervalMs(options?.progressIntervalMs),
		emitProgress: options?.onProgress != null,
	};
}

async function runCancellableTask<T>(
	prefix: string,
	options: CommonTaskOptions | undefined,
	executor: (taskId: string) => Promise<T>,
): Promise<T> {
	const signal = options?.signal;
	const onProgress = options?.onProgress;

	if (signal?.aborted) {
		throw createArchiveError('ECANCELLED', 'Archive task cancelled');
	}

	const taskId = nextTaskId(prefix);
	if (onProgress) {
		progressListeners.set(taskId, onProgress);
		ensureProgressSubscription();
	}

	const onAbort = () => {
		NativeArchive.cancelTask(taskId);
	};
	signal?.addEventListener('abort', onAbort);

	try {
		return await executor(taskId);
	} finally {
		signal?.removeEventListener('abort', onAbort);
		if (onProgress) {
			progressListeners.delete(taskId);
			releaseProgressSubscriptionIfIdle();
		}
	}
}

export function isArchiveError(error: unknown): error is ArchiveError;
export function isArchiveError<C extends ArchiveErrorCode>(
	error: unknown,
	code: C,
): error is ArchiveError<C>;
export function isArchiveError(error: unknown, code?: ArchiveErrorCode): error is ArchiveError {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const errCode = (error as { code?: unknown }).code;
	if (typeof errCode !== 'string' || !VALID_ERROR_CODES.has(errCode as ArchiveErrorCode)) {
		return false;
	}
	return code === undefined ? true : errCode === code;
}

export async function detectFormat(path: string): Promise<DetectedArchiveFormat> {
	const validatedPath = validateReadableSourcePath(path, 'path');
	const raw = await NativeArchive.detectFormat(validatedPath);
	return normalizeDetectedFormat(raw);
}

export async function listEntries(
	source: string,
	options?: ListEntriesOptions,
): Promise<ArchiveEntry[]> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const format = validateFormatOption(options?.format);
	const maxEntries = validateNonNegativeInt(
		options?.maxEntries,
		'maxEntries',
		DEFAULT_MAX_ENTRIES,
	);
	const entries = await runCancellableTask(
		'list',
		{ signal: options?.signal },
		taskId =>
			NativeArchive.listEntries(taskId, validatedSource, {
				format,
				maxEntries,
			}),
	);
	return entries.map(normalizeEntry);
}

export async function zip(
	source: string | string[],
	destination: string,
	options?: ZipOptions,
): Promise<ArchiveResult> {
	const sources = validateSources(source);
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const level = validateCompressionLevel(options?.level, 0, 9);
	const nativeOptions = buildCreateArchiveNativeOptions(options, level);
	const raw = (await runCancellableTask('zip', options, taskId =>
		NativeArchive.createArchive(taskId, 'zip', sources, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeArchiveResult(raw, validatedDest, 'zip');
}

export async function unzip(
	source: string,
	destination: string,
	options?: Omit<ExtractOptions, 'format'>,
): Promise<ExtractResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const nativeOptions = buildExtractNativeOptions('zip', options);
	const raw = (await runCancellableTask('unzip', options, taskId =>
		NativeArchive.extract(taskId, validatedSource, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeExtractResult(raw, validatedDest, 'zip');
}

export async function gzip(
	source: string,
	destination: string,
	options?: GzipOptions,
): Promise<GzipResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const level = validateCompressionLevel(options?.level, 1, 9);
	const progressIntervalMs = validateProgressIntervalMs(options?.progressIntervalMs);
	const raw = (await runCancellableTask('gzip', options, taskId =>
		NativeArchive.gzip(taskId, validatedSource, validatedDest, {
			level,
			overwrite: options?.overwrite ?? true,
			createParentDirectories: options?.createParentDirectories ?? true,
			atomic: options?.atomic ?? true,
			progressIntervalMs,
			emitProgress: options?.onProgress != null,
		}),
	)) as Record<string, unknown>;
	return normalizeGzipResult(raw, validatedDest);
}

export async function gunzip(
	source: string,
	destination: string,
	options?: GunzipOptions,
): Promise<GzipResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const maxTotalBytes = validateNonNegativeInt(
		options?.maxTotalBytes,
		'maxTotalBytes',
		DEFAULT_MAX_TOTAL_BYTES,
	);
	const progressIntervalMs = validateProgressIntervalMs(options?.progressIntervalMs);
	const raw = (await runCancellableTask('gunzip', options, taskId =>
		NativeArchive.gunzip(taskId, validatedSource, validatedDest, {
			overwrite: options?.overwrite ?? true,
			createParentDirectories: options?.createParentDirectories ?? true,
			atomic: options?.atomic ?? true,
			maxTotalBytes,
			progressIntervalMs,
			emitProgress: options?.onProgress != null,
		}),
	)) as Record<string, unknown>;
	return normalizeGzipResult(raw, validatedDest);
}

export async function tar(
	source: string | string[],
	destination: string,
	options?: TarOptions,
): Promise<ArchiveResult> {
	const sources = validateSources(source);
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const nativeOptions = buildCreateArchiveNativeOptions(options);
	const raw = (await runCancellableTask('tar', options, taskId =>
		NativeArchive.createArchive(taskId, 'tar', sources, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeArchiveResult(raw, validatedDest, 'tar');
}

export async function untar(
	source: string,
	destination: string,
	options?: Omit<ExtractOptions, 'format'>,
): Promise<ExtractResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const nativeOptions = buildExtractNativeOptions('tar', options);
	const raw = (await runCancellableTask('untar', options, taskId =>
		NativeArchive.extract(taskId, validatedSource, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeExtractResult(raw, validatedDest, 'tar');
}

export async function tarGz(
	source: string | string[],
	destination: string,
	options?: TarGzOptions,
): Promise<ArchiveResult> {
	const sources = validateSources(source);
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const level = validateCompressionLevel(options?.level, 1, 9);
	const nativeOptions = buildCreateArchiveNativeOptions(options, level);
	const raw = (await runCancellableTask('targz', options, taskId =>
		NativeArchive.createArchive(taskId, 'tar.gz', sources, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeArchiveResult(raw, validatedDest, 'tar.gz');
}

export async function untarGz(
	source: string,
	destination: string,
	options?: Omit<ExtractOptions, 'format'>,
): Promise<ExtractResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const nativeOptions = buildExtractNativeOptions('tar.gz', options);
	const raw = (await runCancellableTask('untargz', options, taskId =>
		NativeArchive.extract(taskId, validatedSource, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeExtractResult(raw, validatedDest, 'tar.gz');
}

export async function extract(
	source: string,
	destination: string,
	options?: ExtractOptions,
): Promise<ExtractResult> {
	const validatedSource = validateReadableSourcePath(source, 'source');
	const validatedDest = validateLocalFilePath(destination, 'destination');
	const format = validateFormatOption(options?.format);
	const nativeOptions = buildExtractNativeOptions(format, options);
	const raw = (await runCancellableTask('extract', options, taskId =>
		NativeArchive.extract(taskId, validatedSource, validatedDest, nativeOptions),
	)) as Record<string, unknown>;
	return normalizeExtractResult(raw, validatedDest, format === 'auto' ? 'zip' : format);
}

export const Archive = {
	detectFormat,
	listEntries,
	zip,
	unzip,
	gzip,
	gunzip,
	tar,
	untar,
	tarGz,
	untarGz,
	extract,
	isArchiveError,
};

export default Archive;
