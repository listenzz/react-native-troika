import React, {
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	ActivityIndicator,
	LayoutChangeEvent,
	StyleSheet,
	View,
} from 'react-native';
import {
	Gesture,
	GestureDetector,
	GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
	cancelAnimation,
	Easing,
	runOnJS,
	runOnUI,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated';

import { cleanupTempFile, cropImage, getImageInfo } from './api';
import {
	clampNumber,
	clampTransform,
	computeAspectChangeCropState,
	computeBaseSize,
	computeCropPixelRect,
	computeHandleDragRect,
	computeInitialCropState,
	computeRotatedCropState,
	computeStageResizeCropState,
	computeZoomToFit,
	getEffectiveBaseSize,
	getMinScale,
	getTranslationBounds,
	rubberBand,
	type CropState,
	type DragHandle,
} from './cropMath';
import type {
	CropResult,
	ImageCropViewInstance,
	ImageCropViewProps,
	ImageInfo,
} from './types';

const SNAP_TIMING = {
	duration: 260,
	easing: Easing.out(Easing.cubic),
};

const HANDLE_HIT_SIZE = 36;
const CORNER_ARM = 20;
const CORNER_THICKNESS = 3;
const EDGE_BAR_LENGTH = 26;
const EDGE_BAR_THICKNESS = 3;
const ZOOM_TO_FIT_DELAY_MS = 380;

const EMPTY_CROP_STATE: CropState = {
	cropX: 0,
	cropY: 0,
	cropW: 0,
	cropH: 0,
	tx: 0,
	ty: 0,
	scale: 1,
};

interface HandleBarSpec {
	left: number;
	top: number;
	width: number;
	height: number;
	rounded?: boolean;
}

const HANDLE_CENTER = HANDLE_HIT_SIZE / 2;

const HANDLE_INDICATORS: Record<DragHandle, HandleBarSpec[]> = {
	topLeft: [
		{ left: HANDLE_CENTER - 1, top: HANDLE_CENTER - 1, width: CORNER_ARM, height: CORNER_THICKNESS },
		{ left: HANDLE_CENTER - 1, top: HANDLE_CENTER - 1, width: CORNER_THICKNESS, height: CORNER_ARM },
	],
	topRight: [
		{ left: HANDLE_CENTER - CORNER_ARM + 1, top: HANDLE_CENTER - 1, width: CORNER_ARM, height: CORNER_THICKNESS },
		{ left: HANDLE_CENTER - CORNER_THICKNESS + 1, top: HANDLE_CENTER - 1, width: CORNER_THICKNESS, height: CORNER_ARM },
	],
	bottomLeft: [
		{ left: HANDLE_CENTER - 1, top: HANDLE_CENTER - CORNER_THICKNESS + 1, width: CORNER_ARM, height: CORNER_THICKNESS },
		{ left: HANDLE_CENTER - 1, top: HANDLE_CENTER - CORNER_ARM + 1, width: CORNER_THICKNESS, height: CORNER_ARM },
	],
	bottomRight: [
		{ left: HANDLE_CENTER - CORNER_ARM + 1, top: HANDLE_CENTER - CORNER_THICKNESS + 1, width: CORNER_ARM, height: CORNER_THICKNESS },
		{ left: HANDLE_CENTER - CORNER_THICKNESS + 1, top: HANDLE_CENTER - CORNER_ARM + 1, width: CORNER_THICKNESS, height: CORNER_ARM },
	],
	top: [
		{
			left: HANDLE_CENTER - EDGE_BAR_LENGTH / 2,
			top: HANDLE_CENTER - EDGE_BAR_THICKNESS / 2,
			width: EDGE_BAR_LENGTH,
			height: EDGE_BAR_THICKNESS,
			rounded: true,
		},
	],
	bottom: [
		{
			left: HANDLE_CENTER - EDGE_BAR_LENGTH / 2,
			top: HANDLE_CENTER - EDGE_BAR_THICKNESS / 2,
			width: EDGE_BAR_LENGTH,
			height: EDGE_BAR_THICKNESS,
			rounded: true,
		},
	],
	left: [
		{
			left: HANDLE_CENTER - EDGE_BAR_THICKNESS / 2,
			top: HANDLE_CENTER - EDGE_BAR_LENGTH / 2,
			width: EDGE_BAR_THICKNESS,
			height: EDGE_BAR_LENGTH,
			rounded: true,
		},
	],
	right: [
		{
			left: HANDLE_CENTER - EDGE_BAR_THICKNESS / 2,
			top: HANDLE_CENTER - EDGE_BAR_LENGTH / 2,
			width: EDGE_BAR_THICKNESS,
			height: EDGE_BAR_LENGTH,
			rounded: true,
		},
	],
};

interface HandleItemProps {
	handle: DragHandle;
	cropX: SharedValue<number>;
	cropY: SharedValue<number>;
	cropW: SharedValue<number>;
	cropH: SharedValue<number>;
	tx: SharedValue<number>;
	ty: SharedValue<number>;
	scale: SharedValue<number>;
	rotDeg: SharedValue<number>;
	targetRotDeg: SharedValue<number>;
	targetState: SharedValue<CropState>;
	stageW: SharedValue<number>;
	stageH: SharedValue<number>;
	baseW0: SharedValue<number>;
	baseH0: SharedValue<number>;
	isInteracting: SharedValue<number>;
	activeGestureCount: SharedValue<number>;
	padding: number;
	minCropSize: number;
	maxZoom: number;
	lockedRatio: number;
	frameColor: string;
	onDragStart: () => void;
	onDragEnd: () => void;
}

function settleActiveTransition(params: {
	cropX: SharedValue<number>;
	cropY: SharedValue<number>;
	cropW: SharedValue<number>;
	cropH: SharedValue<number>;
	tx: SharedValue<number>;
	ty: SharedValue<number>;
	scale: SharedValue<number>;
	rotDeg: SharedValue<number>;
	targetRotDeg: SharedValue<number>;
	targetState: SharedValue<CropState>;
	stageW: SharedValue<number>;
	stageH: SharedValue<number>;
	baseW0: SharedValue<number>;
	baseH0: SharedValue<number>;
	maxZoom: number;
	clampTransformOnIdle: boolean;
}) {
	'worklet';
	const {
		cropX,
		cropY,
		cropW,
		cropH,
		tx,
		ty,
		scale,
		rotDeg,
		targetRotDeg,
		targetState,
		stageW,
		stageH,
		baseW0,
		baseH0,
		maxZoom,
		clampTransformOnIdle,
	} = params;

	const target = targetState.value;
	const targetRot = targetRotDeg.value;
	const hasStructuralTransition =
		Math.abs(rotDeg.value - targetRot) > 0.01 ||
		Math.abs(cropX.value - target.cropX) > 0.01 ||
		Math.abs(cropY.value - target.cropY) > 0.01 ||
		Math.abs(cropW.value - target.cropW) > 0.01 ||
		Math.abs(cropH.value - target.cropH) > 0.01;

	cancelAnimation(cropX);
	cancelAnimation(cropY);
	cancelAnimation(cropW);
	cancelAnimation(cropH);
	cancelAnimation(tx);
	cancelAnimation(ty);
	cancelAnimation(scale);

	if (hasStructuralTransition) {
		cancelAnimation(rotDeg);
		rotDeg.value = targetRot;
		cropX.value = target.cropX;
		cropY.value = target.cropY;
		cropW.value = target.cropW;
		cropH.value = target.cropH;
		tx.value = target.tx;
		ty.value = target.ty;
		scale.value = target.scale;
		return;
	}

	if (clampTransformOnIdle) {
		const { effBaseW, effBaseH } = getEffectiveBaseSize(baseW0.value, baseH0.value, targetRot);
		const clamped = clampTransform(
			scale.value,
			tx.value,
			ty.value,
			cropX.value,
			cropY.value,
			cropW.value,
			cropH.value,
			stageW.value / 2,
			stageH.value / 2,
			effBaseW,
			effBaseH,
			maxZoom,
		);
		scale.value = clamped.scale;
		tx.value = clamped.tx;
		ty.value = clamped.ty;
	}
}

const CropDragHandle = React.memo(function CropDragHandleComponent({
	handle,
	cropX,
	cropY,
	cropW,
	cropH,
	tx,
	ty,
	scale,
	rotDeg,
	targetRotDeg,
	targetState,
	stageW,
	stageH,
	baseW0,
	baseH0,
	isInteracting,
	activeGestureCount,
	padding,
	minCropSize,
	maxZoom,
	lockedRatio,
	frameColor,
	onDragStart,
	onDragEnd,
}: HandleItemProps) {
	const startX = useSharedValue(0);
	const startY = useSharedValue(0);
	const startW = useSharedValue(0);
	const startH = useSharedValue(0);
	const boundLeft = useSharedValue(0);
	const boundTop = useSharedValue(0);
	const boundRight = useSharedValue(0);
	const boundBottom = useSharedValue(0);

	const panGesture = useMemo(
		() =>
			Gesture.Pan()
				.minDistance(0)
				.onBegin(() => {
					settleActiveTransition({
						cropX,
						cropY,
						cropW,
						cropH,
						tx,
						ty,
						scale,
						rotDeg,
						targetRotDeg,
						targetState,
						stageW,
						stageH,
						baseW0,
						baseH0,
						maxZoom,
						clampTransformOnIdle: true,
					});

					activeGestureCount.value += 1;
					isInteracting.value = withTiming(1, { duration: 120 });
					startX.value = cropX.value;
					startY.value = cropY.value;
					startW.value = cropW.value;
					startH.value = cropH.value;

					const cx = stageW.value / 2;
					const cy = stageH.value / 2;
					const { effBaseW, effBaseH } = getEffectiveBaseSize(
						baseW0.value,
						baseH0.value,
						targetRotDeg.value,
					);
					const halfW = (effBaseW * scale.value) / 2;
					const halfH = (effBaseH * scale.value) / 2;

					boundLeft.value = Math.max(padding, cx + tx.value - halfW);
					boundTop.value = Math.max(padding, cy + ty.value - halfH);
					boundRight.value = Math.min(stageW.value - padding, cx + tx.value + halfW);
					boundBottom.value = Math.min(stageH.value - padding, cy + ty.value + halfH);

					runOnJS(onDragStart)();
				})
				.onUpdate(e => {
					const next = computeHandleDragRect({
						handle,
						startX: startX.value,
						startY: startY.value,
						startW: startW.value,
						startH: startH.value,
						dx: e.translationX,
						dy: e.translationY,
						boundLeft: boundLeft.value,
						boundTop: boundTop.value,
						boundRight: boundRight.value,
						boundBottom: boundBottom.value,
						minSize: minCropSize,
						lockedRatio,
					});
					cropX.value = next.cropX;
					cropY.value = next.cropY;
					cropW.value = next.cropW;
					cropH.value = next.cropH;
				})
				.onFinalize(() => {
					targetState.value = {
						cropX: cropX.value,
						cropY: cropY.value,
						cropW: cropW.value,
						cropH: cropH.value,
						tx: tx.value,
						ty: ty.value,
						scale: scale.value,
					};
					const remaining = Math.max(0, activeGestureCount.value - 1);
					activeGestureCount.value = remaining;
					if (remaining === 0) {
						isInteracting.value = withTiming(0, { duration: 180 });
					}
					runOnJS(onDragEnd)();
				}),
		[
			activeGestureCount,
			baseH0,
			baseW0,
			boundBottom,
			boundLeft,
			boundRight,
			boundTop,
			cropH,
			cropW,
			cropX,
			cropY,
			handle,
			isInteracting,
			lockedRatio,
			maxZoom,
			minCropSize,
			onDragEnd,
			onDragStart,
			padding,
			rotDeg,
			scale,
			stageH,
			stageW,
			startH,
			startW,
			startX,
			startY,
			targetRotDeg,
			targetState,
			tx,
			ty,
		],
	);

	const positionStyle = useAnimatedStyle(() => {
		const half = HANDLE_HIT_SIZE / 2;
		switch (handle) {
			case 'topLeft':
				return {
					transform: [
						{ translateX: cropX.value - half },
						{ translateY: cropY.value - half },
					],
				};
			case 'topRight':
				return {
					transform: [
						{ translateX: cropX.value + cropW.value - half },
						{ translateY: cropY.value - half },
					],
				};
			case 'bottomLeft':
				return {
					transform: [
						{ translateX: cropX.value - half },
						{ translateY: cropY.value + cropH.value - half },
					],
				};
			case 'bottomRight':
				return {
					transform: [
						{ translateX: cropX.value + cropW.value - half },
						{ translateY: cropY.value + cropH.value - half },
					],
				};
			case 'top':
				return {
					transform: [
						{ translateX: cropX.value + cropW.value / 2 - half },
						{ translateY: cropY.value - half },
					],
				};
			case 'bottom':
				return {
					transform: [
						{ translateX: cropX.value + cropW.value / 2 - half },
						{ translateY: cropY.value + cropH.value - half },
					],
				};
			case 'left':
				return {
					transform: [
						{ translateX: cropX.value - half },
						{ translateY: cropY.value + cropH.value / 2 - half },
					],
				};
			case 'right':
				return {
					transform: [
						{ translateX: cropX.value + cropW.value - half },
						{ translateY: cropY.value + cropH.value / 2 - half },
					],
				};
		}
	});

	return (
		<GestureDetector gesture={panGesture}>
			<Animated.View style={[styles.handleHitArea, positionStyle]}>
				{HANDLE_INDICATORS[handle].map((bar, index) => (
					<View
						key={index}
						style={[
							styles.cornerBar,
							bar.rounded && styles.edgeBarRadius,
							{
								backgroundColor: frameColor,
								left: bar.left,
								top: bar.top,
								width: bar.width,
								height: bar.height,
							},
						]}
					/>
				))}
			</Animated.View>
		</GestureDetector>
	);
});

const ImageCropView = React.forwardRef<ImageCropViewInstance, ImageCropViewProps>(
	(
		{
			style,
			fileUri,
			cropStyle = 'default',
			aspectRatio,
			objectRect,
			outputFormat,
			outputQuality = 0.9,
			maxOutputSize = 0,
			circularClip = false,
			previewMaxSize = 2048,
			showGrid,
			overlayColor = 'rgba(0, 0, 0, 0.62)',
			cropFrameColor = '#FFFFFF',
			minCropSize = 64,
			maxZoom = 6,
			padding = 24,
			onError,
			onReady,
		},
		ref,
	) => {
		const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
		const [imageInfo, setImageInfo] = useState<ImageInfo | null>(null);
		const [loading, setLoading] = useState(false);

		const mountedRef = useRef(true);
		const loadTokenRef = useRef(0);
		const tempPreviewRef = useRef<string | null>(null);
		const zoomFitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
		const isCroppingRef = useRef(false);
		const initializedKeyRef = useRef<string | null>(null);
		const prevRatioRef = useRef<number>(0);
		const prevStageRef = useRef<{
			stageW: number;
			stageH: number;
			baseW0: number;
			baseH0: number;
			padding: number;
		} | null>(null);

		const objLeft = objectRect?.left;
		const objTop = objectRect?.top;
		const objWidth = objectRect?.width;
		const objHeight = objectRect?.height;

		const onErrorRef = useRef(onError);
		onErrorRef.current = onError;
		const onReadyRef = useRef(onReady);
		onReadyRef.current = onReady;

		const isCircular = cropStyle === 'circular';
		const lockedRatio = isCircular
			? 1
			: aspectRatio && aspectRatio > 0
				? aspectRatio
				: 0;
		const effectiveShowGrid = showGrid ?? !isCircular;

		const baseSize = useMemo(
			() =>
				imageInfo && stageSize.width > 0 && stageSize.height > 0
					? computeBaseSize(
							stageSize.width,
							stageSize.height,
							padding,
							imageInfo.width,
							imageInfo.height,
						)
					: { baseW0: 0, baseH0: 0, baseScale0: 0 },
			[imageInfo, padding, stageSize.height, stageSize.width],
		);

		// Stage & image metrics in SharedValues for UI-thread worklets
		const stageW = useSharedValue(0);
		const stageH = useSharedValue(0);
		const baseW0 = useSharedValue(0);
		const baseH0 = useSharedValue(0);

		// Core animated crop & image transform SharedValues
		const cropX = useSharedValue(0);
		const cropY = useSharedValue(0);
		const cropW = useSharedValue(0);
		const cropH = useSharedValue(0);
		const tx = useSharedValue(0);
		const ty = useSharedValue(0);
		const scale = useSharedValue(1);
		const rotDeg = useSharedValue(0);

		// Authoritative settled target state (always exact 90° multiple for targetRotDeg)
		const targetRotDeg = useSharedValue(0);
		const targetState = useSharedValue<CropState>(EMPTY_CROP_STATE);
		const isInteracting = useSharedValue(0);
		const activeGestureCount = useSharedValue(0);

		// Gesture start snapshots
		const panStartTx = useSharedValue(0);
		const panStartTy = useSharedValue(0);
		const pinchStartScale = useSharedValue(1);
		const pinchStartTx = useSharedValue(0);
		const pinchStartTy = useSharedValue(0);
		const pinchStartFocalX = useSharedValue(0);
		const pinchStartFocalY = useSharedValue(0);

		const cancelZoomToFitTimer = useCallback(() => {
			if (zoomFitTimerRef.current) {
				clearTimeout(zoomFitTimerRef.current);
				zoomFitTimerRef.current = null;
			}
		}, []);

		const runZoomToFit = useCallback(() => {
			cancelZoomToFitTimer();
			runOnUI(() => {
				'worklet';
				if (
					activeGestureCount.value > 0 ||
					stageW.value <= 0 ||
					stageH.value <= 0 ||
					baseW0.value <= 0
				) {
					return;
				}
				const cur = targetState.value;
				const { effBaseW, effBaseH } = getEffectiveBaseSize(
					baseW0.value,
					baseH0.value,
					targetRotDeg.value,
				);
				const next = computeZoomToFit(
					cur.cropX,
					cur.cropY,
					cur.cropW,
					cur.cropH,
					cur.tx,
					cur.ty,
					cur.scale,
					stageW.value,
					stageH.value,
					padding,
					effBaseW,
					effBaseH,
					maxZoom,
				);
				targetState.value = next;
				cropX.value = withTiming(next.cropX, SNAP_TIMING);
				cropY.value = withTiming(next.cropY, SNAP_TIMING);
				cropW.value = withTiming(next.cropW, SNAP_TIMING);
				cropH.value = withTiming(next.cropH, SNAP_TIMING);
				tx.value = withTiming(next.tx, SNAP_TIMING);
				ty.value = withTiming(next.ty, SNAP_TIMING);
				scale.value = withTiming(next.scale, SNAP_TIMING);
			})();
		}, [
			activeGestureCount,
			baseH0,
			baseW0,
			cancelZoomToFitTimer,
			cropH,
			cropW,
			cropX,
			cropY,
			maxZoom,
			padding,
			scale,
			stageH,
			stageW,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		const scheduleZoomToFit = useCallback(() => {
			cancelZoomToFitTimer();
			zoomFitTimerRef.current = setTimeout(() => {
				zoomFitTimerRef.current = null;
				runZoomToFit();
			}, ZOOM_TO_FIT_DELAY_MS);
		}, [cancelZoomToFitTimer, runZoomToFit]);

		// Cleanup timer and temp preview file on unmount
		useEffect(() => {
			mountedRef.current = true;
			return () => {
				mountedRef.current = false;
				cancelZoomToFitTimer();
				if (tempPreviewRef.current) {
					const uriToClean = tempPreviewRef.current;
					tempPreviewRef.current = null;
					cleanupTempFile(uriToClean).catch(() => {});
				}
			};
		}, [cancelZoomToFitTimer]);

		// Load image metadata & downsampled preview via TurboModule
		useEffect(() => {
			const token = ++loadTokenRef.current;
			cancelZoomToFitTimer();
			initializedKeyRef.current = null;
			setImageInfo(null);

			runOnUI(() => {
				'worklet';
				cancelAnimation(rotDeg);
				cancelAnimation(cropX);
				cancelAnimation(cropY);
				cancelAnimation(cropW);
				cancelAnimation(cropH);
				cancelAnimation(tx);
				cancelAnimation(ty);
				cancelAnimation(scale);
				activeGestureCount.value = 0;
				isInteracting.value = 0;
				targetRotDeg.value = 0;
				targetState.value = EMPTY_CROP_STATE;
				rotDeg.value = 0;
				cropX.value = 0;
				cropY.value = 0;
				cropW.value = 0;
				cropH.value = 0;
				tx.value = 0;
				ty.value = 0;
				scale.value = 1;
			})();

			if (tempPreviewRef.current) {
				const uriToClean = tempPreviewRef.current;
				tempPreviewRef.current = null;
				cleanupTempFile(uriToClean).catch(() => {});
			}

			if (!fileUri) {
				setLoading(false);
				return;
			}

			setLoading(true);
			getImageInfo(fileUri, { previewMaxSize })
				.then(info => {
					if (token !== loadTokenRef.current || !mountedRef.current) {
						if (info.isTempPreview) {
							cleanupTempFile(info.previewUri).catch(() => {});
						}
						return;
					}
					tempPreviewRef.current = info.isTempPreview ? info.previewUri : null;
					setImageInfo(info);
					setLoading(false);
					onReadyRef.current?.(info);
				})
				.catch(err => {
					if (token !== loadTokenRef.current || !mountedRef.current) {
						return;
					}
					setImageInfo(null);
					setLoading(false);
					const error = err instanceof Error ? err : new Error(String(err));
					onErrorRef.current?.(error);
				});

			return () => {
				loadTokenRef.current += 1;
			};
		}, [
			activeGestureCount,
			cancelZoomToFitTimer,
			cropH,
			cropW,
			cropX,
			cropY,
			fileUri,
			isInteracting,
			previewMaxSize,
			rotDeg,
			scale,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		const initKey = imageInfo
			? `${imageInfo.previewUri}|${imageInfo.width}x${imageInfo.height}|${cropStyle}|${objLeft ?? ''},${objTop ?? ''},${objWidth ?? ''},${objHeight ?? ''}`
			: null;

		const computeResolvedInitialState = useCallback(() => {
			if (!imageInfo || stageSize.width <= 0 || stageSize.height <= 0) {
				return null;
			}
			const resolvedObjectRect =
				objLeft != null && objTop != null && objWidth != null && objHeight != null
					? { left: objLeft, top: objTop, width: objWidth, height: objHeight }
					: undefined;
			return computeInitialCropState({
				stageW: stageSize.width,
				stageH: stageSize.height,
				padding,
				imgW: imageInfo.width,
				imgH: imageInfo.height,
				cropStyle,
				aspectRatio,
				objectRect: resolvedObjectRect,
				minCropSize,
				maxZoom,
			});
		}, [
			aspectRatio,
			cropStyle,
			imageInfo,
			maxZoom,
			minCropSize,
			objHeight,
			objLeft,
			objTop,
			objWidth,
			padding,
			stageSize.height,
			stageSize.width,
		]);

		// Synchronize initialization, stage resize, and aspectRatio changes without wiping user rotation
		useEffect(() => {
			if (
				!imageInfo ||
				!initKey ||
				stageSize.width <= 0 ||
				stageSize.height <= 0 ||
				baseSize.baseW0 <= 0
			) {
				return;
			}

			const nextStage = {
				stageW: stageSize.width,
				stageH: stageSize.height,
				baseW0: baseSize.baseW0,
				baseH0: baseSize.baseH0,
				padding,
			};

			if (initializedKeyRef.current !== initKey) {
				const initial = computeResolvedInitialState();
				if (!initial) {
					return;
				}
				cancelZoomToFitTimer();
				initializedKeyRef.current = initKey;
				prevRatioRef.current = lockedRatio;
				prevStageRef.current = nextStage;

				const { state } = initial;
				runOnUI(() => {
					'worklet';
					cancelAnimation(rotDeg);
					cancelAnimation(cropX);
					cancelAnimation(cropY);
					cancelAnimation(cropW);
					cancelAnimation(cropH);
					cancelAnimation(tx);
					cancelAnimation(ty);
					cancelAnimation(scale);
					stageW.value = nextStage.stageW;
					stageH.value = nextStage.stageH;
					baseW0.value = nextStage.baseW0;
					baseH0.value = nextStage.baseH0;
					activeGestureCount.value = 0;
					isInteracting.value = 0;
					targetRotDeg.value = 0;
					targetState.value = state;
					rotDeg.value = 0;
					cropX.value = state.cropX;
					cropY.value = state.cropY;
					cropW.value = state.cropW;
					cropH.value = state.cropH;
					tx.value = state.tx;
					ty.value = state.ty;
					scale.value = state.scale;
				})();
				return;
			}

			const prevStage = prevStageRef.current;
			const stageChanged =
				prevStage != null &&
				(prevStage.stageW !== nextStage.stageW ||
					prevStage.stageH !== nextStage.stageH ||
					prevStage.baseW0 !== nextStage.baseW0 ||
					prevStage.baseH0 !== nextStage.baseH0 ||
					prevStage.padding !== nextStage.padding);
			const ratioChanged = prevRatioRef.current !== lockedRatio;

			if (!stageChanged && !ratioChanged) {
				return;
			}

			cancelZoomToFitTimer();
			prevStageRef.current = nextStage;
			prevRatioRef.current = lockedRatio;

			if (stageChanged && prevStage) {
				runOnUI(() => {
					'worklet';
					const cur = targetState.value;
					const rot = targetRotDeg.value;
					let next = computeStageResizeCropState({
						cropX: cur.cropX,
						cropY: cur.cropY,
						cropW: cur.cropW,
						cropH: cur.cropH,
						tx: cur.tx,
						ty: cur.ty,
						scale: cur.scale,
						rotDeg: rot,
						oldStageW: prevStage.stageW,
						oldStageH: prevStage.stageH,
						oldBaseW0: prevStage.baseW0,
						oldBaseH0: prevStage.baseH0,
						newStageW: nextStage.stageW,
						newStageH: nextStage.stageH,
						newBaseW0: nextStage.baseW0,
						newBaseH0: nextStage.baseH0,
						padding: nextStage.padding,
						maxZoom,
					});
					stageW.value = nextStage.stageW;
					stageH.value = nextStage.stageH;
					baseW0.value = nextStage.baseW0;
					baseH0.value = nextStage.baseH0;
					if (ratioChanged) {
						next = computeAspectChangeCropState({
							cropX: next.cropX,
							cropY: next.cropY,
							cropW: next.cropW,
							cropH: next.cropH,
							tx: next.tx,
							ty: next.ty,
							scale: next.scale,
							rotDeg: rot,
							stageW: nextStage.stageW,
							stageH: nextStage.stageH,
							padding: nextStage.padding,
							baseW0: nextStage.baseW0,
							baseH0: nextStage.baseH0,
							lockedRatio,
							maxZoom,
						});
					}
					cancelAnimation(cropX);
					cancelAnimation(cropY);
					cancelAnimation(cropW);
					cancelAnimation(cropH);
					cancelAnimation(tx);
					cancelAnimation(ty);
					cancelAnimation(scale);
					targetState.value = next;
					cropX.value = next.cropX;
					cropY.value = next.cropY;
					cropW.value = next.cropW;
					cropH.value = next.cropH;
					tx.value = next.tx;
					ty.value = next.ty;
					scale.value = next.scale;
				})();
				return;
			}

			// Only aspectRatio changed: preserve current rotation and smoothly morph the crop frame
			runOnUI(() => {
				'worklet';
				const cur = targetState.value;
				const rot = targetRotDeg.value;
				const next = computeAspectChangeCropState({
					cropX: cur.cropX,
					cropY: cur.cropY,
					cropW: cur.cropW,
					cropH: cur.cropH,
					tx: cur.tx,
					ty: cur.ty,
					scale: cur.scale,
					rotDeg: rot,
					stageW: stageW.value,
					stageH: stageH.value,
					padding,
					baseW0: baseW0.value,
					baseH0: baseH0.value,
					lockedRatio,
					maxZoom,
				});
				targetState.value = next;
				cropX.value = withTiming(next.cropX, SNAP_TIMING);
				cropY.value = withTiming(next.cropY, SNAP_TIMING);
				cropW.value = withTiming(next.cropW, SNAP_TIMING);
				cropH.value = withTiming(next.cropH, SNAP_TIMING);
				tx.value = withTiming(next.tx, SNAP_TIMING);
				ty.value = withTiming(next.ty, SNAP_TIMING);
				scale.value = withTiming(next.scale, SNAP_TIMING);
			})();
		}, [
			activeGestureCount,
			baseH0,
			baseSize.baseH0,
			baseSize.baseW0,
			baseW0,
			cancelZoomToFitTimer,
			computeResolvedInitialState,
			cropH,
			cropW,
			cropX,
			cropY,
			imageInfo,
			initKey,
			isInteracting,
			lockedRatio,
			maxZoom,
			padding,
			rotDeg,
			scale,
			stageH,
			stageSize.height,
			stageSize.width,
			stageW,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		const handleLayout = useCallback((e: LayoutChangeEvent) => {
			const { width, height } = e.nativeEvent.layout;
			if (width > 0 && height > 0) {
				setStageSize(prev =>
					prev.width === width && prev.height === height ? prev : { width, height },
				);
			}
		}, []);

		const performReset = useCallback(() => {
			const initial = computeResolvedInitialState();
			if (!initial) {
				return;
			}
			cancelZoomToFitTimer();
			const { state } = initial;
			runOnUI(() => {
				'worklet';
				cancelAnimation(rotDeg);
				const mod = ((rotDeg.value % 360) + 360) % 360;
				rotDeg.value = mod > 180 ? mod - 360 : mod;
				targetRotDeg.value = 0;
				targetState.value = state;
				rotDeg.value = withTiming(0, SNAP_TIMING);
				cropX.value = withTiming(state.cropX, SNAP_TIMING);
				cropY.value = withTiming(state.cropY, SNAP_TIMING);
				cropW.value = withTiming(state.cropW, SNAP_TIMING);
				cropH.value = withTiming(state.cropH, SNAP_TIMING);
				tx.value = withTiming(state.tx, SNAP_TIMING);
				ty.value = withTiming(state.ty, SNAP_TIMING);
				scale.value = withTiming(state.scale, SNAP_TIMING);
			})();
		}, [
			cancelZoomToFitTimer,
			computeResolvedInitialState,
			cropH,
			cropW,
			cropX,
			cropY,
			rotDeg,
			scale,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		const performRotate = useCallback(
			(delta: 90 | -90 = 90) => {
				if (!imageInfo || stageSize.width <= 0 || baseSize.baseW0 <= 0) {
					return;
				}
				cancelZoomToFitTimer();
				runOnUI((step: 90 | -90) => {
					'worklet';
					if (stageW.value <= 0 || baseW0.value <= 0) {
						return;
					}
					const cur = targetState.value;
					const nextRot = targetRotDeg.value + step;
					const next = computeRotatedCropState({
						delta: step,
						cropX: cur.cropX,
						cropY: cur.cropY,
						cropW: cur.cropW,
						cropH: cur.cropH,
						tx: cur.tx,
						ty: cur.ty,
						scale: cur.scale,
						nextRotDeg: nextRot,
						stageW: stageW.value,
						stageH: stageH.value,
						padding,
						baseW0: baseW0.value,
						baseH0: baseH0.value,
						lockedRatio,
						maxZoom,
					});
					targetRotDeg.value = nextRot;
					targetState.value = next;
					rotDeg.value = withTiming(nextRot, SNAP_TIMING);
					cropX.value = withTiming(next.cropX, SNAP_TIMING);
					cropY.value = withTiming(next.cropY, SNAP_TIMING);
					cropW.value = withTiming(next.cropW, SNAP_TIMING);
					cropH.value = withTiming(next.cropH, SNAP_TIMING);
					tx.value = withTiming(next.tx, SNAP_TIMING);
					ty.value = withTiming(next.ty, SNAP_TIMING);
					scale.value = withTiming(next.scale, SNAP_TIMING);
				})(delta);
			},
			[
				baseH0,
				baseSize.baseW0,
				baseW0,
				cancelZoomToFitTimer,
				cropH,
				cropW,
				cropX,
				cropY,
				imageInfo,
				lockedRatio,
				maxZoom,
				padding,
				rotDeg,
				scale,
				stageH,
				stageSize.width,
				stageW,
				targetRotDeg,
				targetState,
				tx,
				ty,
			],
		);

		const performCrop = useCallback(async (): Promise<CropResult | null> => {
			if (
				isCroppingRef.current ||
				!mountedRef.current ||
				!fileUri ||
				!imageInfo ||
				stageSize.width <= 0 ||
				baseSize.baseW0 <= 0
			) {
				return null;
			}
			isCroppingRef.current = true;
			const cropLoadToken = loadTokenRef.current;
			cancelZoomToFitTimer();

			try {
				const snapshot = await new Promise<{
					state: CropState;
					rot: number;
					stageW: number;
					stageH: number;
					baseW0: number;
					baseH0: number;
				}>(resolve => {
					runOnUI(() => {
						'worklet';
						const rot = targetRotDeg.value;
						const curStageW = stageW.value;
						const curStageH = stageH.value;
						const curBaseW0 = baseW0.value;
						const curBaseH0 = baseH0.value;
						const raw =
							activeGestureCount.value > 0
								? {
										cropX: cropX.value,
										cropY: cropY.value,
										cropW: cropW.value,
										cropH: cropH.value,
										tx: tx.value,
										ty: ty.value,
										scale: scale.value,
									}
								: targetState.value;
						const { effBaseW, effBaseH } = getEffectiveBaseSize(curBaseW0, curBaseH0, rot);
						const clamped = clampTransform(
							raw.scale,
							raw.tx,
							raw.ty,
							raw.cropX,
							raw.cropY,
							raw.cropW,
							raw.cropH,
							curStageW / 2,
							curStageH / 2,
							effBaseW,
							effBaseH,
							maxZoom,
						);
						runOnJS(resolve)({
							state: {
								cropX: raw.cropX,
								cropY: raw.cropY,
								cropW: raw.cropW,
								cropH: raw.cropH,
								tx: clamped.tx,
								ty: clamped.ty,
								scale: clamped.scale,
							},
							rot,
							stageW: curStageW,
							stageH: curStageH,
							baseW0: curBaseW0,
							baseH0: curBaseH0,
						});
					})();
				});

				if (
					!mountedRef.current ||
					cropLoadToken !== loadTokenRef.current ||
					snapshot.stageW <= 0 ||
					snapshot.baseW0 <= 0
				) {
					return null;
				}

				const { rect, rotation } = computeCropPixelRect({
					cropX: snapshot.state.cropX,
					cropY: snapshot.state.cropY,
					cropW: snapshot.state.cropW,
					cropH: snapshot.state.cropH,
					tx: snapshot.state.tx,
					ty: snapshot.state.ty,
					scale: snapshot.state.scale,
					rotDeg: snapshot.rot,
					stageW: snapshot.stageW,
					stageH: snapshot.stageH,
					baseW0: snapshot.baseW0,
					baseH0: snapshot.baseH0,
					imgW: imageInfo.width,
					imgH: imageInfo.height,
				});

				const circular = isCircular && circularClip;
				const result = await cropImage(fileUri, {
					rect,
					rotation,
					circular,
					format: circular ? 'png' : (outputFormat ?? 'jpeg'),
					quality: outputQuality,
					maxOutputSize,
				});

				if (!mountedRef.current || cropLoadToken !== loadTokenRef.current) {
					cleanupTempFile(result.uri).catch(() => {});
					return null;
				}
				return result;
			} finally {
				isCroppingRef.current = false;
			}
		}, [
			activeGestureCount,
			baseH0,
			baseSize.baseW0,
			baseW0,
			cancelZoomToFitTimer,
			circularClip,
			cropH,
			cropW,
			cropX,
			cropY,
			fileUri,
			imageInfo,
			isCircular,
			maxOutputSize,
			maxZoom,
			outputFormat,
			outputQuality,
			scale,
			stageH,
			stageSize.width,
			stageW,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		useImperativeHandle(
			ref,
			() => ({
				crop: performCrop,
				rotate: performRotate,
				reset: performReset,
			}),
			[performCrop, performReset, performRotate],
		);

		// Image manipulation gestures: single-finger pan, two-finger focal pinch, double-tap zoom
		const stageGesture = useMemo(() => {
			const animateToClampedTransform = (nextScale: number, nextTx: number, nextTy: number) => {
				'worklet';
				const cx = stageW.value / 2;
				const cy = stageH.value / 2;
				const box = targetState.value;
				const { effBaseW, effBaseH } = getEffectiveBaseSize(
					baseW0.value,
					baseH0.value,
					targetRotDeg.value,
				);
				const clamped = clampTransform(
					nextScale,
					nextTx,
					nextTy,
					box.cropX,
					box.cropY,
					box.cropW,
					box.cropH,
					cx,
					cy,
					effBaseW,
					effBaseH,
					maxZoom,
				);
				targetState.value = {
					cropX: box.cropX,
					cropY: box.cropY,
					cropW: box.cropW,
					cropH: box.cropH,
					tx: clamped.tx,
					ty: clamped.ty,
					scale: clamped.scale,
				};
				scale.value = withTiming(clamped.scale, SNAP_TIMING);
				tx.value = withTiming(clamped.tx, SNAP_TIMING);
				ty.value = withTiming(clamped.ty, SNAP_TIMING);
			};

			const pan = Gesture.Pan()
				.maxPointers(1)
				.minDistance(4)
				.onStart(() => {
					settleActiveTransition({
						cropX,
						cropY,
						cropW,
						cropH,
						tx,
						ty,
						scale,
						rotDeg,
						targetRotDeg,
						targetState,
						stageW,
						stageH,
						baseW0,
						baseH0,
						maxZoom,
						clampTransformOnIdle: false,
					});
					panStartTx.value = tx.value;
					panStartTy.value = ty.value;
					activeGestureCount.value += 1;
					isInteracting.value = withTiming(1, { duration: 120 });
					runOnJS(cancelZoomToFitTimer)();
				})
				.onUpdate(e => {
					const cx = stageW.value / 2;
					const cy = stageH.value / 2;
					const { effBaseW, effBaseH } = getEffectiveBaseSize(
						baseW0.value,
						baseH0.value,
						targetRotDeg.value,
					);
					const bounds = getTranslationBounds(
						scale.value,
						cropX.value,
						cropY.value,
						cropW.value,
						cropH.value,
						cx,
						cy,
						effBaseW,
						effBaseH,
					);
					tx.value = rubberBand(panStartTx.value + e.translationX, bounds.minTx, bounds.maxTx);
					ty.value = rubberBand(panStartTy.value + e.translationY, bounds.minTy, bounds.maxTy);
				})
				.onEnd(() => {
					const remaining = Math.max(0, activeGestureCount.value - 1);
					activeGestureCount.value = remaining;
					if (remaining === 0) {
						isInteracting.value = withTiming(0, { duration: 180 });
						animateToClampedTransform(scale.value, tx.value, ty.value);
					}
				});

			const pinch = Gesture.Pinch()
				.onStart(e => {
					settleActiveTransition({
						cropX,
						cropY,
						cropW,
						cropH,
						tx,
						ty,
						scale,
						rotDeg,
						targetRotDeg,
						targetState,
						stageW,
						stageH,
						baseW0,
						baseH0,
						maxZoom,
						clampTransformOnIdle: false,
					});
					pinchStartScale.value = scale.value;
					pinchStartTx.value = tx.value;
					pinchStartTy.value = ty.value;
					pinchStartFocalX.value = e.focalX;
					pinchStartFocalY.value = e.focalY;
					activeGestureCount.value += 1;
					isInteracting.value = withTiming(1, { duration: 120 });
					runOnJS(cancelZoomToFitTimer)();
				})
				.onUpdate(e => {
					if (e.numberOfPointers === 1) {
						return;
					}
					const cx = stageW.value / 2;
					const cy = stageH.value / 2;
					const { effBaseW, effBaseH } = getEffectiveBaseSize(
						baseW0.value,
						baseH0.value,
						targetRotDeg.value,
					);
					const minScale = getMinScale(cropW.value, cropH.value, effBaseW, effBaseH);
					const effectiveMaxZoom = Math.max(minScale, maxZoom);
					const rawScale = pinchStartScale.value * e.scale;
					const nextScale = clampNumber(
						rubberBand(rawScale, minScale, effectiveMaxZoom, 0.25),
						minScale * 0.55,
						effectiveMaxZoom * 1.45,
					);
					const ratio = nextScale / Math.max(0.0001, pinchStartScale.value);

					const focalDx = e.focalX - pinchStartFocalX.value;
					const focalDy = e.focalY - pinchStartFocalY.value;
					const rawTx =
						(pinchStartFocalX.value - cx) * (1 - ratio) + pinchStartTx.value * ratio + focalDx;
					const rawTy =
						(pinchStartFocalY.value - cy) * (1 - ratio) + pinchStartTy.value * ratio + focalDy;

					const bounds = getTranslationBounds(
						nextScale,
						cropX.value,
						cropY.value,
						cropW.value,
						cropH.value,
						cx,
						cy,
						effBaseW,
						effBaseH,
					);
					scale.value = nextScale;
					tx.value = rubberBand(rawTx, bounds.minTx, bounds.maxTx, 0.28);
					ty.value = rubberBand(rawTy, bounds.minTy, bounds.maxTy, 0.28);
				})
				.onEnd(() => {
					const remaining = Math.max(0, activeGestureCount.value - 1);
					activeGestureCount.value = remaining;
					if (remaining === 0) {
						isInteracting.value = withTiming(0, { duration: 180 });
						animateToClampedTransform(scale.value, tx.value, ty.value);
					}
				});

			const doubleTap = Gesture.Tap()
				.numberOfTaps(2)
				.maxDistance(16)
				.onEnd(e => {
					settleActiveTransition({
						cropX,
						cropY,
						cropW,
						cropH,
						tx,
						ty,
						scale,
						rotDeg,
						targetRotDeg,
						targetState,
						stageW,
						stageH,
						baseW0,
						baseH0,
						maxZoom,
						clampTransformOnIdle: false,
					});
					runOnJS(cancelZoomToFitTimer)();

					const cx = stageW.value / 2;
					const cy = stageH.value / 2;
					const { effBaseW, effBaseH } = getEffectiveBaseSize(
						baseW0.value,
						baseH0.value,
						targetRotDeg.value,
					);
					const minScale = getMinScale(cropW.value, cropH.value, effBaseW, effBaseH);
					const effectiveMaxZoom = Math.max(minScale, maxZoom);

					if (scale.value > minScale * 1.08) {
						animateToClampedTransform(minScale, 0, 0);
					} else {
						const targetScale = Math.min(minScale * 2.5, effectiveMaxZoom);
						const ratio = targetScale / Math.max(0.0001, scale.value);
						const targetTx = (e.x - cx) * (1 - ratio) + tx.value * ratio;
						const targetTy = (e.y - cy) * (1 - ratio) + ty.value * ratio;
						animateToClampedTransform(targetScale, targetTx, targetTy);
					}
				});

			return Gesture.Race(pinch, pan, doubleTap);
		}, [
			activeGestureCount,
			baseH0,
			baseW0,
			cancelZoomToFitTimer,
			cropH,
			cropW,
			cropX,
			cropY,
			isInteracting,
			maxZoom,
			panStartTx,
			panStartTy,
			pinchStartFocalX,
			pinchStartFocalY,
			pinchStartScale,
			pinchStartTx,
			pinchStartTy,
			rotDeg,
			scale,
			stageH,
			stageW,
			targetRotDeg,
			targetState,
			tx,
			ty,
		]);

		// Animated styles
		const imageAnimatedStyle = useAnimatedStyle(() => ({
			transform: [
				{ translateX: tx.value },
				{ translateY: ty.value },
				{ scale: scale.value },
				{ rotate: `${rotDeg.value}deg` },
			],
		}));

		const topMaskStyle = useAnimatedStyle(() => ({
			top: 0,
			left: 0,
			right: 0,
			height: Math.max(0, cropY.value),
		}));

		const bottomMaskStyle = useAnimatedStyle(() => ({
			top: Math.max(0, cropY.value + cropH.value),
			left: 0,
			right: 0,
			height: Math.max(0, stageH.value - (cropY.value + cropH.value)),
		}));

		const leftMaskStyle = useAnimatedStyle(() => ({
			top: Math.max(0, cropY.value),
			left: 0,
			width: Math.max(0, cropX.value),
			height: Math.max(0, cropH.value),
		}));

		const rightMaskStyle = useAnimatedStyle(() => ({
			top: Math.max(0, cropY.value),
			left: Math.max(0, cropX.value + cropW.value),
			width: Math.max(0, stageW.value - (cropX.value + cropW.value)),
			height: Math.max(0, cropH.value),
		}));

		const circularMaskStyle = useAnimatedStyle(() => {
			const border = Math.max(stageW.value, stageH.value, 1);
			const d = Math.max(1, cropW.value);
			return {
				left: cropX.value - border,
				top: cropY.value - border,
				width: d + border * 2,
				height: d + border * 2,
				borderRadius: d / 2 + border,
				borderWidth: border,
			};
		});

		const cropBoxStyle = useAnimatedStyle(() => ({
			left: cropX.value,
			top: cropY.value,
			width: Math.max(0, cropW.value),
			height: Math.max(0, cropH.value),
			borderRadius: isCircular ? Math.max(0, cropW.value) / 2 : 0,
		}));

		const gridOpacityStyle = useAnimatedStyle(() => ({
			opacity: effectiveShowGrid ? 0.32 + isInteracting.value * 0.43 : isInteracting.value * 0.55,
		}));

		// Render edges before corners so corners win hit-testing when the crop box is small
		const visibleHandles: DragHandle[] = useMemo(() => {
			if (isCircular) {
				return [];
			}
			if (lockedRatio > 0) {
				return ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
			}
			return [
				'top',
				'bottom',
				'left',
				'right',
				'topLeft',
				'topRight',
				'bottomLeft',
				'bottomRight',
			];
		}, [isCircular, lockedRatio]);

		const isCanvasReady =
			Boolean(imageInfo) && stageSize.width > 0 && stageSize.height > 0 && baseSize.baseW0 > 0;

		return (
			<GestureHandlerRootView style={[styles.root, style]}>
				<View style={styles.stage} onLayout={handleLayout}>
					{isCanvasReady && imageInfo ? (
						<>
							<GestureDetector gesture={stageGesture}>
								<Animated.View style={styles.gestureLayer}>
									<Animated.Image
										source={{ uri: imageInfo.previewUri }}
										resizeMode="stretch"
										fadeDuration={0}
										style={[
											{
												width: baseSize.baseW0,
												height: baseSize.baseH0,
											},
											imageAnimatedStyle,
										]}
									/>
								</Animated.View>
							</GestureDetector>

							{/* Dimmed mask overlay (zero SVG dependency) */}
							<View style={StyleSheet.absoluteFill} pointerEvents="none">
								{isCircular ? (
									<Animated.View
										style={[
											styles.circularMask,
											{ borderColor: overlayColor },
											circularMaskStyle,
										]}
									/>
								) : (
									<>
										<Animated.View
											style={[
												styles.maskSegment,
												{ backgroundColor: overlayColor },
												topMaskStyle,
											]}
										/>
										<Animated.View
											style={[
												styles.maskSegment,
												{ backgroundColor: overlayColor },
												bottomMaskStyle,
											]}
										/>
										<Animated.View
											style={[
												styles.maskSegment,
												{ backgroundColor: overlayColor },
												leftMaskStyle,
											]}
										/>
										<Animated.View
											style={[
												styles.maskSegment,
												{ backgroundColor: overlayColor },
												rightMaskStyle,
											]}
										/>
									</>
								)}

								{/* Crop border & rule-of-thirds grid */}
								<Animated.View
									style={[
										styles.cropFrame,
										{ borderColor: cropFrameColor },
										cropBoxStyle,
									]}>
									<Animated.View style={[StyleSheet.absoluteFill, gridOpacityStyle]}>
										<View
											style={[
												styles.gridLineH,
												styles.gridLineTop1,
												{ backgroundColor: cropFrameColor },
											]}
										/>
										<View
											style={[
												styles.gridLineH,
												styles.gridLineTop2,
												{ backgroundColor: cropFrameColor },
											]}
										/>
										<View
											style={[
												styles.gridLineV,
												styles.gridLineLeft1,
												{ backgroundColor: cropFrameColor },
											]}
										/>
										<View
											style={[
												styles.gridLineV,
												styles.gridLineLeft2,
												{ backgroundColor: cropFrameColor },
											]}
										/>
									</Animated.View>
								</Animated.View>
							</View>

							{/* Interactive drag handles for free / aspect-locked rectangular crops */}
							{visibleHandles.map(handle => (
								<CropDragHandle
									key={handle}
									handle={handle}
									cropX={cropX}
									cropY={cropY}
									cropW={cropW}
									cropH={cropH}
									tx={tx}
									ty={ty}
									scale={scale}
									rotDeg={rotDeg}
									targetRotDeg={targetRotDeg}
									targetState={targetState}
									stageW={stageW}
									stageH={stageH}
									baseW0={baseW0}
									baseH0={baseH0}
									isInteracting={isInteracting}
									activeGestureCount={activeGestureCount}
									padding={padding}
									minCropSize={minCropSize}
									maxZoom={maxZoom}
									lockedRatio={lockedRatio}
									frameColor={cropFrameColor}
									onDragStart={cancelZoomToFitTimer}
									onDragEnd={scheduleZoomToFit}
								/>
							))}
						</>
					) : loading ? (
						<View style={styles.loadingWrap}>
							<ActivityIndicator color="#FFFFFF" />
						</View>
					) : null}
				</View>
			</GestureHandlerRootView>
		);
	},
);

ImageCropView.displayName = 'ImageCropView';

export default ImageCropView;

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#000000',
	},
	stage: {
		flex: 1,
		overflow: 'hidden',
		backgroundColor: '#000000',
	},
	gestureLayer: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	maskSegment: {
		position: 'absolute',
	},
	circularMask: {
		position: 'absolute',
		backgroundColor: 'transparent',
	},
	cropFrame: {
		position: 'absolute',
		borderWidth: 1,
		overflow: 'hidden',
	},
	gridLineH: {
		position: 'absolute',
		left: 0,
		right: 0,
		height: StyleSheet.hairlineWidth,
	},
	gridLineV: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		width: StyleSheet.hairlineWidth,
	},
	gridLineTop1: {
		top: '33.33%',
	},
	gridLineTop2: {
		top: '66.66%',
	},
	gridLineLeft1: {
		left: '33.33%',
	},
	gridLineLeft2: {
		left: '66.66%',
	},
	handleHitArea: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: HANDLE_HIT_SIZE,
		height: HANDLE_HIT_SIZE,
	},
	cornerBar: {
		position: 'absolute',
	},
	edgeBarRadius: {
		borderRadius: 1.5,
	},
	loadingWrap: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
