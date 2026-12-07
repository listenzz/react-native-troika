export type ArchiveFormat = 'zip' | 'gzip' | 'tar' | 'tar.gz';

export type DetectedArchiveFormat = ArchiveFormat | 'unknown';

export type ContainerArchiveFormat = 'zip' | 'tar' | 'tar.gz';

export type ArchiveEntryType = 'file' | 'directory' | 'symlink' | 'other';

export type ArchiveOperation =
	| 'zip'
	| 'unzip'
	| 'gzip'
	| 'gunzip'
	| 'tar'
	| 'untar'
	| 'tar.gz'
	| 'untar.gz';

export type SymlinkPolicy = 'skip' | 'reject';

export type ArchiveErrorCode =
	| 'ENOENT'
	| 'EEXIST'
	| 'EISDIR'
	| 'ENOTDIR'
	| 'EINVAL'
	| 'ECANCELLED'
	| 'ECORRUPT'
	| 'EUNSUPPORTED'
	| 'EENCRYPTED'
	| 'EPATH_TRAVERSAL'
	| 'ELIMIT_EXCEEDED'
	| 'EIO';

export interface ArchiveError<C extends ArchiveErrorCode = ArchiveErrorCode> extends Error {
	code: C;
}

export interface ArchiveEntry {
	/** Normalized POSIX relative path inside the archive (no leading '/'). */
	path: string;
	/** Entry kind. */
	type: ArchiveEntryType;
	/** Uncompressed size in bytes (0 for directories). */
	size: number;
	/** Compressed size in bytes, or -1 if unavailable (e.g. tar/tar.gz). */
	compressedSize: number;
	/** Modification timestamp in Unix milliseconds, or 0 if unavailable. */
	mtime: number;
	isFile: boolean;
	isDirectory: boolean;
}

export interface ArchiveProgressEvent {
	/** Unique native task identifier. */
	taskId: string;
	/** Active archive operation. */
	operation: ArchiveOperation;
	/** Entry path currently being processed (empty string for single-file gzip/gunzip). */
	currentEntry: string;
	/** Number of completed entries so far. */
	processedEntries: number;
	/** Total entries if known upfront, or -1 when streaming unknown-length archives. */
	totalEntries: number;
	/**
	 * Bytes processed so far.
	 * For single-pass streaming reads (`gunzip`, `untar`, `untarGz`), this tracks source bytes read
	 * so `progress` advances smoothly from 0 to 1 without a pre-scan pass.
	 */
	processedBytes: number;
	/** Expected total bytes, or -1 if indeterminate. */
	totalBytes: number;
	/** Normalized progress in [0, 1], or -1 if indeterminate. */
	progress: number;
}

export interface CommonTaskOptions {
	/** Minimum interval in milliseconds between progress callbacks. Default: 100. */
	progressIntervalMs?: number;
	/** Optional AbortSignal for cooperative cancellation. */
	signal?: AbortSignal;
	/** Optional progress callback. */
	onProgress?: (event: ArchiveProgressEvent) => void;
}

export interface ListEntriesOptions {
	/** Explicit archive format, or 'auto' to sniff magic bytes. Default: 'auto'. */
	format?: 'auto' | ContainerArchiveFormat;
	/** Maximum number of entries to inspect (0 disables limit). Default: 100000. */
	maxEntries?: number;
	/** Optional AbortSignal for cooperative cancellation. */
	signal?: AbortSignal;
}

export interface CreateArchiveOptions extends CommonTaskOptions {
	/**
	 * When archiving a single directory, whether to wrap entries under that directory's basename.
	 * Ignored for multi-source arrays (directories in arrays always include their own basename).
	 * Default: false.
	 */
	includeRootDir?: boolean;
	/** Overwrite destination if it already exists. Default: true. */
	overwrite?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
	/** Write to sibling temp file and atomically replace destination. Default: true. */
	atomic?: boolean;
}

export interface ZipOptions extends CreateArchiveOptions {
	/** Compression level 0 (STORED) through 9 (best compression). Default: 6. */
	level?: number;
}

export type TarOptions = CreateArchiveOptions;

export interface TarGzOptions extends CreateArchiveOptions {
	/** GZIP compression level 1 (fastest) through 9 (best compression). Default: 6. */
	level?: number;
}

export interface GzipOptions extends CommonTaskOptions {
	/** GZIP compression level 1 (fastest) through 9 (best compression). Default: 6. */
	level?: number;
	/** Overwrite destination if it already exists. Default: true. */
	overwrite?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
	/** Write to sibling temp file and atomically replace destination. Default: true. */
	atomic?: boolean;
}

export interface GunzipOptions extends CommonTaskOptions {
	/** Overwrite destination if it already exists. Default: true. */
	overwrite?: boolean;
	/** Create destination parent directories automatically. Default: true. */
	createParentDirectories?: boolean;
	/** Write to sibling temp file and atomically replace destination. Default: true. */
	atomic?: boolean;
	/**
	 * Maximum total uncompressed bytes allowed to be written (0 disables limit).
	 * Default: 1073741824 (1 GiB).
	 */
	maxTotalBytes?: number;
}

export interface ExtractOptions extends CommonTaskOptions {
	/**
	 * Explicit archive format for `extract()`, or 'auto' to sniff magic bytes.
	 * Default: 'auto'.
	 */
	format?: 'auto' | ContainerArchiveFormat;
	/** Overwrite existing files in destination directory. Default: true. */
	overwrite?: boolean;
	/**
	 * How to handle symlink / hardlink entries inside the archive.
	 * 'skip': safely skip non-regular/non-directory link entries (never creates symlinks).
	 * 'reject': abort extraction with EUNSUPPORTED if a link entry is encountered.
	 * Default: 'skip'.
	 */
	symlinkPolicy?: SymlinkPolicy;
	/**
	 * Maximum number of entries allowed during extraction (0 disables limit).
	 * Default: 100000.
	 */
	maxEntries?: number;
	/**
	 * Maximum total uncompressed bytes allowed to be written (0 disables limit).
	 * Default: 1073741824 (1 GiB).
	 */
	maxTotalBytes?: number;
}

export interface ArchiveResult {
	/** Normalized destination archive path. */
	path: string;
	/** Format written. */
	format: ContainerArchiveFormat;
	/** Number of entries archived (files + directories). */
	entryCount: number;
	/** Total uncompressed source bytes read. */
	uncompressedBytes: number;
	/** Final archive file size in bytes. */
	compressedBytes: number;
}

export interface ExtractResult {
	/** Normalized destination directory path. */
	path: string;
	/** Detected or specified archive format. */
	format: ContainerArchiveFormat;
	/** Number of entries extracted (files + directories). */
	entryCount: number;
	/** Total uncompressed bytes written to disk. */
	bytesWritten: number;
}

export interface GzipResult {
	/** Normalized destination file path. */
	path: string;
	/** Total bytes read from source file. */
	bytesRead: number;
	/** Total bytes written to destination file. */
	bytesWritten: number;
}
