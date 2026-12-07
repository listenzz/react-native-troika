import NativeImageCrop from './NativeImageCrop';
import type { CropImageOptions, CropResult, ImageInfo, ImageInfoOptions } from './types';

function normalizeRotation(rotation?: number): 0 | 90 | 180 | 270 {
	if (!rotation) {
		return 0;
	}
	const snapped = Math.round(rotation / 90) * 90;
	const mod = ((snapped % 360) + 360) % 360;
	if (mod === 90 || mod === 180 || mod === 270) {
		return mod;
	}
	return 0;
}

/**
 * 读取图片视觉正向尺寸与 EXIF 方向；传入 previewMaxSize > 0 时，对大图或非正向图自动在后台生成轻量预览缓存。
 */
export async function getImageInfo(uri: string, options?: ImageInfoOptions): Promise<ImageInfo> {
	const rawPreviewMaxSize = options?.previewMaxSize ?? 0;
	const previewMaxSize = Number.isFinite(rawPreviewMaxSize) ? Math.max(0, rawPreviewMaxSize) : 0;
	const res = await NativeImageCrop.getImageInfo(uri, previewMaxSize);
	return {
		width: res.width,
		height: res.height,
		orientation: res.orientation,
		previewUri: res.previewUri,
		previewWidth: res.previewWidth,
		previewHeight: res.previewHeight,
		isTempPreview: res.isTempPreview,
	};
}

/**
 * 在原生后台线程直接裁剪原图并写入临时缓存文件，不依赖 UI 组件。
 */
export async function cropImage(uri: string, options: CropImageOptions): Promise<CropResult> {
	const circular = Boolean(options.circular);
	const format = circular ? 'png' : (options.format ?? 'jpeg');
	const rawQuality = options.quality ?? 0.9;
	const quality = Number.isFinite(rawQuality) ? rawQuality : 0.9;
	const rawMaxOutputSize = options.maxOutputSize ?? 0;
	const maxOutputSize = Number.isFinite(rawMaxOutputSize) ? rawMaxOutputSize : 0;
	const rotation = normalizeRotation(options.rotation);

	const res = await NativeImageCrop.cropImage(uri, {
		left: options.rect.left,
		top: options.rect.top,
		width: options.rect.width,
		height: options.rect.height,
		rotation,
		circular,
		format,
		quality: Math.max(0.05, Math.min(1, quality)),
		maxOutputSize: Math.max(0, maxOutputSize),
	});

	return {
		uri: res.uri,
		width: res.width,
		height: res.height,
	};
}

/**
 * 清理本模块在临时缓存目录下创建的临时文件（仅允许删除本模块专属缓存目录内的文件）。
 */
export async function cleanupTempFile(uri: string): Promise<void> {
	await NativeImageCrop.cleanupTempFile(uri);
}
