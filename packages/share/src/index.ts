import { Platform } from 'react-native';
import NativeShare, { type NativeShareResult } from './NativeShare';
import {
	IOSActivityType,
	type OpenWithAction,
	type OpenWithOptions,
	type OpenWithResult,
	type PreviewFileOptions,
	type ShareAction,
	type ShareAnchor,
	type ShareError,
	type ShareErrorCode,
	type ShareFileItem,
	type ShareOptions,
	type ShareResult,
} from './types';

export {
	IOSActivityType,
	type IOSActivityTypeValue,
	type OpenWithAction,
	type OpenWithOptions,
	type OpenWithResult,
	type PreviewFileOptions,
	type ShareAction,
	type ShareAnchor,
	type ShareError,
	type ShareErrorCode,
	type ShareFileItem,
	type ShareOptions,
	type ShareResult,
} from './types';

const URI_SCHEME_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

const VALID_ERROR_CODES = new Set<ShareErrorCode>([
	'EINVAL',
	'ENOENT',
	'EUNSUPPORTED',
	'ENOAPP',
	'EBUSY',
	'ENOACTIVITY',
	'ECANCELLED',
	'EFAILED',
]);

interface NormalizedFilePayload {
	path: string;
	mimeType: string;
	filename: string;
}

interface NormalizedAnchorPayload {
	x: number;
	y: number;
	width: number;
	height: number;
}

function createShareError<C extends ShareErrorCode>(code: C, message: string): ShareError<C> {
	const error = new Error(message) as ShareError<C>;
	error.code = code;
	return error;
}

export function isShareError(error: unknown): error is ShareError;
export function isShareError<C extends ShareErrorCode>(
	error: unknown,
	code: C,
): error is ShareError<C>;
export function isShareError(error: unknown, code?: ShareErrorCode): error is ShareError {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const errCode = (error as { code?: unknown }).code;
	if (typeof errCode !== 'string' || !VALID_ERROR_CODES.has(errCode as ShareErrorCode)) {
		return false;
	}
	return code === undefined ? true : errCode === code;
}

function validateLocalFilePath(rawPath: unknown, fieldName: string): string {
	if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
		throw createShareError('EINVAL', `${fieldName} must be a non-empty string.`);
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
				throw createShareError('EINVAL', 'content:// URIs are not supported on iOS.');
			}
			return trimmed;
		}
		throw createShareError(
			'EINVAL',
			`${fieldName} does not support URI scheme "${scheme}:". Pass a local file path or file:// URI.`,
		);
	}
	return rawPath;
}

function normalizeAnchor(anchor?: ShareAnchor): NormalizedAnchorPayload | undefined {
	if (anchor == null) {
		return undefined;
	}
	if (typeof anchor !== 'object') {
		throw createShareError('EINVAL', 'anchor must be an object.');
	}
	if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
		throw createShareError('EINVAL', 'anchor.x and anchor.y must be finite numbers.');
	}
	if (anchor.width !== undefined && (!Number.isFinite(anchor.width) || anchor.width < 0)) {
		throw createShareError('EINVAL', 'anchor.width must be a non-negative finite number.');
	}
	if (anchor.height !== undefined && (!Number.isFinite(anchor.height) || anchor.height < 0)) {
		throw createShareError('EINVAL', 'anchor.height must be a non-negative finite number.');
	}
	return {
		x: anchor.x,
		y: anchor.y,
		width: anchor.width ?? 0,
		height: anchor.height ?? 0,
	};
}

function normalizeFileItem(
	item: string | ShareFileItem,
	defaultMimeType: string,
): NormalizedFilePayload {
	if (typeof item === 'string') {
		const path = validateLocalFilePath(item, 'File path');
		return {
			path,
			mimeType: defaultMimeType,
			filename: '',
		};
	}
	if (!item || typeof item !== 'object') {
		throw createShareError('EINVAL', 'File item must be a path string or ShareFileItem object.');
	}
	const path = validateLocalFilePath(item.path, 'ShareFileItem.path');
	const itemMime = typeof item.mimeType === 'string' ? item.mimeType.trim() : '';
	return {
		path,
		mimeType: itemMime || defaultMimeType,
		filename: typeof item.filename === 'string' ? item.filename.trim() : '',
	};
}

function normalizeShareAction(value: unknown): ShareAction {
	return value === 'shared' ? 'shared' : 'dismissed';
}

function normalizeOpenWithAction(value: unknown): OpenWithAction {
	return value === 'opened' ? 'opened' : 'dismissed';
}

function normalizeActivityType(value: unknown): string | undefined {
	if (typeof value === 'string' && value.length > 0) {
		return value;
	}
	return undefined;
}

export async function share(options: ShareOptions): Promise<ShareResult> {
	if (!options || typeof options !== 'object') {
		throw createShareError('EINVAL', 'Share options must be an object.');
	}

	const message = typeof options.message === 'string' ? options.message : '';
	const rawUrl = typeof options.url === 'string' ? options.url.trim() : '';
	if (rawUrl.length > 0) {
		const schemeMatch = URI_SCHEME_PATTERN.exec(rawUrl);
		if (!schemeMatch) {
			throw createShareError(
				'EINVAL',
				`Invalid url "${rawUrl}": must include a URI scheme such as https://.`,
			);
		}
		const scheme = schemeMatch[1].toLowerCase();
		if (scheme === 'file' || scheme === 'content') {
			throw createShareError(
				'EINVAL',
				"Use 'file' or 'files' instead of 'url' for local files.",
			);
		}
	}

	if (options.files !== undefined && !Array.isArray(options.files)) {
		throw createShareError('EINVAL', "'files' must be an array.");
	}

	const defaultMimeType = typeof options.mimeType === 'string' ? options.mimeType.trim() : '';
	const rawFiles: Array<string | ShareFileItem> = [];
	if (options.file != null) {
		rawFiles.push(options.file);
	}
	if (Array.isArray(options.files)) {
		for (const entry of options.files) {
			rawFiles.push(entry);
		}
	}
	const files = rawFiles.map(entry => normalizeFileItem(entry, defaultMimeType));

	if (message.trim().length === 0 && rawUrl.length === 0 && files.length === 0) {
		throw createShareError(
			'EINVAL',
			"Share options must include at least one of 'message', 'url', 'file', or 'files'.",
		);
	}

	const anchor = normalizeAnchor(options.anchor);
	const excludedActivityTypes = Array.isArray(options.excludedActivityTypes)
		? options.excludedActivityTypes.filter(
				(item): item is string => typeof item === 'string' && item.length > 0,
		  )
		: [];

	const payload: Record<string, unknown> = {
		message,
		url: rawUrl,
		files,
		title: typeof options.title === 'string' ? options.title : '',
		subject: typeof options.subject === 'string' ? options.subject : '',
		mimeType: defaultMimeType,
		excludedActivityTypes,
	};
	if (anchor) {
		payload.anchor = anchor;
	}

	const raw: NativeShareResult = await NativeShare.share(payload);
	const result: ShareResult = {
		action: normalizeShareAction(raw?.action),
	};
	const activityType = normalizeActivityType(raw?.activityType);
	if (activityType) {
		result.activityType = activityType;
	}
	return result;
}

export async function previewFile(path: string, options?: PreviewFileOptions): Promise<void> {
	const validatedPath = validateLocalFilePath(path, 'File path');
	await NativeShare.previewFile({
		path: validatedPath,
		title: typeof options?.title === 'string' ? options.title : '',
		mimeType: typeof options?.mimeType === 'string' ? options.mimeType.trim() : '',
		filename: typeof options?.filename === 'string' ? options.filename.trim() : '',
	});
}

export async function openWith(path: string, options?: OpenWithOptions): Promise<OpenWithResult> {
	const validatedPath = validateLocalFilePath(path, 'File path');
	const anchor = normalizeAnchor(options?.anchor);
	const payload: Record<string, unknown> = {
		path: validatedPath,
		title: typeof options?.title === 'string' ? options.title : '',
		mimeType: typeof options?.mimeType === 'string' ? options.mimeType.trim() : '',
		filename: typeof options?.filename === 'string' ? options.filename.trim() : '',
	};
	if (anchor) {
		payload.anchor = anchor;
	}

	const raw: NativeShareResult = await NativeShare.openWith(payload);
	const result: OpenWithResult = {
		action: normalizeOpenWithAction(raw?.action),
	};
	const activityType = normalizeActivityType(raw?.activityType);
	if (activityType) {
		result.activityType = activityType;
	}
	return result;
}

export function canPreviewFile(path: string, mimeType = ''): Promise<boolean> {
	let validatedPath: string;
	try {
		validatedPath = validateLocalFilePath(path, 'File path');
	} catch {
		return Promise.resolve(false);
	}
	return NativeShare.canPreviewFile(
		validatedPath,
		typeof mimeType === 'string' ? mimeType.trim() : '',
	);
}

export function clearCache(): Promise<void> {
	return NativeShare.clearCache();
}

export const Share = {
	IOSActivityType,
	share,
	previewFile,
	openWith,
	canPreviewFile,
	clearCache,
	isShareError,
};

export default Share;
