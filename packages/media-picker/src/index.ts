import { Platform } from 'react-native';
import NativeMediaPicker from './NativeMediaPicker';
import type {
	AssetMediaType,
	CameraDevice,
	CaptureMediaOptions,
	CaptureMediaType,
	ImageProcessingOptions,
	MediaAsset,
	MediaPickerError,
	MediaPickerErrorCode,
	MediaPickerResult,
	MediaType,
	PickMediaOptions,
	SaveMediaType,
	SaveToLibraryOptions,
	SaveToLibraryResult,
	VideoProcessingOptions,
	VideoQuality,
} from './types';

export type {
	AssetMediaType,
	CameraDevice,
	CaptureMediaOptions,
	CaptureMediaType,
	ImageProcessingOptions,
	MediaAsset,
	MediaPickerError,
	MediaPickerErrorCode,
	MediaPickerResult,
	MediaType,
	PickMediaOptions,
	SaveMediaType,
	SaveToLibraryOptions,
	SaveToLibraryResult,
	VideoProcessingOptions,
	VideoQuality,
} from './types';

const VALID_ERROR_CODES = new Set<MediaPickerErrorCode>([
	'EINVAL',
	'ENOENT',
	'EPERMISSION',
	'ECAMERA_UNAVAILABLE',
	'ECONFIGURATION',
	'EUNSUPPORTED',
	'EBUSY',
	'ENOACTIVITY',
	'ECANCELLED',
	'EFAILED',
]);

const VALID_MEDIA_TYPES = new Set<MediaType>(['photo', 'video', 'mixed']);
const VALID_CAPTURE_TYPES = new Set<CaptureMediaType>(['photo', 'video']);
const VALID_SAVE_TYPES = new Set<SaveMediaType>(['auto', 'photo', 'video']);
const VALID_CAMERA_DEVICES = new Set<CameraDevice>(['back', 'front']);
const VALID_VIDEO_QUALITIES = new Set<VideoQuality>(['low', 'medium', 'high']);

const URI_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

function createMediaPickerError(code: MediaPickerErrorCode, message: string): MediaPickerError {
	const error = new Error(message) as MediaPickerError;
	error.code = code;
	return error;
}

export function isMediaPickerError(error: unknown): error is MediaPickerError;
export function isMediaPickerError<C extends MediaPickerErrorCode>(
	error: unknown,
	code: C,
): error is MediaPickerError<C>;
export function isMediaPickerError(
	error: unknown,
	code?: MediaPickerErrorCode,
): error is MediaPickerError {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const errCode = (error as { code?: unknown }).code;
	if (typeof errCode !== 'string' || !VALID_ERROR_CODES.has(errCode as MediaPickerErrorCode)) {
		return false;
	}
	return code === undefined ? true : errCode === code;
}

function normalizeNonNegativeInt(
	value: number | undefined,
	fieldName: string,
	fallback: number,
	options: { requireInteger?: boolean } = {},
): number {
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
		throw createMediaPickerError(
			'EINVAL',
			`${fieldName} must be a finite non-negative number.`,
		);
	}
	if (options.requireInteger && !Number.isInteger(value)) {
		throw createMediaPickerError('EINVAL', `${fieldName} must be a non-negative integer.`);
	}
	if (value === 0) {
		return 0;
	}
	return Math.max(1, Math.round(value));
}

function normalizePositiveInt(
	value: number | undefined,
	fieldName: string,
	fallback: number,
): number {
	if (value === undefined) {
		return fallback;
	}
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		throw createMediaPickerError('EINVAL', `${fieldName} must be a finite positive number.`);
	}
	return Math.max(1, Math.round(value));
}

function normalizeQuality(quality: number | undefined): number {
	if (quality === undefined) {
		return 0.9;
	}
	if (typeof quality !== 'number' || !Number.isFinite(quality) || quality <= 0 || quality > 1) {
		throw createMediaPickerError('EINVAL', 'quality must be a number in (0, 1].');
	}
	return Math.max(0.05, Math.min(1, quality));
}

function normalizeImageAndVideoOptions(
	options: ImageProcessingOptions & VideoProcessingOptions,
): Record<string, unknown> {
	const maxWidth = normalizeNonNegativeInt(options.maxWidth, 'maxWidth', 0);
	const maxHeight = normalizeNonNegativeInt(options.maxHeight, 'maxHeight', 0);
	const quality = normalizeQuality(options.quality);
	const normalizeOrientation = Boolean(options.normalizeOrientation);
	const convertHeicToJpeg =
		options.convertHeicToJpeg === undefined ? true : Boolean(options.convertHeicToJpeg);
	const includeVideoThumbnail = Boolean(options.includeVideoThumbnail);
	const videoThumbnailMaxSize = normalizePositiveInt(
		options.videoThumbnailMaxSize,
		'videoThumbnailMaxSize',
		640,
	);

	return {
		maxWidth,
		maxHeight,
		quality,
		normalizeOrientation,
		convertHeicToJpeg,
		includeVideoThumbnail,
		videoThumbnailMaxSize,
	};
}

function validateSavePath(trimmedPath: string): void {
	const schemeMatch = URI_SCHEME_PATTERN.exec(trimmedPath);
	if (!schemeMatch) {
		return;
	}
	const scheme = schemeMatch[1].toLowerCase();
	if (scheme === 'file') {
		return;
	}
	if (Platform.OS === 'android' && (scheme === 'content' || scheme === 'android.resource')) {
		return;
	}
	throw createMediaPickerError(
		'EINVAL',
		`Unsupported URI scheme "${scheme}:" for saveToLibrary.`,
	);
}

function readOptionalNumber(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value;
	}
	return undefined;
}

function readOptionalNonEmptyString(value: unknown): string | undefined {
	if (typeof value === 'string' && value.length > 0) {
		return value;
	}
	return undefined;
}

function normalizeMediaAsset(raw: unknown): MediaAsset {
	const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const mediaType: AssetMediaType = obj.mediaType === 'video' ? 'video' : 'photo';

	const asset: MediaAsset = {
		uri: typeof obj.uri === 'string' ? obj.uri : '',
		path: typeof obj.path === 'string' ? obj.path : '',
		mediaType,
		mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'application/octet-stream',
		fileName: typeof obj.fileName === 'string' ? obj.fileName : '',
		fileSize: readOptionalNumber(obj.fileSize) ?? 0,
		width: readOptionalNumber(obj.width) ?? 0,
		height: readOptionalNumber(obj.height) ?? 0,
	};

	const exifOrientation = readOptionalNumber(obj.exifOrientation);
	if (exifOrientation !== undefined) {
		asset.exifOrientation = exifOrientation;
	}
	const duration = readOptionalNumber(obj.duration);
	if (duration !== undefined) {
		asset.duration = duration;
	}
	const bitrate = readOptionalNumber(obj.bitrate);
	if (bitrate !== undefined) {
		asset.bitrate = bitrate;
	}
	const thumbnailUri = readOptionalNonEmptyString(obj.thumbnailUri);
	if (thumbnailUri !== undefined) {
		asset.thumbnailUri = thumbnailUri;
	}
	const thumbnailWidth = readOptionalNumber(obj.thumbnailWidth);
	if (thumbnailWidth !== undefined) {
		asset.thumbnailWidth = thumbnailWidth;
	}
	const thumbnailHeight = readOptionalNumber(obj.thumbnailHeight);
	if (thumbnailHeight !== undefined) {
		asset.thumbnailHeight = thumbnailHeight;
	}
	const creationTime = readOptionalNumber(obj.creationTime);
	if (creationTime !== undefined) {
		asset.creationTime = creationTime;
	}
	const assetId = readOptionalNonEmptyString(obj.assetId);
	if (assetId !== undefined) {
		asset.assetId = assetId;
	}

	return asset;
}

function normalizePickerResult(raw: unknown): MediaPickerResult {
	const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const canceled = Boolean(obj.canceled);
	const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
	if (canceled || rawAssets.length === 0) {
		return {
			canceled: true,
			assets: [],
		};
	}
	return {
		canceled: false,
		assets: rawAssets.map(normalizeMediaAsset),
	};
}

export async function pickMedia(options: PickMediaOptions = {}): Promise<MediaPickerResult> {
	if (!options || typeof options !== 'object') {
		throw createMediaPickerError('EINVAL', 'pickMedia options must be an object.');
	}

	const mediaType: MediaType = options.mediaType ?? 'photo';
	if (!VALID_MEDIA_TYPES.has(mediaType)) {
		throw createMediaPickerError(
			'EINVAL',
			`Invalid mediaType "${String(mediaType)}". Expected 'photo', 'video', or 'mixed'.`,
		);
	}

	const selectionLimit = normalizeNonNegativeInt(options.selectionLimit, 'selectionLimit', 1, {
		requireInteger: true,
	});
	const orderedSelection =
		options.orderedSelection === undefined ? true : Boolean(options.orderedSelection);

	const payload: Record<string, unknown> = {
		...normalizeImageAndVideoOptions(options),
		mediaType,
		selectionLimit,
		orderedSelection,
	};

	const raw = await NativeMediaPicker.pickMedia(payload);
	return normalizePickerResult(raw);
}

export async function captureMedia(
	options: CaptureMediaOptions = {},
): Promise<MediaPickerResult> {
	if (!options || typeof options !== 'object') {
		throw createMediaPickerError('EINVAL', 'captureMedia options must be an object.');
	}

	const mediaType: CaptureMediaType = options.mediaType ?? 'photo';
	if (!VALID_CAPTURE_TYPES.has(mediaType)) {
		throw createMediaPickerError(
			'EINVAL',
			`Invalid capture mediaType "${String(mediaType)}". Expected 'photo' or 'video'.`,
		);
	}

	const cameraDevice: CameraDevice = options.cameraDevice ?? 'back';
	if (!VALID_CAMERA_DEVICES.has(cameraDevice)) {
		throw createMediaPickerError(
			'EINVAL',
			`Invalid cameraDevice "${String(cameraDevice)}". Expected 'back' or 'front'.`,
		);
	}

	const videoQuality: VideoQuality = options.videoQuality ?? 'high';
	if (!VALID_VIDEO_QUALITIES.has(videoQuality)) {
		throw createMediaPickerError(
			'EINVAL',
			`Invalid videoQuality "${String(videoQuality)}". Expected 'low', 'medium', or 'high'.`,
		);
	}

	const durationLimit = normalizeNonNegativeInt(options.durationLimit, 'durationLimit', 0);
	const saveToAlbum = Boolean(options.saveToAlbum);
	const album = typeof options.album === 'string' ? options.album.trim() : '';

	const payload: Record<string, unknown> = {
		...normalizeImageAndVideoOptions(options),
		mediaType,
		cameraDevice,
		durationLimit,
		videoQuality,
		saveToAlbum,
		album,
	};

	const raw = await NativeMediaPicker.captureMedia(payload);
	return normalizePickerResult(raw);
}

export async function saveToLibrary(
	path: string,
	options: SaveToLibraryOptions = {},
): Promise<SaveToLibraryResult> {
	if (typeof path !== 'string' || path.trim().length === 0) {
		throw createMediaPickerError('EINVAL', 'File path must be a non-empty string.');
	}
	if (!options || typeof options !== 'object') {
		throw createMediaPickerError('EINVAL', 'saveToLibrary options must be an object.');
	}

	const trimmedPath = path.trim();
	validateSavePath(trimmedPath);

	const mediaType: SaveMediaType = options.mediaType ?? 'auto';
	if (!VALID_SAVE_TYPES.has(mediaType)) {
		throw createMediaPickerError(
			'EINVAL',
			`Invalid mediaType "${String(mediaType)}". Expected 'auto', 'photo', or 'video'.`,
		);
	}

	const album = typeof options.album === 'string' ? options.album.trim() : '';
	const fileName = typeof options.fileName === 'string' ? options.fileName.trim() : '';

	const raw = (await NativeMediaPicker.saveToLibrary({
		path: trimmedPath,
		mediaType,
		album,
		fileName,
	})) as Record<string, unknown>;

	const result: SaveToLibraryResult = {};
	const uri = readOptionalNonEmptyString(raw?.uri);
	if (uri !== undefined) {
		result.uri = uri;
	}
	const assetId = readOptionalNonEmptyString(raw?.assetId);
	if (assetId !== undefined) {
		result.assetId = assetId;
	}
	const resolvedAlbum = readOptionalNonEmptyString(raw?.album);
	if (resolvedAlbum !== undefined) {
		result.album = resolvedAlbum;
	}
	return result;
}

export function isCameraAvailable(): Promise<boolean> {
	return NativeMediaPicker.isCameraAvailable();
}

export function clearCache(): Promise<void> {
	return NativeMediaPicker.clearCache();
}

export const MediaPicker = {
	pickMedia,
	captureMedia,
	saveToLibrary,
	isCameraAvailable,
	clearCache,
	isMediaPickerError,
};

export default MediaPicker;
