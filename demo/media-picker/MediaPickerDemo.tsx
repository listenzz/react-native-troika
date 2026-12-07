import React, { useCallback, useEffect, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import MediaPicker, {
	isMediaPickerError,
	type MediaAsset,
	type MediaPickerResult,
} from '@sdcx/media-picker';
import Share from '@sdcx/share';
import { Video } from '@sdcx/video';
import {
	DemoButton,
	DemoPanel,
	DemoPill,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';
import { ensureSampleImageUri, formatBytes } from '../image-crop/sampleImage';
import type { ImageCropPageResult } from '../image-crop/ImageCropPage';
import { useToast } from '../overlay/Toast';

interface LogEntry {
	id: number;
	kind: 'info' | 'ok' | 'err';
	text: string;
}

function formatDuration(seconds?: number): string {
	if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) {
		return '0:00';
	}
	const total = Math.round(seconds);
	const mins = Math.floor(total / 60);
	const secs = total % 60;
	return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatError(error: unknown): string {
	const code = isMediaPickerError(error) ? `[${error.code}] ` : '';
	const message = error instanceof Error ? error.message : String(error);
	return `${code}${message}`;
}

function MediaPickerDemo({ navigator }: NavigationProps) {
	const toast = useToast();
	const [cameraAvailable, setCameraAvailable] = useState<boolean | null>(null);
	const [assets, setAssets] = useState<MediaAsset[]>([]);
	const [activeIndex, setActiveIndex] = useState(0);
	const [videoPaused, setVideoPaused] = useState(false);
	const [busy, setBusy] = useState(false);
	const [logs, setLogs] = useState<LogEntry[]>([]);

	const appendLog = useCallback((kind: LogEntry['kind'], text: string) => {
		setLogs(prev => [{ id: Date.now() + Math.random(), kind, text }, ...prev].slice(0, 14));
	}, []);

	useEffect(() => {
		let mounted = true;
		MediaPicker.isCameraAvailable()
			.then(available => {
				if (mounted) {
					setCameraAvailable(available);
					appendLog(
						'info',
						`环境就绪 · ${Platform.OS} · 相机${available ? '可用' : '不可用（模拟器或无硬件）'}`,
					);
				}
			})
			.catch(err => {
				if (mounted) {
					setCameraAvailable(false);
					appendLog('err', `检测相机失败：${formatError(err)}`);
				}
			});
		return () => {
			mounted = false;
		};
	}, [appendLog]);

	const activeAsset = assets[activeIndex] ?? assets[0] ?? null;

	const runPickerTask = useCallback(
		async (label: string, task: () => Promise<MediaPickerResult>) => {
			setBusy(true);
			const start = Date.now();
			try {
				const res = await task();
				const elapsed = Date.now() - start;
				if (res.canceled) {
					appendLog('info', `${label}：用户已取消（${elapsed} ms）`);
					return;
				}
				setAssets(res.assets);
				setActiveIndex(0);
				setVideoPaused(false);
				const summary = res.assets
					.map((item, idx) => {
						const dim = `${item.width}×${item.height}`;
						const extra =
							item.mediaType === 'video'
								? ` · ${formatDuration(item.duration)}`
								: item.exifOrientation && item.exifOrientation > 1
									? ` · EXIF ${item.exifOrientation}`
									: '';
						return `#${idx + 1} ${item.fileName} (${dim}, ${formatBytes(item.fileSize)}${extra})`;
					})
					.join('；');
				appendLog('ok', `${label}成功（${res.assets.length} 项 · ${elapsed} ms）：${summary}`);
			} catch (error) {
				const msg = formatError(error);
				appendLog('err', `${label}失败：${msg}`);
				if (isMediaPickerError(error, 'ECAMERA_UNAVAILABLE')) {
					toast.text('当前设备无可用相机（模拟器常见）');
				} else if (isMediaPickerError(error, 'EPERMISSION')) {
					toast.text('权限被拒绝，请在系统设置中开启');
				} else if (isMediaPickerError(error, 'ECONFIGURATION')) {
					toast.text('缺少 iOS Info.plist 权限说明键');
				} else if (isMediaPickerError(error, 'EBUSY')) {
					toast.text('已有进行中的媒体选择会话');
				} else {
					toast.text(msg);
				}
			} finally {
				setBusy(false);
			}
		},
		[appendLog, toast],
	);

	const handlePickSinglePhoto = useCallback(() => {
		runPickerTask('单选照片', () =>
			MediaPicker.pickMedia({
				mediaType: 'photo',
				selectionLimit: 1,
			}),
		);
	}, [runPickerTask]);

	const handlePickMultiPhotos = useCallback(() => {
		runPickerTask('有序多选（最多 4 张）', () =>
			MediaPicker.pickMedia({
				mediaType: 'photo',
				selectionLimit: 4,
				orderedSelection: true,
			}),
		);
	}, [runPickerTask]);

	const handlePickMixed = useCallback(() => {
		runPickerTask('混选图/视频（含封面）', () =>
			MediaPicker.pickMedia({
				mediaType: 'mixed',
				selectionLimit: 4,
				orderedSelection: true,
				includeVideoThumbnail: true,
				videoThumbnailMaxSize: 640,
			}),
		);
	}, [runPickerTask]);

	const handlePickVideo = useCallback(() => {
		runPickerTask('单选视频', () =>
			MediaPicker.pickMedia({
				mediaType: 'video',
				selectionLimit: 1,
				includeVideoThumbnail: true,
			}),
		);
	}, [runPickerTask]);

	const handlePickCompressed = useCallback(() => {
		runPickerTask('限幅 1080px + JPEG 压缩', () =>
			MediaPicker.pickMedia({
				mediaType: 'photo',
				selectionLimit: 1,
				maxWidth: 1080,
				maxHeight: 1080,
				quality: 0.75,
				normalizeOrientation: true,
				convertHeicToJpeg: true,
			}),
		);
	}, [runPickerTask]);

	const handleCapturePhoto = useCallback(() => {
		runPickerTask('后置拍照', () =>
			MediaPicker.captureMedia({
				mediaType: 'photo',
				cameraDevice: 'back',
				normalizeOrientation: true,
			}),
		);
	}, [runPickerTask]);

	const handleCaptureSelfieAndSave = useCallback(() => {
		runPickerTask('前置自拍并回存相册', () =>
			MediaPicker.captureMedia({
				mediaType: 'photo',
				cameraDevice: 'front',
				normalizeOrientation: true,
				saveToAlbum: true,
			}),
		);
	}, [runPickerTask]);

	const handleCaptureVideo = useCallback(() => {
		runPickerTask('录像（限 15 秒）', () =>
			MediaPicker.captureMedia({
				mediaType: 'video',
				durationLimit: 15,
				videoQuality: 'high',
				includeVideoThumbnail: true,
			}),
		);
	}, [runPickerTask]);

	const handleSaveAssetToLibrary = useCallback(
		async (album?: string) => {
			if (!activeAsset) {
				return;
			}
			const targetLabel = album ? `相簿「${album}」` : '默认相册';
			setBusy(true);
			try {
				const saved = await MediaPicker.saveToLibrary(activeAsset.path, {
					mediaType: activeAsset.mediaType,
					album,
					fileName: activeAsset.fileName,
				});
				appendLog(
					'ok',
					`已保存到${targetLabel} · assetId=${saved.assetId ?? '-'} · uri=${saved.uri ?? '-'}`,
				);
				toast.text(`已保存到${targetLabel}`);
			} catch (error) {
				const msg = formatError(error);
				appendLog('err', `保存到${targetLabel}失败：${msg}`);
				toast.text(msg);
			} finally {
				setBusy(false);
			}
		},
		[activeAsset, appendLog, toast],
	);

	const handleSaveSampleToLibrary = useCallback(
		async (album?: string) => {
			const targetLabel = album ? `相簿「${album}」` : '默认相册';
			setBusy(true);
			try {
				const sampleUri = await ensureSampleImageUri();
				const saved = await MediaPicker.saveToLibrary(sampleUri, {
					mediaType: 'photo',
					album,
					fileName: 'sdcx-media-picker-sample.jpg',
				});
				appendLog(
					'ok',
					`内置示例图已写入${targetLabel} · assetId=${saved.assetId ?? '-'}`,
				);
				toast.text(`示例图已写入${targetLabel}`);
			} catch (error) {
				const msg = formatError(error);
				appendLog('err', `写入示例图失败：${msg}`);
				toast.text(msg);
			} finally {
				setBusy(false);
			}
		},
		[appendLog, toast],
	);

	const handleOpenCrop = useCallback(async () => {
		if (!activeAsset || activeAsset.mediaType !== 'photo') {
			return;
		}
		const navResult = await navigator.push<'ImageCropPage', ImageCropPageResult>(
			'ImageCropPage',
			{
				fileUri: activeAsset.uri,
				cropStyle: 'default',
				title: '联动裁剪',
			},
		);
		if (navResult.status === 'ok' && navResult.data) {
			appendLog(
				'ok',
				`联动 @sdcx/image-crop 完成：${Math.round(navResult.data.width)}×${Math.round(navResult.data.height)} px`,
			);
			toast.text('裁剪完成');
		}
	}, [activeAsset, appendLog, navigator, toast]);

	const handleShareActive = useCallback(async () => {
		if (!activeAsset) {
			return;
		}
		try {
			const res = await Share.share({
				title: activeAsset.fileName,
				file: {
					path: activeAsset.path,
					mimeType: activeAsset.mimeType,
					filename: activeAsset.fileName,
				},
			});
			appendLog('info', `联动 @sdcx/share：action=${res.action}`);
		} catch (error) {
			appendLog('err', `分享失败：${formatError(error)}`);
		}
	}, [activeAsset, appendLog]);

	const handleClearCache = useCallback(async () => {
		try {
			await MediaPicker.clearCache();
			setAssets([]);
			setActiveIndex(0);
			appendLog('ok', '已清空 sdcx-media-picker 临时缓存目录');
			toast.text('缓存已清空');
		} catch (error) {
			appendLog('err', `清空缓存失败：${formatError(error)}`);
		}
	}, [appendLog, toast]);

	const handleVerifyMissingFileError = useCallback(async () => {
		try {
			await MediaPicker.saveToLibrary('/non-existent/sdcx-missing-file.jpg');
			appendLog('err', '预期应抛出 ENOENT，但未抛出');
		} catch (error) {
			if (isMediaPickerError(error, 'ENOENT')) {
				appendLog('ok', `ENOENT 边界校验通过：${formatError(error)}`);
			} else {
				appendLog('err', `返回非预期错误码：${formatError(error)}`);
			}
		}
	}, [appendLog]);

	const handleVerifyBusyGuard = useCallback(async () => {
		const first = MediaPicker.pickMedia({ mediaType: 'photo', selectionLimit: 1 });
		try {
			await MediaPicker.pickMedia({ mediaType: 'photo', selectionLimit: 1 });
			appendLog('err', '并发调用未被拦截');
		} catch (error) {
			if (isMediaPickerError(error, 'EBUSY')) {
				appendLog('ok', `EBUSY 并发护栏校验通过：${formatError(error)}`);
			} else {
				appendLog('err', `并发调用返回非预期错误：${formatError(error)}`);
			}
		}
		try {
			const res = await first;
			if (!res.canceled && res.assets.length > 0) {
				setAssets(res.assets);
				setActiveIndex(0);
			}
		} catch {
			// Ignore first call error after busy check
		}
	}, [appendLog]);

	return (
		<DemoScreen
			title="MediaPicker"
			subtitle="零三方依赖 TurboModule · 免读权限相册选择、系统拍摄与回存"
			eyebrow="Media">
			<DemoPanel style={styles.statusPanel}>
				<View style={styles.statusRow}>
					<Text style={styles.statusLabel}>平台底座</Text>
					<Text style={styles.statusValue}>
						{Platform.OS === 'ios'
							? 'PHPicker + UIImagePicker + PHPhotoLibrary'
							: 'Jetpack PickVisualMedia + Camera + MediaStore'}
					</Text>
				</View>
				<View style={styles.statusPills}>
					<DemoPill
						label={
							cameraAvailable === null
								? '相机检测中...'
								: cameraAvailable
									? '相机可用'
									: '无相机硬件'
						}
						color={cameraAvailable ? '#15803D' : demoTheme.colors.muted}
					/>
					<DemoPill label="免 READ_MEDIA_* 权限" color={demoTheme.colors.brand} />
					<DemoPill label="沙盒 file:// 输出" color="#0369A1" />
				</View>
			</DemoPanel>

			{activeAsset ? (
				<>
					<DemoSectionTitle
						title={`当前媒体（${assets.length} 项）`}
						meta={activeAsset.mediaType === 'video' ? 'Video' : 'Photo'}
					/>
					<DemoPanel style={styles.previewPanel}>
						<View style={styles.stageWrap}>
							{activeAsset.mediaType === 'video' ? (
								<Pressable
									style={styles.videoStage}
									onPress={() => setVideoPaused(prev => !prev)}>
									<Video
										source={activeAsset.uri}
										style={styles.stageMedia}
										resizeMode="contain"
										paused={videoPaused}
										repeat
									/>
									<View style={styles.videoBadge}>
										<Text style={styles.videoBadgeText}>
											{videoPaused ? '已暂停 · 点击播放' : '播放中 · 点击暂停'}
										</Text>
									</View>
								</Pressable>
							) : (
								<Image
									source={{ uri: activeAsset.uri }}
									style={styles.stageMedia}
									resizeMode="contain"
								/>
							)}
						</View>

						{assets.length > 1 ? (
							<View style={styles.stripRow}>
								{assets.map((item, idx) => {
									const selected = idx === activeIndex;
									const previewUri =
										item.mediaType === 'video'
											? item.thumbnailUri || item.uri
											: item.uri;
									return (
										<Pressable
											key={`${item.path}-${idx}`}
											onPress={() => {
												setActiveIndex(idx);
												setVideoPaused(false);
											}}
											style={[
												styles.thumbItem,
												selected && styles.thumbItemActive,
											]}>
											<Image
												source={{ uri: previewUri }}
												style={styles.thumbImage}
												resizeMode="cover"
											/>
											<View style={styles.orderBadge}>
												<Text style={styles.orderBadgeText}>{idx + 1}</Text>
											</View>
											{item.mediaType === 'video' ? (
												<View style={styles.durationChip}>
													<Text style={styles.durationChipText}>
														{formatDuration(item.duration)}
													</Text>
												</View>
											) : null}
										</Pressable>
									);
								})}
							</View>
						) : null}

						<View style={styles.metaGrid}>
							<MetaCell label="文件名" value={activeAsset.fileName} />
							<MetaCell
								label="正向尺寸"
								value={`${activeAsset.width} × ${activeAsset.height} px`}
							/>
							<MetaCell label="体积" value={formatBytes(activeAsset.fileSize)} />
							<MetaCell label="MIME" value={activeAsset.mimeType} />
							{activeAsset.mediaType === 'photo' ? (
								<MetaCell
									label="EXIF 朝向"
									value={`Orientation ${activeAsset.exifOrientation ?? 1}`}
								/>
							) : (
								<MetaCell
									label="视频时长"
									value={`${formatDuration(activeAsset.duration)}${
										activeAsset.thumbnailUri ? ' · 已生成封面' : ''
									}`}
								/>
							)}
						</View>

						<View style={styles.actionWrap}>
							{activeAsset.mediaType === 'photo' ? (
								<DemoButton
									title="联动裁剪"
									onPress={handleOpenCrop}
									style={styles.actionBtn}
								/>
							) : null}
							<DemoButton
								title="系统分享"
								variant="secondary"
								onPress={handleShareActive}
								style={styles.actionBtn}
							/>
							<DemoButton
								title="存入默认相册"
								variant="outline"
								disabled={busy}
								onPress={() => handleSaveAssetToLibrary()}
								style={styles.actionBtn}
							/>
							<DemoButton
								title="存入 MyUiDemo 相簿"
								variant="outline"
								disabled={busy}
								onPress={() => handleSaveAssetToLibrary('MyUiDemo')}
								style={styles.actionBtn}
							/>
						</View>
					</DemoPanel>
				</>
			) : null}

			<DemoSectionTitle title="系统相册选择" meta="零读权限" />
			<DemoPanel style={styles.buttonGrid}>
				<DemoButton
					title="单选照片（原图）"
					disabled={busy}
					onPress={handlePickSinglePhoto}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="有序多选（最多 4 张）"
					variant="secondary"
					disabled={busy}
					onPress={handlePickMultiPhotos}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="混选图/视频（含封面）"
					variant="secondary"
					disabled={busy}
					onPress={handlePickMixed}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="仅选视频（联动播放）"
					variant="outline"
					disabled={busy}
					onPress={handlePickVideo}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="选图限幅 1080px + JPEG 75%"
					variant="outline"
					disabled={busy}
					onPress={handlePickCompressed}
					style={styles.fullBtn}
				/>
			</DemoPanel>

			<DemoSectionTitle title="系统相机拍摄" meta="Camera" />
			<DemoPanel style={styles.buttonGrid}>
				<DemoButton
					title="后置拍照"
					disabled={busy}
					onPress={handleCapturePhoto}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="前置自拍 + 回存"
					variant="secondary"
					disabled={busy}
					onPress={handleCaptureSelfieAndSave}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="拍摄视频（限 15s + 封面）"
					variant="outline"
					disabled={busy}
					onPress={handleCaptureVideo}
					style={styles.fullBtn}
				/>
			</DemoPanel>

			<DemoSectionTitle title="回存系统相册" meta="saveToLibrary" />
			<DemoPanel style={styles.buttonGrid}>
				<DemoButton
					title="写入示例图到默认相册"
					variant="secondary"
					disabled={busy}
					onPress={() => handleSaveSampleToLibrary()}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="写入到 MyUiDemo 相簿"
					variant="outline"
					disabled={busy}
					onPress={() => handleSaveSampleToLibrary('MyUiDemo')}
					style={styles.gridBtn}
				/>
			</DemoPanel>

			<DemoSectionTitle title="边界自检与缓存管理" meta="Diagnostics" />
			<DemoPanel style={styles.buttonGrid}>
				<DemoButton
					title="验证 ENOENT 错误码"
					variant="outline"
					disabled={busy}
					onPress={handleVerifyMissingFileError}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="验证 EBUSY 并发锁"
					variant="outline"
					disabled={busy}
					onPress={handleVerifyBusyGuard}
					style={styles.gridBtn}
				/>
				<DemoButton
					title="清空临时缓存（clearCache）"
					variant="secondary"
					disabled={busy}
					onPress={handleClearCache}
					style={styles.fullBtn}
				/>
			</DemoPanel>

			<DemoSectionTitle title="执行日志" meta={`${logs.length} 条`} />
			<DemoPanel style={styles.logPanel}>
				{logs.length === 0 ? (
					<Text style={styles.logEmpty}>点击上方按钮开始验证各项能力</Text>
				) : (
					logs.map(entry => (
						<Text
							key={entry.id}
							style={[
								styles.logText,
								entry.kind === 'ok' && styles.logOk,
								entry.kind === 'err' && styles.logErr,
							]}>
							{entry.text}
						</Text>
					))
				)}
			</DemoPanel>
		</DemoScreen>
	);
}

function MetaCell({ label, value }: { label: string; value: string }) {
	return (
		<View style={styles.metaCell}>
			<Text style={styles.metaLabel}>{label}</Text>
			<Text style={styles.metaValue} numberOfLines={1}>
				{value}
			</Text>
		</View>
	);
}

export default withNavigationItem({})(MediaPickerDemo);

const styles = StyleSheet.create({
	statusPanel: {
		gap: 10,
	},
	statusRow: {
		gap: 3,
	},
	statusLabel: {
		fontSize: 11.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	statusValue: {
		fontSize: 13.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	statusPills: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	previewPanel: {
		gap: 12,
	},
	stageWrap: {
		height: 220,
		borderRadius: 14,
		overflow: 'hidden',
		backgroundColor: '#111216',
	},
	videoStage: {
		flex: 1,
	},
	stageMedia: {
		width: '100%',
		height: '100%',
	},
	videoBadge: {
		position: 'absolute',
		right: 10,
		bottom: 10,
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: 'rgba(0, 0, 0, 0.62)',
	},
	videoBadgeText: {
		color: '#FFFFFF',
		fontSize: 11.5,
		fontWeight: '600',
	},
	stripRow: {
		flexDirection: 'row',
		gap: 8,
	},
	thumbItem: {
		width: 64,
		height: 64,
		borderRadius: 10,
		overflow: 'hidden',
		borderWidth: 2,
		borderColor: 'transparent',
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	thumbItemActive: {
		borderColor: demoTheme.colors.brand,
	},
	thumbImage: {
		width: '100%',
		height: '100%',
	},
	orderBadge: {
		position: 'absolute',
		top: 4,
		left: 4,
		minWidth: 18,
		height: 18,
		borderRadius: 9,
		backgroundColor: demoTheme.colors.brand,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 4,
	},
	orderBadgeText: {
		color: '#FFFFFF',
		fontSize: 10.5,
		fontWeight: '700',
	},
	durationChip: {
		position: 'absolute',
		right: 4,
		bottom: 4,
		paddingHorizontal: 4,
		paddingVertical: 1,
		borderRadius: 4,
		backgroundColor: 'rgba(0, 0, 0, 0.68)',
	},
	durationChipText: {
		color: '#FFFFFF',
		fontSize: 9.5,
		fontWeight: '600',
	},
	metaGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
	},
	metaCell: {
		minWidth: '45%',
		flexGrow: 1,
		gap: 2,
	},
	metaLabel: {
		fontSize: 11,
		color: demoTheme.colors.muted,
	},
	metaValue: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	actionWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	actionBtn: {
		flexGrow: 1,
		minWidth: '46%',
	},
	buttonGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
	},
	gridBtn: {
		flexGrow: 1,
		minWidth: '46%',
	},
	fullBtn: {
		width: '100%',
	},
	logPanel: {
		gap: 6,
	},
	logEmpty: {
		fontSize: 12.5,
		color: demoTheme.colors.muted,
	},
	logText: {
		fontSize: 12,
		lineHeight: 17,
		color: demoTheme.colors.textSecondary,
	},
	logOk: {
		color: '#15803D',
	},
	logErr: {
		color: '#DC2626',
	},
});
