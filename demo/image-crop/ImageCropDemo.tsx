import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { launchImageLibrary } from 'react-native-image-picker';
import FileSystem, { stripFileUri } from '@sdcx/file-system';
import { cropImage, getImageInfo, type ImageInfo } from '@sdcx/image-crop';
import {
	DemoItem,
	DemoList,
	DemoPill,
	DemoSection,
	demoTheme,
	demoTint,
} from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import type { ImageCropPageResult } from './ImageCropPage';
import { buildDemoObjectRect, ensureSampleImageUri, formatBytes } from './sampleImage';

type ScenarioId = 'avatar' | 'free' | 'cover16x9' | 'objectRect' | 'headless';

interface ScenarioItem extends DemoItem {
	id: ScenarioId;
	title: string;
}

interface SourceImageState {
	uri: string;
	label: string;
	isSample: boolean;
	info?: ImageInfo;
}

interface CropOutputState extends ImageCropPageResult {
	fileSizeText: string;
}

const SECTIONS: Array<DemoSection<ScenarioItem>> = [
	{
		title: '交互式裁剪',
		meta: 'ImageCropView',
		data: [
			{
				id: 'avatar',
				title: '头像裁剪（圆形）',
				subtitle: '1:1 圆形遮罩，页内支持切换方形 JPG / 透明圆形 PNG 与 1080px 限幅',
				badge: '1:1',
			},
			{
				id: 'free',
				title: '照片裁剪（自由矩形）',
				subtitle: '8 手柄自由拖拽、松手自动居中放大、双指焦点缩放与 90° 旋转',
				badge: '自由',
			},
			{
				id: 'cover16x9',
				title: '固定比例封面（16:9）',
				subtitle: '锁定宽高比与四角等比调整，旋转后自动保持比例约束',
				badge: '16:9',
			},
			{
				id: 'objectRect',
				title: '主体区域预聚焦（objectRect）',
				subtitle: '带入预设主体像素框，入场自动居中放大聚焦且可继续微调',
				badge: '主体框',
			},
		],
	},
	{
		title: '无 UI 原生引擎',
		meta: 'TurboModule',
		data: [
			{
				id: 'headless',
				title: '后台直裁 1:1 缩略图',
				subtitle: '脱离组件直接调用 cropImage()，原生后台居中裁剪并限幅 720px',
				badge: 'API',
			},
		],
	},
];

function ImageCropDemo({ navigator }: NavigationProps) {
	const toast = useToast();
	const [source, setSource] = useState<SourceImageState | null>(null);
	const [cropOutput, setCropOutput] = useState<CropOutputState | null>(null);
	const [loadingSource, setLoadingSource] = useState(true);
	const [runningHeadless, setRunningHeadless] = useState(false);

	const applyCropOutput = useCallback(async (result: ImageCropPageResult) => {
		let fileSizeText = '--';
		try {
			const stat = await FileSystem.stat(stripFileUri(result.uri));
			fileSizeText = formatBytes(stat.size);
		} catch {
			fileSizeText = '--';
		}
		setCropOutput({
			...result,
			fileSizeText,
		});
	}, []);

	const loadSampleImage = useCallback(async () => {
		setLoadingSource(true);
		try {
			const uri = await ensureSampleImageUri();
			const info = await getImageInfo(uri);
			setSource({
				uri,
				label: '内置示例图',
				isSample: true,
				info,
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			toast.text(`加载示例图失败：${message}`);
		} finally {
			setLoadingSource(false);
		}
	}, [toast]);

	useEffect(() => {
		loadSampleImage();
	}, [loadSampleImage]);

	const handlePickFromAlbum = useCallback(async () => {
		const result = await launchImageLibrary({
			selectionLimit: 1,
			mediaType: 'photo',
		});
		if (result.didCancel) {
			return;
		}
		if (result.errorMessage) {
			toast.text(result.errorMessage);
			return;
		}
		const asset = result.assets?.[0];
		if (!asset?.uri) {
			return;
		}

		setLoadingSource(true);
		try {
			const info = await getImageInfo(asset.uri);
			setSource({
				uri: asset.uri,
				label: asset.fileName || '相册照片',
				isSample: false,
				info,
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			toast.text(`读取图片信息失败：${message}`);
		} finally {
			setLoadingSource(false);
		}
	}, [toast]);

	const handleUseOutputAsSource = useCallback(async () => {
		if (!cropOutput) {
			return;
		}
		setLoadingSource(true);
		try {
			const info = await getImageInfo(cropOutput.uri);
			setSource({
				uri: cropOutput.uri,
				label: '上次裁剪成图',
				isSample: false,
				info,
			});
			toast.text('已设为当前素材，可继续二次裁剪');
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			toast.text(`读取成图失败：${message}`);
		} finally {
			setLoadingSource(false);
		}
	}, [cropOutput, toast]);

	const openCropPage = useCallback(
		async (params: Record<string, unknown>) => {
			const navResult = await navigator.push<'ImageCropPage', ImageCropPageResult>(
				'ImageCropPage',
				params,
			);
			if (navResult.status === 'ok' && navResult.data) {
				await applyCropOutput(navResult.data);
			}
		},
		[applyCropOutput, navigator],
	);

	const handleItemPress = useCallback(
		async (item: ScenarioItem) => {
			if (loadingSource || runningHeadless) {
				return;
			}
			const activeSource = source;
			if (!activeSource) {
				await loadSampleImage();
				return;
			}

			if (item.id === 'avatar') {
				await openCropPage({
					fileUri: activeSource.uri,
					cropStyle: 'circular',
					title: '头像裁剪',
				});
				return;
			}

			if (item.id === 'free') {
				await openCropPage({
					fileUri: activeSource.uri,
					cropStyle: 'default',
					title: '自由裁剪',
				});
				return;
			}

			if (item.id === 'cover16x9') {
				await openCropPage({
					fileUri: activeSource.uri,
					cropStyle: 'default',
					initialAspectRatio: 16 / 9,
					title: '16:9 封面裁剪',
				});
				return;
			}

			if (item.id === 'objectRect') {
				const info = activeSource.info ?? (await getImageInfo(activeSource.uri));
				const rect = buildDemoObjectRect(info.width, info.height);
				await openCropPage({
					fileUri: activeSource.uri,
					cropStyle: 'default',
					objectRect: rect,
					title: '主体预聚焦',
				});
				return;
			}

			// Headless TurboModule cropImage demo
			setRunningHeadless(true);
			toast.loading('原生后台裁剪中...');
			try {
				const start = Date.now();
				const info = activeSource.info ?? (await getImageInfo(activeSource.uri));
				const side = Math.min(info.width, info.height);
				const left = Math.round((info.width - side) / 2);
				const top = Math.round((info.height - side) / 2);
				const res = await cropImage(activeSource.uri, {
					rect: { left, top, width: side, height: side },
					format: 'jpeg',
					quality: 0.9,
					maxOutputSize: 720,
				});
				const elapsedMs = Date.now() - start;
				toast.hide();
				await applyCropOutput({
					uri: res.uri,
					width: res.width,
					height: res.height,
					isCircular: false,
					isTransparentCircle: false,
					formatLabel: 'JPEG · 无 UI 直裁',
					elapsedMs,
				});
				toast.text(`后台裁剪完成（${elapsedMs} ms）`);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				toast.text(`裁剪失败：${message}`);
			} finally {
				setRunningHeadless(false);
			}
		},
		[applyCropOutput, loadSampleImage, loadingSource, openCropPage, runningHeadless, source, toast],
	);

	const headerContent = useMemo(() => {
		const metaText = source?.info
			? `${Math.round(source.info.width)} × ${Math.round(source.info.height)} px${
					source.info.orientation > 1 ? ` · EXIF ${source.info.orientation}` : ''
				}`
			: '准备素材中...';

		return (
			<View style={styles.headerStack}>
				<View style={styles.sourceCard}>
					<View style={styles.thumbWrap}>
						{source?.uri ? (
							<Image
								source={{ uri: source.uri }}
								style={styles.thumb}
								resizeMode="cover"
							/>
						) : (
							<ActivityIndicator size="small" color={demoTheme.colors.muted} />
						)}
					</View>
					<View style={styles.sourceInfo}>
						<Text style={styles.sourceEyebrow}>当前演示素材</Text>
						<Text style={styles.sourceTitle} numberOfLines={1}>
							{source ? source.label : '加载中...'}
						</Text>
						<Text style={styles.sourceMeta} numberOfLines={1}>
							{metaText}
						</Text>
					</View>
					<View style={styles.sourceActions}>
						<Pressable
							style={({ pressed }) => [
								styles.pickButton,
								pressed && styles.buttonPressed,
							]}
							onPress={handlePickFromAlbum}>
							<Text style={styles.pickButtonText}>选相册图</Text>
						</Pressable>
						{source && !source.isSample ? (
							<Pressable
								style={({ pressed }) => [
									styles.secondaryChip,
									pressed && styles.buttonPressed,
								]}
								onPress={loadSampleImage}>
								<Text style={styles.secondaryChipText}>用内置图</Text>
							</Pressable>
						) : null}
					</View>
				</View>

				{cropOutput ? (
					<View style={styles.resultCard}>
						<View style={styles.resultHeader}>
							<View style={styles.resultTitleGroup}>
								<Text style={styles.resultTitle}>最近裁剪结果</Text>
								<DemoPill
									label={cropOutput.formatLabel}
									color={demoTheme.colors.brand}
								/>
							</View>
							<View style={styles.resultActions}>
								<Pressable
									style={({ pressed }) => [
										styles.secondaryChip,
										pressed && styles.buttonPressed,
									]}
									onPress={handleUseOutputAsSource}>
									<Text style={styles.secondaryChipText}>设为素材</Text>
								</Pressable>
								<Pressable
									style={({ pressed }) => [
										styles.secondaryChip,
										pressed && styles.buttonPressed,
									]}
									onPress={() => setCropOutput(null)}>
									<Text style={styles.secondaryChipText}>清除</Text>
								</Pressable>
							</View>
						</View>

						<View
							style={[
								styles.resultStage,
								cropOutput.isTransparentCircle && styles.resultStageTransparent,
							]}>
							<Image
								source={{ uri: cropOutput.uri }}
								style={styles.resultImage}
								resizeMode="contain"
							/>
						</View>

						<View style={styles.resultMetaRow}>
							{cropOutput.isCircular ? (
								<Image
									source={{ uri: cropOutput.uri }}
									style={styles.avatarThumb}
									resizeMode="cover"
								/>
							) : null}
							<View style={styles.resultMetaItem}>
								<Text style={styles.resultMetaLabel}>输出尺寸</Text>
								<Text style={styles.resultMetaValue}>
									{`${Math.round(cropOutput.width)} × ${Math.round(cropOutput.height)} px`}
								</Text>
							</View>
							<View style={styles.resultMetaItem}>
								<Text style={styles.resultMetaLabel}>文件体积</Text>
								<Text style={styles.resultMetaValue}>{cropOutput.fileSizeText}</Text>
							</View>
							{cropOutput.elapsedMs > 0 ? (
								<View style={styles.resultMetaItem}>
									<Text style={styles.resultMetaLabel}>耗时</Text>
									<Text style={styles.resultMetaValue}>
										{`${cropOutput.elapsedMs} ms`}
									</Text>
								</View>
							) : null}
						</View>
					</View>
				) : null}
			</View>
		);
	}, [cropOutput, handlePickFromAlbum, handleUseOutputAsSource, loadSampleImage, source]);

	return (
		<DemoList
			title="Image Crop"
			subtitle="零三方原生依赖 TurboModule + Reanimated 裁剪体验"
			eyebrow="Media"
			sections={SECTIONS}
			headerComponent={headerContent}
			onItemPress={handleItemPress}
		/>
	);
}

export default withNavigationItem({})(ImageCropDemo);

const styles = StyleSheet.create({
	headerStack: {
		gap: 12,
		marginBottom: 8,
	},
	sourceCard: {
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		padding: 12,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 12,
	},
	thumbWrap: {
		width: 58,
		height: 58,
		borderRadius: 12,
		overflow: 'hidden',
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	thumb: {
		width: '100%',
		height: '100%',
	},
	sourceInfo: {
		flex: 1,
		minWidth: 0,
		gap: 2,
	},
	sourceEyebrow: {
		fontSize: 11,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	sourceTitle: {
		fontSize: 15,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	sourceMeta: {
		fontSize: 12,
		color: demoTheme.colors.textSecondary,
	},
	sourceActions: {
		alignItems: 'flex-end',
		gap: 6,
	},
	pickButton: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: demoTint(demoTheme.colors.brand, '14'),
	},
	pickButtonText: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.brand,
	},
	secondaryChip: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	secondaryChipText: {
		fontSize: 11,
		fontWeight: '500',
		color: demoTheme.colors.textSecondary,
	},
	resultCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		padding: 12,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 10,
	},
	resultHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	resultTitleGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		flexShrink: 1,
	},
	resultTitle: {
		fontSize: 14,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	resultActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	resultStage: {
		height: 188,
		borderRadius: 12,
		overflow: 'hidden',
		backgroundColor: demoTheme.colors.surfaceMuted,
		padding: 8,
	},
	resultStageTransparent: {
		backgroundColor: '#D1D5DB',
	},
	resultImage: {
		width: '100%',
		height: '100%',
	},
	resultMetaRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	avatarThumb: {
		width: 36,
		height: 36,
		borderRadius: 18,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	resultMetaItem: {
		gap: 2,
	},
	resultMetaLabel: {
		fontSize: 11,
		color: demoTheme.colors.muted,
	},
	resultMetaValue: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	buttonPressed: {
		opacity: 0.72,
	},
});
