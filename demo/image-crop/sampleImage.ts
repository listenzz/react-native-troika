import { Image, Platform } from 'react-native';
import FileSystem, { Dirs, joinPath, toFileUri } from '@sdcx/file-system';
import type { ObjectRect } from '@sdcx/image-crop';

const SAMPLE_BOOK_ASSET = require('../assets/book.jpg');

const getDemoCacheDir = () => joinPath(Dirs.cache, 'sdcx-image-crop-demo');

let inflightSamplePromise: Promise<string> | null = null;

/**
 * 将内置示例图（1000×667）解析并缓存为原生裁剪引擎可直接读取的 file:// URI。
 */
export async function ensureSampleImageUri(): Promise<string> {
	const resolved = Image.resolveAssetSource(SAMPLE_BOOK_ASSET);
	const rawUri = resolved?.uri;
	if (!rawUri) {
		throw new Error('无法解析内置示例图资源');
	}

	if (rawUri.startsWith('file://')) {
		return rawUri;
	}

	if (Platform.OS === 'android' && !rawUri.includes('://') && !rawUri.startsWith('/')) {
		return `android.resource://com.example.myuidemo/drawable/${rawUri}`;
	}

	const cacheDir = getDemoCacheDir();
	const targetPath = joinPath(cacheDir, 'sample-book.jpg');
	if (await FileSystem.exists(targetPath)) {
		const info = await FileSystem.stat(targetPath);
		if (info.size > 0) {
			return toFileUri(targetPath);
		}
		await FileSystem.unlink(targetPath, { ignoreNotFound: true });
	}

	if (inflightSamplePromise) {
		return inflightSamplePromise;
	}

	inflightSamplePromise = (async () => {
		await FileSystem.mkdir(cacheDir);
		if (rawUri.startsWith('http://') || rawUri.startsWith('https://')) {
			const res = await FileSystem.downloadFile({
				url: rawUri,
				destination: targetPath,
				atomic: true,
			});
			if (res.statusCode < 200 || res.statusCode >= 300) {
				throw new Error(`示例图加载失败 (HTTP ${res.statusCode})`);
			}
			return toFileUri(targetPath);
		}
		return rawUri;
	})();

	try {
		return await inflightSamplePromise;
	} finally {
		inflightSamplePromise = null;
	}
}

/**
 * 按原图正向尺寸生成一个偏心的主体框，用于离线演示 objectRect 初始自动聚焦能力。
 */
export function buildDemoObjectRect(width: number, height: number): ObjectRect {
	const rectW = Math.round(width * 0.56);
	const rectH = Math.round(height * 0.62);
	const left = Math.round(width * 0.28);
	const top = Math.round(height * 0.19);
	return {
		left,
		top,
		width: Math.max(1, Math.min(rectW, width - left)),
		height: Math.max(1, Math.min(rectH, height - top)),
	};
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
