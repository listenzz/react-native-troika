import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NavigationProps, RESULT_OK, withNavigationItem } from 'hybrid-navigation';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pickMedia } from '@sdcx/media-picker';
import ImageCropView, {
	type ImageCropViewInstance,
	type ImageInfo,
	type ObjectRect,
} from '@sdcx/image-crop';
import { DemoTopBar, demoTheme } from '../components/DemoKit';
import { useToast } from '../overlay/Toast';

export interface ImageCropPageResult {
	uri: string;
	width: number;
	height: number;
	isCircular: boolean;
	isTransparentCircle: boolean;
	formatLabel: string;
	elapsedMs: number;
}

interface Props extends NavigationProps {
	fileUri: string;
	cropStyle?: 'circular' | 'default';
	initialAspectRatio?: number;
	objectRect?: ObjectRect;
	title?: string;
}

const ASPECT_OPTIONS: Array<{ label: string; value?: number }> = [
	{ label: '自由', value: undefined },
	{ label: '1:1', value: 1 },
	{ label: '4:3', value: 4 / 3 },
	{ label: '3:4', value: 3 / 4 },
	{ label: '16:9', value: 16 / 9 },
];

function ImageCropPage({
	fileUri: initialFileUri,
	cropStyle = 'default',
	initialAspectRatio,
	objectRect: initialObjectRect,
	title,
	navigator,
}: Props) {
	const cropViewRef = useRef<ImageCropViewInstance>(null);
	const mountedRef = useRef(true);
	const toast = useToast();

	const isCircular = cropStyle === 'circular';

	const [activeUri, setActiveUri] = useState(initialFileUri);
	const [activeObjectRect, setActiveObjectRect] = useState<ObjectRect | undefined>(
		initialObjectRect,
	);
	const [aspectRatio, setAspectRatio] = useState<number | undefined>(initialAspectRatio);
	const [resetNonce, setResetNonce] = useState(0);
	const [circularClip, setCircularClip] = useState(false);
	const [limitAvatarSize, setLimitAvatarSize] = useState(isCircular);
	const [imageMeta, setImageMeta] = useState<string | undefined>(undefined);
	const [cropping, setCropping] = useState(false);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	useEffect(() => {
		if (resetNonce > 0) {
			cropViewRef.current?.reset();
		}
	}, [resetNonce]);

	const handleSwitchPhoto = useCallback(async () => {
		try {
			const result = await pickMedia({
				selectionLimit: 1,
				mediaType: 'photo',
			});
			if (result.canceled) {
				return;
			}
			const nextUri = result.assets[0]?.uri;
			if (nextUri) {
				setImageMeta(undefined);
				setActiveObjectRect(undefined);
				setActiveUri(nextUri);
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			toast.text(`选图失败：${message}`);
		}
	}, [toast]);

	const handleCropPress = useCallback(async () => {
		if (cropping) {
			return;
		}
		setCropping(true);
		const startAt = Date.now();
		try {
			const result = await cropViewRef.current?.crop();
			if (!result || !mountedRef.current) {
				return;
			}
			const elapsedMs = Date.now() - startAt;
			const isTransparentCircle = isCircular && circularClip;
			const formatLabel = isTransparentCircle
				? 'PNG · 透明圆形'
				: isCircular
					? 'JPEG · 1:1 头像'
					: 'JPEG';

			const payload: ImageCropPageResult = {
				uri: result.uri,
				width: result.width,
				height: result.height,
				isCircular,
				isTransparentCircle,
				formatLabel,
				elapsedMs,
			};

			navigator.setResult(RESULT_OK, payload);
			navigator.pop();
		} catch (err) {
			if (mountedRef.current) {
				const message = err instanceof Error ? err.message : String(err);
				toast.text(message || '图片处理失败');
			}
		} finally {
			if (mountedRef.current) {
				setCropping(false);
			}
		}
	}, [circularClip, cropping, isCircular, navigator, toast]);

	const handleRotateCCW = useCallback(() => {
		cropViewRef.current?.rotate(-90);
	}, []);

	const handleRotateCW = useCallback(() => {
		cropViewRef.current?.rotate(90);
	}, []);

	const handleResetPress = useCallback(() => {
		if (aspectRatio !== initialAspectRatio) {
			setAspectRatio(initialAspectRatio);
			setResetNonce(n => n + 1);
		} else {
			cropViewRef.current?.reset();
		}
	}, [aspectRatio, initialAspectRatio]);

	const handleReady = useCallback((info: ImageInfo) => {
		const sizeText = `${Math.round(info.width)} × ${Math.round(info.height)} px`;
		setImageMeta(info.orientation > 1 ? `${sizeText} · EXIF ${info.orientation}` : sizeText);
	}, []);

	const handleError = useCallback(
		(error: Error) => {
			toast.text(error.message || '图片处理失败');
		},
		[toast],
	);

	return (
		<View style={styles.container}>
			<SafeAreaView edges={['top']} style={styles.topSafeArea}>
				<DemoTopBar
					title={title ?? (isCircular ? '头像裁剪' : '照片裁剪')}
					subtitle={imageMeta}
					transparent
					dark
					right={
						<Pressable
							hitSlop={8}
							style={({ pressed }) => [
								styles.topActionBtn,
								pressed && styles.pressed,
							]}
							onPress={handleSwitchPhoto}>
							<Text style={styles.topActionText}>换图</Text>
						</Pressable>
					}
				/>
			</SafeAreaView>

			<ImageCropView
				ref={cropViewRef}
				style={styles.cropView}
				fileUri={activeUri}
				cropStyle={cropStyle}
				aspectRatio={isCircular ? undefined : aspectRatio}
				objectRect={activeObjectRect}
				circularClip={isCircular && circularClip}
				maxOutputSize={isCircular && limitAvatarSize ? 1080 : 0}
				onReady={handleReady}
				onError={handleError}
			/>

			<SafeAreaView edges={['bottom']} style={styles.bottomBar}>
				{isCircular ? (
					<View style={styles.optionRow}>
						<Pressable
							style={({ pressed }) => [
								styles.optionChip,
								circularClip && styles.optionChipActive,
								pressed && styles.pressed,
							]}
							onPress={() => setCircularClip(prev => !prev)}>
							<Text
								style={[
									styles.optionChipText,
									circularClip && styles.optionChipTextActive,
								]}>
								{circularClip ? '输出：透明圆 PNG' : '输出：方形 JPG'}
							</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [
								styles.optionChip,
								limitAvatarSize && styles.optionChipActive,
								pressed && styles.pressed,
							]}
							onPress={() => setLimitAvatarSize(prev => !prev)}>
							<Text
								style={[
									styles.optionChipText,
									limitAvatarSize && styles.optionChipTextActive,
								]}>
								{limitAvatarSize ? '分辨率：≤ 1080px' : '分辨率：原尺寸'}
							</Text>
						</Pressable>
					</View>
				) : (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.ratioScrollContent}>
						{ASPECT_OPTIONS.map(option => {
							const active = aspectRatio === option.value;
							return (
								<Pressable
									key={option.label}
									style={({ pressed }) => [
										styles.optionChip,
										active && styles.optionChipActive,
										pressed && styles.pressed,
									]}
									onPress={() => setAspectRatio(option.value)}>
									<Text
										style={[
											styles.optionChipText,
											active && styles.optionChipTextActive,
										]}>
										{option.label}
									</Text>
								</Pressable>
							);
						})}
					</ScrollView>
				)}

				<View style={styles.divider} />

				<View style={styles.actionRow}>
					<View style={styles.transformGroup}>
						<Pressable
							style={({ pressed }) => [
								styles.iconPill,
								pressed && styles.pressed,
							]}
							onPress={handleRotateCCW}>
							<Text style={styles.iconPillText}>↺ 左转</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [
								styles.iconPill,
								pressed && styles.pressed,
							]}
							onPress={handleRotateCW}>
							<Text style={styles.iconPillText}>↻ 右转</Text>
						</Pressable>
						<Pressable
							style={({ pressed }) => [
								styles.iconPill,
								pressed && styles.pressed,
							]}
							onPress={handleResetPress}>
							<Text style={styles.iconPillText}>重置</Text>
						</Pressable>
					</View>

					<Pressable
						disabled={cropping}
						style={({ pressed }) => [
							styles.confirmButton,
							cropping && styles.confirmButtonDisabled,
							pressed && !cropping && styles.pressed,
						]}
						onPress={handleCropPress}>
						<Text style={styles.confirmButtonText}>
							{cropping ? '处理中...' : '完成'}
						</Text>
					</Pressable>
				</View>
			</SafeAreaView>
		</View>
	);
}

export default withNavigationItem({
	statusBarStyle: 'light-content',
})(ImageCropPage);

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#0C0D10',
	},
	topSafeArea: {
		backgroundColor: '#0C0D10',
	},
	topActionBtn: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	topActionText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	cropView: {
		flex: 1,
	},
	bottomBar: {
		backgroundColor: '#14161B',
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: 'rgba(255, 255, 255, 0.1)',
		paddingTop: 12,
		paddingBottom: 12,
	},
	optionRow: {
		flexDirection: 'row',
		justifyContent: 'center',
		alignItems: 'center',
		paddingHorizontal: 16,
		gap: 10,
	},
	ratioScrollContent: {
		flexGrow: 1,
		justifyContent: 'center',
		alignItems: 'center',
		paddingHorizontal: 16,
		gap: 8,
	},
	optionChip: {
		paddingHorizontal: 14,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
	},
	optionChipActive: {
		backgroundColor: '#FFFFFF',
	},
	optionChipText: {
		color: 'rgba(255, 255, 255, 0.78)',
		fontSize: 13,
		fontWeight: '500',
	},
	optionChipTextActive: {
		color: '#111216',
		fontWeight: '600',
	},
	divider: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		marginVertical: 12,
	},
	actionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		gap: 10,
	},
	transformGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	iconPill: {
		paddingHorizontal: 12,
		paddingVertical: 9,
		borderRadius: 12,
		backgroundColor: 'rgba(255, 255, 255, 0.09)',
	},
	iconPillText: {
		color: '#F3F4F6',
		fontSize: 13,
		fontWeight: '500',
	},
	confirmButton: {
		minWidth: 92,
		paddingHorizontal: 20,
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.brand,
		alignItems: 'center',
		justifyContent: 'center',
	},
	confirmButtonDisabled: {
		opacity: 0.6,
	},
	confirmButtonText: {
		color: '#FFFFFF',
		fontSize: 15,
		fontWeight: '600',
	},
	pressed: {
		opacity: 0.7,
	},
});
