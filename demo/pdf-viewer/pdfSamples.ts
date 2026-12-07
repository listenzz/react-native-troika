import FileSystem, { Dirs, joinPath, toFileUri } from '@sdcx/file-system';

export interface OnlinePdfSample {
	id: string;
	title: string;
	subtitle: string;
	url: string;
	badge: string;
}

export const ONLINE_PDF_SAMPLES = {
	tracemonkey: {
		id: 'tracemonkey',
		title: 'Mozilla TraceMonkey 论文',
		subtitle: '14 页图文双栏 · 矢量图表 · 约 1.0 MB',
		url: 'https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf',
		badge: '14P',
	},
	ggplot2: {
		id: 'ggplot2',
		title: 'Posit ggplot2 宽幅速查表',
		subtitle: '1100×850 横向折页 · 密集矢量细节 · 约 1.1 MB',
		url: 'https://raw.githubusercontent.com/rstudio/cheatsheets/main/data-visualization.pdf',
		badge: '横幅',
	},
	tidyr: {
		id: 'tidyr',
		title: 'Posit tidyr 宽幅速查表',
		subtitle: '1100×850 横向折页 · 约 467 KB',
		url: 'https://raw.githubusercontent.com/rstudio/cheatsheets/main/tidyr.pdf',
		badge: '横幅',
	},
	usConstitution: {
		id: 'us_constitution',
		title: '美国宪法全文（pdf-lib 样本）',
		subtitle: '19 页纯文本长文档 · 约 390 KB',
		url: 'https://pdf-lib.js.org/assets/us_constitution.pdf',
		badge: '19P',
	},
	mixedSizes: {
		id: 'mixed_sizes',
		title: 'Mozilla 混合页面尺寸',
		subtitle: '3 页：竖版 + 超宽横幅 + 横版混合排版',
		url: 'https://raw.githubusercontent.com/mozilla/pdf.js/master/test/pdfs/sizes.pdf',
		badge: '混排',
	},
	rotation: {
		id: 'rotation',
		title: 'Mozilla 页面旋转测试',
		subtitle: '2 页：0° 与 90° 旋转页面混合',
		url: 'https://raw.githubusercontent.com/mozilla/pdf.js/master/test/pdfs/rotation.pdf',
		badge: '旋转',
	},
} as const satisfies Record<string, OnlinePdfSample>;

export type SampleId = keyof typeof ONLINE_PDF_SAMPLES;

const getCacheDir = () => joinPath(Dirs.cache, 'sdcx-pdf-demo');
const inflightDownloads = new Map<
	string,
	{
		promise: Promise<string>;
		listeners: Set<(progress: number | null) => void>;
	}
>();

async function ensureCacheDir(): Promise<string> {
	const cacheDir = getCacheDir();
	await FileSystem.mkdir(cacheDir);
	return cacheDir;
}

export async function findCachedSamplePdf(sample: OnlinePdfSample): Promise<string | undefined> {
	const targetPath = joinPath(getCacheDir(), `${sample.id}.pdf`);
	const exists = await FileSystem.exists(targetPath);
	if (!exists) {
		return undefined;
	}
	const stat = await FileSystem.stat(targetPath);
	if (stat.size > 0) {
		return toFileUri(targetPath);
	}
	await FileSystem.unlink(targetPath, { ignoreNotFound: true }).catch(() => {});
	return undefined;
}

export async function downloadSamplePdf(
	sample: OnlinePdfSample,
	onProgress?: (progress: number | null) => void,
): Promise<string> {
	const cacheDir = await ensureCacheDir();
	const targetPath = joinPath(cacheDir, `${sample.id}.pdf`);
	const exists = await FileSystem.exists(targetPath);
	if (exists) {
		const stat = await FileSystem.stat(targetPath);
		if (stat.size > 0) {
			onProgress?.(1);
			return toFileUri(targetPath);
		}
		await FileSystem.unlink(targetPath, { ignoreNotFound: true });
	}

	const existing = inflightDownloads.get(targetPath);
	if (existing) {
		if (onProgress) {
			existing.listeners.add(onProgress);
		}
		return existing.promise.finally(() => {
			if (onProgress) {
				existing.listeners.delete(onProgress);
			}
		});
	}

	const listeners = new Set<(progress: number | null) => void>();
	if (onProgress) {
		listeners.add(onProgress);
	}

	const notify = (value: number | null) => {
		listeners.forEach(cb => cb(value));
	};

	const promise = (async () => {
		notify(null);
		const res = await FileSystem.downloadFile({
			url: sample.url,
			destination: targetPath,
			atomic: true,
			progressIntervalMs: 80,
			onProgress: event => {
				if (event.progress >= 0) {
					notify(event.progress);
				}
			},
		});

		if (res.statusCode !== 200) {
			throw new Error(`HTTP ${res.statusCode}`);
		}

		notify(1);
		return toFileUri(targetPath);
	})();

	inflightDownloads.set(targetPath, { promise, listeners });
	return promise.finally(() => {
		inflightDownloads.delete(targetPath);
		listeners.clear();
	});
}

export async function createCorruptPdfFile(): Promise<string> {
	const cacheDir = await ensureCacheDir();
	const corruptPath = joinPath(cacheDir, 'corrupt-sample.pdf');
	await FileSystem.writeFile(corruptPath, 'NOT_A_VALID_PDF_CONTENT', 'utf8');
	return toFileUri(corruptPath);
}

export async function clearSamplePdfCache(): Promise<void> {
	await FileSystem.unlink(getCacheDir(), { recursive: true, ignoreNotFound: true });
}
