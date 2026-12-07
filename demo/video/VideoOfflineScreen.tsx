import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import { Video, type VideoRef } from '@sdcx/video';
import {
	DemoButton,
	DemoPanel,
	DemoPill,
	DemoScreen,
	demoTheme,
} from '../components/DemoKit';
import {
	clearSampleVideoCache,
	downloadDemoVideo,
	findCachedDemoVideo,
	formatVideoTime,
} from './videoSamples';

function formatBytes(bytes: number): string {
	if (bytes <= 0) {
		return '0 B';
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function VideoOfflineScreen() {
	const videoRef = useRef<VideoRef>(null);
	const abortRef = useRef<AbortController | null>(null);

	const [localUri, setLocalUri] = useState<string | null>(null);
	const [fileSize, setFileSize] = useState<number>(0);
	const [downloading, setDownloading] = useState(false);
	const [downloadProgress, setDownloadProgress] = useState(0);
	const [statusText, setStatusText] = useState('检查本地缓存…');
	const [paused, setPaused] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);

	const inspectCache = useCallback(async () => {
		const cached = await findCachedDemoVideo();
		if (cached) {
			setLocalUri(cached.uri);
			setFileSize(cached.size);
			setDownloadProgress(1);
			setStatusText('已命中本地缓存，直接零缓冲播放');
		} else {
			setLocalUri(null);
			setFileSize(0);
			setDownloadProgress(0);
			setStatusText('尚未缓存，点击下方使用 @sdcx/file-system 原子下载');
		}
	}, []);

	useEffect(() => {
		inspectCache().catch(() => {});
		return () => {
			abortRef.current?.abort();
		};
	}, [inspectCache]);

	const handleDownload = useCallback(async () => {
		if (downloading) {
			return;
		}
		const controller = new AbortController();
		abortRef.current = controller;
		setDownloading(true);
		setDownloadProgress(0);
		setStatusText('正在通过 @sdcx/file-system 下载…');
		try {
			const result = await downloadDemoVideo({
				signal: controller.signal,
				onProgress: (transferred, total, progress) => {
					setDownloadProgress(progress >= 0 ? progress : 0);
					setStatusText(
						total > 0
							? `下载中 ${formatBytes(transferred)} / ${formatBytes(total)}`
							: `已下载 ${formatBytes(transferred)}`,
					);
				},
			});
			setLocalUri(result.uri);
			setFileSize(result.size);
			setDownloadProgress(1);
			setPaused(false);
			setStatusText('下载完成，已交由 @sdcx/video 本地 file:// 播放');
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			setStatusText(`下载中止或失败：${message}`);
		} finally {
			setDownloading(false);
			abortRef.current = null;
		}
	}, [downloading]);

	const handleCancel = useCallback(() => {
		abortRef.current?.abort();
	}, []);

	const handleClear = useCallback(async () => {
		abortRef.current?.abort();
		await clearSampleVideoCache();
		setLocalUri(null);
		setFileSize(0);
		setCurrentTime(0);
		setDuration(0);
		setDownloadProgress(0);
		setStatusText('缓存已清理');
	}, []);

	return (
		<DemoScreen
			title="离线缓存播放"
			subtitle="@sdcx/file-system 原子下载 + @sdcx/video 本地 file:// 零缓冲起播"
			eyebrow="Synergy"
		>
			<DemoPanel>
				<View style={styles.headerRow}>
					<Text style={styles.panelTitle}>下载与缓存状态</Text>
					<DemoPill
						label={localUri ? formatBytes(fileSize) : downloading ? '下载中' : '未缓存'}
						color={localUri ? '#10B981' : '#6366F1'}
					/>
				</View>
				<Text style={styles.statusText}>{statusText}</Text>

				<View style={styles.progressBg}>
					<View
						style={[
							styles.progressFill,
							{ width: `${Math.round(Math.max(0, Math.min(1, downloadProgress)) * 100)}%` },
						]}
					/>
				</View>

				<View style={styles.buttonRow}>
					{downloading ? (
						<DemoButton
							title="取消下载 (AbortSignal)"
							variant="secondary"
							style={styles.flexBtn}
							onPress={handleCancel}
						/>
					) : (
						<DemoButton
							title={localUri ? '重新下载' : '原子下载到本地'}
							style={styles.flexBtn}
							onPress={handleDownload}
						/>
					)}
					<DemoButton
						title="清除缓存"
						variant="outline"
						disabled={downloading || !localUri}
						style={styles.flexBtn}
						onPress={handleClear}
					/>
				</View>
			</DemoPanel>

			<DemoPanel>
				<View style={styles.headerRow}>
					<Text style={styles.panelTitle}>本地文件播放器</Text>
					<Text style={styles.timeCopy}>
						{formatVideoTime(currentTime)} / {formatVideoTime(duration)}
					</Text>
				</View>

				<View style={styles.videoBox}>
					{localUri ? (
						<Video
							ref={videoRef}
							style={StyleSheet.absoluteFill}
							source={localUri}
							paused={paused}
							repeat
							resizeMode="contain"
							onLoad={e => setDuration(e.duration)}
							onProgress={e => setCurrentTime(e.currentTime)}
						/>
					) : (
						<View style={styles.placeholder}>
							<Text style={styles.placeholderText}>等待下载完成后自动起播</Text>
						</View>
					)}
				</View>

				{localUri ? (
					<View style={styles.buttonRow}>
						<DemoButton
							title={paused ? '继续播放' : '暂停'}
							variant="secondary"
							style={styles.flexBtn}
							onPress={() => setPaused(prev => !prev)}
						/>
						<DemoButton
							title="重播"
							variant="outline"
							style={styles.flexBtn}
							onPress={() => {
								videoRef.current?.seek(0, 0);
								setPaused(false);
							}}
						/>
					</View>
				) : null}
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(VideoOfflineScreen);

const styles = StyleSheet.create({
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 8,
	},
	panelTitle: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '700',
	},
	statusText: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginBottom: 10,
	},
	progressBg: {
		height: 6,
		borderRadius: 3,
		backgroundColor: demoTheme.colors.surfaceMuted,
		overflow: 'hidden',
		marginBottom: 14,
	},
	progressFill: {
		height: '100%',
		backgroundColor: '#10B981',
	},
	buttonRow: {
		flexDirection: 'row',
		gap: 10,
	},
	flexBtn: {
		flex: 1,
	},
	timeCopy: {
		color: demoTheme.colors.muted,
		fontSize: 12.5,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	videoBox: {
		width: '100%',
		aspectRatio: 16 / 9,
		borderRadius: 14,
		overflow: 'hidden',
		backgroundColor: '#0F1117',
		marginBottom: 12,
	},
	placeholder: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	placeholderText: {
		color: 'rgba(255,255,255,0.65)',
		fontSize: 13,
	},
});
