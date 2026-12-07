import FileSystem, { Dirs, joinPath, toFileUri } from '@sdcx/file-system';
import type { VideoSource } from '@sdcx/video';

export interface VideoSampleItem {
	id: 'localMp4' | 'localMov' | 'remoteMp4' | 'remoteHls';
	title: string;
	subtitle: string;
	badge: string;
	source: VideoSource;
	accent: string;
}

export const LOCAL_MP4_SOURCE: VideoSource = require('./assets/ambient-loop.mp4');
export const LOCAL_MOV_SOURCE: VideoSource = require('./assets/guide-vertical.mov');

export const REMOTE_MP4_URL =
	'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';

export const REMOTE_HLS_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

export const VIDEO_SAMPLES: Record<VideoSampleItem['id'], VideoSampleItem> = {
	localMp4: {
		id: 'localMp4',
		title: '内置本地 MP4（16:9 极光循环）',
		subtitle: 'require() 本地资产 · 480×270 H.264 + AAC · 8s 零延迟起播',
		badge: 'MP4',
		source: LOCAL_MP4_SOURCE,
		accent: '#4F46E5',
	},
	localMov: {
		id: 'localMov',
		title: '内置竖版 MOV（3:4 引导片）',
		subtitle: 'QuickTime .mov · 270×360 H.264 + AAC · 6s 竖屏比例',
		badge: 'MOV',
		source: LOCAL_MOV_SOURCE,
		accent: '#0EA5E9',
	},
	remoteMp4: {
		id: 'remoteMp4',
		title: '在线 MP4（Google CDN 点播）',
		subtitle: '15s HD MP4 · 验证网络缓冲、进度条拖动与倍速播放',
		badge: '网络',
		source: {
			uri: REMOTE_MP4_URL,
		},
		accent: '#10B981',
	},
	remoteHls: {
		id: 'remoteHls',
		title: '在线 HLS（.m3u8 自适应流）',
		subtitle: 'Mux 标准 HLS 测试流 · iOS AVPlayer + Android Media3 HLS',
		badge: 'HLS',
		source: {
			uri: REMOTE_HLS_URL,
			type: 'hls',
		},
		accent: '#F59E0B',
	},
};

export type VideoSampleId = keyof typeof VIDEO_SAMPLES;

export function formatVideoTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds <= 0) {
		return '00:00';
	}
	const total = Math.floor(seconds);
	const hrs = Math.floor(total / 3600);
	const mins = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	const mm = String(mins).padStart(2, '0');
	const ss = String(secs).padStart(2, '0');
	return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

const getVideoCacheDir = () => joinPath(Dirs.cache, 'sdcx-video-demo');

export async function findCachedDemoVideo(): Promise<{ uri: string; size: number } | null> {
	const targetPath = joinPath(getVideoCacheDir(), 'for-bigger-blazes.mp4');
	const exists = await FileSystem.exists(targetPath);
	if (!exists) {
		return null;
	}
	const stat = await FileSystem.stat(targetPath);
	if (stat.size > 0) {
		return { uri: toFileUri(targetPath), size: stat.size };
	}
	await FileSystem.unlink(targetPath, { ignoreNotFound: true }).catch(() => {});
	return null;
}

export async function downloadDemoVideo(options: {
	signal?: AbortSignal;
	onProgress?: (transferred: number, total: number, progress: number) => void;
}): Promise<{ uri: string; size: number }> {
	const dir = getVideoCacheDir();
	await FileSystem.mkdir(dir);
	const targetPath = joinPath(dir, 'for-bigger-blazes.mp4');

	const res = await FileSystem.downloadFile({
		url: REMOTE_MP4_URL,
		destination: targetPath,
		atomic: true,
		signal: options.signal,
		progressIntervalMs: 80,
		onProgress: event => {
			options.onProgress?.(event.bytesTransferred, event.totalBytes, event.progress);
		},
	});

	if (res.statusCode !== 200) {
		throw new Error(`HTTP ${res.statusCode}`);
	}
	const stat = await FileSystem.stat(targetPath);
	return { uri: toFileUri(targetPath), size: stat.size };
}

export async function createCorruptVideoFile(): Promise<string> {
	const dir = getVideoCacheDir();
	await FileSystem.mkdir(dir);
	const corruptPath = joinPath(dir, 'corrupt-clip.mp4');
	await FileSystem.writeFile(corruptPath, 'NOT_A_VALID_MP4_STREAM_DATA', 'utf8');
	return toFileUri(corruptPath);
}

export async function clearSampleVideoCache(): Promise<void> {
	await FileSystem.unlink(getVideoCacheDir(), { recursive: true, ignoreNotFound: true });
}
