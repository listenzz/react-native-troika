import type { CropRotation, CropStyle, ObjectRect } from './types';

export type DragHandle =
	| 'topLeft'
	| 'topRight'
	| 'bottomLeft'
	| 'bottomRight'
	| 'top'
	| 'bottom'
	| 'left'
	| 'right';

export interface CropState {
	cropX: number;
	cropY: number;
	cropW: number;
	cropH: number;
	tx: number;
	ty: number;
	scale: number;
}

export interface ClampedTransform {
	scale: number;
	tx: number;
	ty: number;
}

export function clampNumber(value: number, min: number, max: number): number {
	'worklet';
	if (min > max) {
		return (min + max) / 2;
	}
	return Math.max(min, Math.min(max, value));
}

export function normalizeRotationDeg(deg: number): CropRotation {
	'worklet';
	const snapped = Math.round(deg / 90) * 90;
	const mod = ((snapped % 360) + 360) % 360;
	if (mod === 90) {
		return 90;
	}
	if (mod === 180) {
		return 180;
	}
	if (mod === 270) {
		return 270;
	}
	return 0;
}

export function getEffectiveBaseSize(
	baseW0: number,
	baseH0: number,
	rotDeg: number,
): { effBaseW: number; effBaseH: number } {
	'worklet';
	const rot = normalizeRotationDeg(rotDeg);
	if (rot === 90 || rot === 270) {
		return { effBaseW: baseH0, effBaseH: baseW0 };
	}
	return { effBaseW: baseW0, effBaseH: baseH0 };
}

export function computeBaseSize(
	stageW: number,
	stageH: number,
	padding: number,
	imgW: number,
	imgH: number,
): { baseW0: number; baseH0: number; baseScale0: number } {
	'worklet';
	if (stageW <= 0 || stageH <= 0 || imgW <= 0 || imgH <= 0) {
		return { baseW0: 0, baseH0: 0, baseScale0: 0 };
	}
	const workW = Math.max(1, stageW - padding * 2);
	const workH = Math.max(1, stageH - padding * 2);
	const baseScale0 = Math.min(workW / imgW, workH / imgH);
	return {
		baseW0: imgW * baseScale0,
		baseH0: imgH * baseScale0,
		baseScale0,
	};
}

export function rubberBand(value: number, min: number, max: number, resistance = 0.28): number {
	'worklet';
	if (min > max) {
		const mid = (min + max) / 2;
		return mid + (value - mid) * resistance;
	}
	if (value < min) {
		return min - (min - value) * resistance;
	}
	if (value > max) {
		return max + (value - max) * resistance;
	}
	return value;
}

export function getMinScale(
	cropW: number,
	cropH: number,
	effBaseW: number,
	effBaseH: number,
): number {
	'worklet';
	if (effBaseW <= 0 || effBaseH <= 0) {
		return 1;
	}
	return Math.max(cropW / effBaseW, cropH / effBaseH);
}

export function getTranslationBounds(
	scale: number,
	cropX: number,
	cropY: number,
	cropW: number,
	cropH: number,
	cx: number,
	cy: number,
	effBaseW: number,
	effBaseH: number,
): { minTx: number; maxTx: number; minTy: number; maxTy: number } {
	'worklet';
	const halfW = (effBaseW * scale) / 2;
	const halfH = (effBaseH * scale) / 2;
	const minTx = cropX + cropW - halfW - cx;
	const maxTx = cropX + halfW - cx;
	const minTy = cropY + cropH - halfH - cy;
	const maxTy = cropY + halfH - cy;
	return { minTx, maxTx, minTy, maxTy };
}

export function clampTransform(
	scale: number,
	tx: number,
	ty: number,
	cropX: number,
	cropY: number,
	cropW: number,
	cropH: number,
	cx: number,
	cy: number,
	effBaseW: number,
	effBaseH: number,
	maxZoom: number,
): ClampedTransform {
	'worklet';
	const minScale = getMinScale(cropW, cropH, effBaseW, effBaseH);
	const effectiveMaxZoom = Math.max(minScale, maxZoom);
	const clampedScale = clampNumber(scale, minScale, effectiveMaxZoom);
	const bounds = getTranslationBounds(
		clampedScale,
		cropX,
		cropY,
		cropW,
		cropH,
		cx,
		cy,
		effBaseW,
		effBaseH,
	);
	return {
		scale: clampedScale,
		tx: clampNumber(tx, bounds.minTx, bounds.maxTx),
		ty: clampNumber(ty, bounds.minTy, bounds.maxTy),
	};
}

export function computeZoomToFit(
	cropX: number,
	cropY: number,
	cropW: number,
	cropH: number,
	tx: number,
	ty: number,
	scale: number,
	stageW: number,
	stageH: number,
	padding: number,
	effBaseW: number,
	effBaseH: number,
	maxZoom: number,
): CropState {
	'worklet';
	const workW = Math.max(1, stageW - padding * 2);
	const workH = Math.max(1, stageH - padding * 2);
	const cx = stageW / 2;
	const cy = stageH / 2;

	const rawFit = Math.min(workW / Math.max(1, cropW), workH / Math.max(1, cropH));
	const maxScaleFactor = Math.max(1, maxZoom / Math.max(0.0001, scale));
	const fitFactor = Math.min(rawFit, maxScaleFactor);

	const newCropW = cropW * fitFactor;
	const newCropH = cropH * fitFactor;
	const newCropX = cx - newCropW / 2;
	const newCropY = cy - newCropH / 2;

	const oldCropCx = cropX + cropW / 2;
	const oldCropCy = cropY + cropH / 2;
	const imgRelX = cx + tx - oldCropCx;
	const imgRelY = cy + ty - oldCropCy;

	const clamped = clampTransform(
		scale * fitFactor,
		imgRelX * fitFactor,
		imgRelY * fitFactor,
		newCropX,
		newCropY,
		newCropW,
		newCropH,
		cx,
		cy,
		effBaseW,
		effBaseH,
		maxZoom,
	);

	return {
		cropX: newCropX,
		cropY: newCropY,
		cropW: newCropW,
		cropH: newCropH,
		tx: clamped.tx,
		ty: clamped.ty,
		scale: clamped.scale,
	};
}

export function computeInitialCropState(params: {
	stageW: number;
	stageH: number;
	padding: number;
	imgW: number;
	imgH: number;
	cropStyle: CropStyle;
	aspectRatio?: number;
	objectRect?: ObjectRect;
	minCropSize: number;
	maxZoom: number;
}): {
	baseW0: number;
	baseH0: number;
	state: CropState;
} {
	const {
		stageW,
		stageH,
		padding,
		imgW,
		imgH,
		cropStyle,
		aspectRatio,
		objectRect,
		minCropSize,
		maxZoom,
	} = params;

	const workW = Math.max(1, stageW - padding * 2);
	const workH = Math.max(1, stageH - padding * 2);
	const cx = stageW / 2;
	const cy = stageH / 2;

	const { baseW0, baseH0, baseScale0 } = computeBaseSize(stageW, stageH, padding, imgW, imgH);

	const lockedRatio =
		cropStyle === 'circular'
			? 1
			: aspectRatio && aspectRatio > 0
				? aspectRatio
				: undefined;

	const hasValidObjectRect =
		cropStyle !== 'circular' &&
		objectRect != null &&
		objectRect.width > 0 &&
		objectRect.height > 0;

	if (lockedRatio) {
		let cropW: number;
		let cropH: number;
		if (workW / workH >= lockedRatio) {
			cropH = workH;
			cropW = cropH * lockedRatio;
		} else {
			cropW = workW;
			cropH = cropW / lockedRatio;
		}
		const cropX = cx - cropW / 2;
		const cropY = cy - cropH / 2;

		if (hasValidObjectRect && objectRect) {
			const clampedLeft = clampNumber(objectRect.left, 0, imgW - 1);
			const clampedTop = clampNumber(objectRect.top, 0, imgH - 1);
			const clampedW = clampNumber(objectRect.width, 1, imgW - clampedLeft);
			const clampedH = clampNumber(objectRect.height, 1, imgH - clampedTop);

			const objBaseW = clampedW * baseScale0;
			const objBaseH = clampedH * baseScale0;
			const fitScale = Math.min(cropW / Math.max(1, objBaseW), cropH / Math.max(1, objBaseH));
			const minScale = getMinScale(cropW, cropH, baseW0, baseH0);
			const targetScale = clampNumber(fitScale, minScale, Math.max(minScale, maxZoom));
			const objCxInBase = (clampedLeft + clampedW / 2) * baseScale0 - baseW0 / 2;
			const objCyInBase = (clampedTop + clampedH / 2) * baseScale0 - baseH0 / 2;

			const clamped = clampTransform(
				targetScale,
				-objCxInBase * targetScale,
				-objCyInBase * targetScale,
				cropX,
				cropY,
				cropW,
				cropH,
				cx,
				cy,
				baseW0,
				baseH0,
				maxZoom,
			);
			return {
				baseW0,
				baseH0,
				state: {
					cropX,
					cropY,
					cropW,
					cropH,
					tx: clamped.tx,
					ty: clamped.ty,
					scale: clamped.scale,
				},
			};
		}

		const minScale = getMinScale(cropW, cropH, baseW0, baseH0);
		return {
			baseW0,
			baseH0,
			state: {
				cropX,
				cropY,
				cropW,
				cropH,
				tx: 0,
				ty: 0,
				scale: minScale,
			},
		};
	}

	if (hasValidObjectRect && objectRect) {
		const clampedLeft = clampNumber(objectRect.left, 0, imgW - 1);
		const clampedTop = clampNumber(objectRect.top, 0, imgH - 1);
		const clampedW = clampNumber(objectRect.width, 1, imgW - clampedLeft);
		const clampedH = clampNumber(objectRect.height, 1, imgH - clampedTop);

		const rawBoxW = clampedW * baseScale0;
		const rawBoxH = clampedH * baseScale0;
		const fit = Math.min(workW / Math.max(1, rawBoxW), workH / Math.max(1, rawBoxH), maxZoom);

		const cropW = clampNumber(rawBoxW * fit, Math.min(minCropSize, workW), workW);
		const cropH = clampNumber(rawBoxH * fit, Math.min(minCropSize, workH), workH);
		const cropX = cx - cropW / 2;
		const cropY = cy - cropH / 2;

		const objCxInBase = (clampedLeft + clampedW / 2) * baseScale0 - baseW0 / 2;
		const objCyInBase = (clampedTop + clampedH / 2) * baseScale0 - baseH0 / 2;
		const minScale = getMinScale(cropW, cropH, baseW0, baseH0);
		const targetScale = clampNumber(fit, minScale, Math.max(minScale, maxZoom));

		const clamped = clampTransform(
			targetScale,
			-objCxInBase * targetScale,
			-objCyInBase * targetScale,
			cropX,
			cropY,
			cropW,
			cropH,
			cx,
			cy,
			baseW0,
			baseH0,
			maxZoom,
		);

		return {
			baseW0,
			baseH0,
			state: {
				cropX,
				cropY,
				cropW,
				cropH,
				tx: clamped.tx,
				ty: clamped.ty,
				scale: clamped.scale,
			},
		};
	}

	return {
		baseW0,
		baseH0,
		state: {
			cropX: cx - baseW0 / 2,
			cropY: cy - baseH0 / 2,
			cropW: baseW0,
			cropH: baseH0,
			tx: 0,
			ty: 0,
			scale: 1,
		},
	};
}

export function computeRotatedCropState(params: {
	delta: 90 | -90;
	cropX: number;
	cropY: number;
	cropW: number;
	cropH: number;
	tx: number;
	ty: number;
	scale: number;
	nextRotDeg: number;
	stageW: number;
	stageH: number;
	padding: number;
	baseW0: number;
	baseH0: number;
	lockedRatio: number; // 0 means free
	maxZoom: number;
}): CropState {
	'worklet';
	const {
		delta,
		cropX,
		cropY,
		cropW,
		cropH,
		tx,
		ty,
		scale,
		nextRotDeg,
		stageW,
		stageH,
		padding,
		baseW0,
		baseH0,
		lockedRatio,
		maxZoom,
	} = params;

	const workW = Math.max(1, stageW - padding * 2);
	const workH = Math.max(1, stageH - padding * 2);
	const cx = stageW / 2;
	const cy = stageH / 2;

	const { effBaseW: nextEffW, effBaseH: nextEffH } = getEffectiveBaseSize(
		baseW0,
		baseH0,
		nextRotDeg,
	);

	// Image center relative to crop box center before rotation
	const oldCropCx = cropX + cropW / 2;
	const oldCropCy = cropY + cropH / 2;
	const relX = cx + tx - oldCropCx;
	const relY = cy + ty - oldCropCy;

	// Rotate relative vector by delta (+90 CW: (x, y) -> (-y, x); -90 CCW: (x, y) -> (y, -x))
	const rotRelX = delta === 90 ? -relY : relY;
	const rotRelY = delta === 90 ? relX : -relX;

	if (lockedRatio > 0) {
		let newCropW: number;
		let newCropH: number;
		if (workW / workH >= lockedRatio) {
			newCropH = workH;
			newCropW = newCropH * lockedRatio;
		} else {
			newCropW = workW;
			newCropH = newCropW / lockedRatio;
		}
		const newCropX = cx - newCropW / 2;
		const newCropY = cy - newCropH / 2;
		const fitScale = scale * (newCropW / Math.max(1, cropW));
		const minScale = getMinScale(newCropW, newCropH, nextEffW, nextEffH);
		const targetScale = clampNumber(fitScale, minScale, Math.max(minScale, maxZoom));
		const scaleFactor = targetScale / Math.max(0.0001, scale);
		const clamped = clampTransform(
			targetScale,
			rotRelX * scaleFactor,
			rotRelY * scaleFactor,
			newCropX,
			newCropY,
			newCropW,
			newCropH,
			cx,
			cy,
			nextEffW,
			nextEffH,
			maxZoom,
		);
		return {
			cropX: newCropX,
			cropY: newCropY,
			cropW: newCropW,
			cropH: newCropH,
			tx: clamped.tx,
			ty: clamped.ty,
			scale: clamped.scale,
		};
	}

	// Free mode: swap crop box dimensions and zoom-to-fit into work area
	const swappedW = cropH;
	const swappedH = cropW;
	const rawFit = Math.min(workW / Math.max(1, swappedW), workH / Math.max(1, swappedH));
	const maxFactor = Math.max(1, maxZoom / Math.max(0.0001, scale));
	const fitFactor = Math.min(rawFit, maxFactor);

	const newCropW = swappedW * fitFactor;
	const newCropH = swappedH * fitFactor;
	const newCropX = cx - newCropW / 2;
	const newCropY = cy - newCropH / 2;

	const clamped = clampTransform(
		scale * fitFactor,
		rotRelX * fitFactor,
		rotRelY * fitFactor,
		newCropX,
		newCropY,
		newCropW,
		newCropH,
		cx,
		cy,
		nextEffW,
		nextEffH,
		maxZoom,
	);

	return {
		cropX: newCropX,
		cropY: newCropY,
		cropW: newCropW,
		cropH: newCropH,
		tx: clamped.tx,
		ty: clamped.ty,
		scale: clamped.scale,
	};
}

export function computeAspectChangeCropState(params: {
	cropX: number;
	cropY: number;
	cropW: number;
	cropH: number;
	tx: number;
	ty: number;
	scale: number;
	rotDeg: number;
	stageW: number;
	stageH: number;
	padding: number;
	baseW0: number;
	baseH0: number;
	lockedRatio: number; // 0 means free
	maxZoom: number;
}): CropState {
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
		stageW,
		stageH,
		padding,
		baseW0,
		baseH0,
		lockedRatio,
		maxZoom,
	} = params;

	const workW = Math.max(1, stageW - padding * 2);
	const workH = Math.max(1, stageH - padding * 2);
	const cx = stageW / 2;
	const cy = stageH / 2;
	const { effBaseW, effBaseH } = getEffectiveBaseSize(baseW0, baseH0, rotDeg);

	const targetRatio = lockedRatio > 0 ? lockedRatio : effBaseW / Math.max(1, effBaseH);
	let newCropW: number;
	let newCropH: number;
	if (workW / workH >= targetRatio) {
		newCropH = workH;
		newCropW = newCropH * targetRatio;
	} else {
		newCropW = workW;
		newCropH = newCropW / targetRatio;
	}
	const newCropX = cx - newCropW / 2;
	const newCropY = cy - newCropH / 2;

	const oldMinScale = getMinScale(cropW, cropH, effBaseW, effBaseH);
	const nextMinScale = getMinScale(newCropW, newCropH, effBaseW, effBaseH);
	const effectiveMaxZoom = Math.max(nextMinScale, maxZoom);
	const wasAtMinZoom = scale <= oldMinScale * 1.02;
	const targetScale = wasAtMinZoom
		? nextMinScale
		: clampNumber(scale, nextMinScale, effectiveMaxZoom);

	const oldCropCx = cropX + cropW / 2;
	const oldCropCy = cropY + cropH / 2;
	const relX = cx + tx - oldCropCx;
	const relY = cy + ty - oldCropCy;
	const scaleFactor = targetScale / Math.max(0.0001, scale);

	const clamped = clampTransform(
		targetScale,
		relX * scaleFactor,
		relY * scaleFactor,
		newCropX,
		newCropY,
		newCropW,
		newCropH,
		cx,
		cy,
		effBaseW,
		effBaseH,
		maxZoom,
	);

	return {
		cropX: newCropX,
		cropY: newCropY,
		cropW: newCropW,
		cropH: newCropH,
		tx: clamped.tx,
		ty: clamped.ty,
		scale: clamped.scale,
	};
}

export function computeStageResizeCropState(params: {
	cropX: number;
	cropY: number;
	cropW: number;
	cropH: number;
	tx: number;
	ty: number;
	scale: number;
	rotDeg: number;
	oldStageW: number;
	oldStageH: number;
	oldBaseW0: number;
	oldBaseH0: number;
	newStageW: number;
	newStageH: number;
	newBaseW0: number;
	newBaseH0: number;
	padding: number;
	maxZoom: number;
}): CropState {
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
		oldStageW,
		oldStageH,
		oldBaseW0,
		oldBaseH0,
		newStageW,
		newStageH,
		newBaseW0,
		newBaseH0,
		padding,
		maxZoom,
	} = params;

	const oldEff = getEffectiveBaseSize(oldBaseW0, oldBaseH0, rotDeg);
	const newEff = getEffectiveBaseSize(newBaseW0, newBaseH0, rotDeg);

	const oldImgW = Math.max(1, oldEff.effBaseW * scale);
	const oldImgH = Math.max(1, oldEff.effBaseH * scale);
	const oldImgLeft = oldStageW / 2 + tx - oldImgW / 2;
	const oldImgTop = oldStageH / 2 + ty - oldImgH / 2;

	const normLeft = clampNumber((cropX - oldImgLeft) / oldImgW, 0, 1);
	const normTop = clampNumber((cropY - oldImgTop) / oldImgH, 0, 1);
	const normRight = clampNumber((cropX + cropW - oldImgLeft) / oldImgW, normLeft, 1);
	const normBottom = clampNumber((cropY + cropH - oldImgTop) / oldImgH, normTop, 1);
	const normW = Math.max(0.001, normRight - normLeft);
	const normH = Math.max(0.001, normBottom - normTop);

	const newWorkW = Math.max(1, newStageW - padding * 2);
	const newWorkH = Math.max(1, newStageH - padding * 2);
	const newCx = newStageW / 2;
	const newCy = newStageH / 2;

	const cropBaseW = normW * newEff.effBaseW;
	const cropBaseH = normH * newEff.effBaseH;
	const cropRatio = Math.max(0.0001, cropBaseW / Math.max(0.0001, cropBaseH));

	let newCropW: number;
	let newCropH: number;
	if (newWorkW / newWorkH >= cropRatio) {
		newCropH = newWorkH;
		newCropW = newCropH * cropRatio;
	} else {
		newCropW = newWorkW;
		newCropH = newCropW / cropRatio;
	}

	const minScale = getMinScale(newCropW, newCropH, newEff.effBaseW, newEff.effBaseH);
	const effectiveMaxZoom = Math.max(minScale, maxZoom);
	const rawScale = newCropW / Math.max(0.0001, cropBaseW);
	let targetScale = rawScale;
	if (rawScale > effectiveMaxZoom) {
		const shrink = effectiveMaxZoom / rawScale;
		newCropW *= shrink;
		newCropH *= shrink;
		targetScale = effectiveMaxZoom;
	} else if (rawScale < minScale) {
		targetScale = minScale;
	}

	const newCropX = newCx - newCropW / 2;
	const newCropY = newCy - newCropH / 2;
	const relNormX = normLeft + normW / 2 - 0.5;
	const relNormY = normTop + normH / 2 - 0.5;

	const clamped = clampTransform(
		targetScale,
		-relNormX * newEff.effBaseW * targetScale,
		-relNormY * newEff.effBaseH * targetScale,
		newCropX,
		newCropY,
		newCropW,
		newCropH,
		newCx,
		newCy,
		newEff.effBaseW,
		newEff.effBaseH,
		maxZoom,
	);

	return {
		cropX: newCropX,
		cropY: newCropY,
		cropW: newCropW,
		cropH: newCropH,
		tx: clamped.tx,
		ty: clamped.ty,
		scale: clamped.scale,
	};
}

export function computeHandleDragRect(params: {
	handle: DragHandle;
	startX: number;
	startY: number;
	startW: number;
	startH: number;
	dx: number;
	dy: number;
	boundLeft: number;
	boundTop: number;
	boundRight: number;
	boundBottom: number;
	minSize: number;
	lockedRatio: number; // 0 means free
}): { cropX: number; cropY: number; cropW: number; cropH: number } {
	'worklet';
	const {
		handle,
		startX,
		startY,
		startW,
		startH,
		dx,
		dy,
		boundLeft,
		boundTop,
		boundRight,
		boundBottom,
		minSize,
		lockedRatio,
	} = params;

	const startRight = startX + startW;
	const startBottom = startY + startH;
	const maxBoundW = Math.max(1, boundRight - boundLeft);
	const maxBoundH = Math.max(1, boundBottom - boundTop);
	const safeMinW = Math.min(minSize, maxBoundW);
	const safeMinH = Math.min(minSize, maxBoundH);

	if (lockedRatio > 0) {
		const isLeft = handle === 'topLeft' || handle === 'bottomLeft';
		const isTop = handle === 'topLeft' || handle === 'topRight';

		const anchorX = isLeft ? startRight : startX;
		const anchorY = isTop ? startBottom : startY;

		const dirX = isLeft ? -1 : 1;
		const dirY = isTop ? -1 : 1;
		const denom = lockedRatio * lockedRatio + 1;
		const deltaH = (dx * dirX * lockedRatio + dy * dirY) / denom;
		let targetW = startW + deltaH * lockedRatio;

		const availW = Math.max(1, isLeft ? anchorX - boundLeft : boundRight - anchorX);
		const availH = Math.max(1, isTop ? anchorY - boundTop : boundBottom - anchorY);
		const maxW = Math.min(availW, availH * lockedRatio);
		const minW = Math.min(maxW, Math.max(safeMinW, safeMinH * lockedRatio));

		targetW = clampNumber(targetW, minW, maxW);
		const targetH = targetW / lockedRatio;

		return {
			cropX: isLeft ? anchorX - targetW : anchorX,
			cropY: isTop ? anchorY - targetH : anchorY,
			cropW: targetW,
			cropH: targetH,
		};
	}

	let left = startX;
	let top = startY;
	let right = startRight;
	let bottom = startBottom;

	if (handle === 'topLeft' || handle === 'bottomLeft' || handle === 'left') {
		left = clampNumber(startX + dx, boundLeft, right - safeMinW);
	}
	if (handle === 'topRight' || handle === 'bottomRight' || handle === 'right') {
		right = clampNumber(startRight + dx, left + safeMinW, boundRight);
	}
	if (handle === 'topLeft' || handle === 'topRight' || handle === 'top') {
		top = clampNumber(startY + dy, boundTop, bottom - safeMinH);
	}
	if (handle === 'bottomLeft' || handle === 'bottomRight' || handle === 'bottom') {
		bottom = clampNumber(startBottom + dy, top + safeMinH, boundBottom);
	}

	return {
		cropX: left,
		cropY: top,
		cropW: right - left,
		cropH: bottom - top,
	};
}

export function computeCropPixelRect(params: {
	cropX: number;
	cropY: number;
	cropW: number;
	cropH: number;
	tx: number;
	ty: number;
	scale: number;
	rotDeg: number;
	stageW: number;
	stageH: number;
	baseW0: number;
	baseH0: number;
	imgW: number;
	imgH: number;
}): { rect: ObjectRect; rotation: CropRotation } {
	const {
		cropX,
		cropY,
		cropW,
		cropH,
		tx,
		ty,
		scale,
		rotDeg,
		stageW,
		stageH,
		baseW0,
		baseH0,
		imgW,
		imgH,
	} = params;

	const rotation = normalizeRotationDeg(rotDeg);
	const effImgW = rotation === 90 || rotation === 270 ? imgH : imgW;
	const effImgH = rotation === 90 || rotation === 270 ? imgW : imgH;
	const { effBaseW, effBaseH } = getEffectiveBaseSize(baseW0, baseH0, rotation);

	const imgCurW = Math.max(1, effBaseW * scale);
	const imgCurH = Math.max(1, effBaseH * scale);
	const imgLeft = stageW / 2 + tx - imgCurW / 2;
	const imgTop = stageH / 2 + ty - imgCurH / 2;

	const normLeft = clampNumber((cropX - imgLeft) / imgCurW, 0, 1);
	const normTop = clampNumber((cropY - imgTop) / imgCurH, 0, 1);
	const normRight = clampNumber((cropX + cropW - imgLeft) / imgCurW, normLeft, 1);
	const normBottom = clampNumber((cropY + cropH - imgTop) / imgCurH, normTop, 1);

	const left = normLeft * effImgW;
	const top = normTop * effImgH;
	const width = Math.max(1, (normRight - normLeft) * effImgW);
	const height = Math.max(1, (normBottom - normTop) * effImgH);

	return {
		rect: { left, top, width, height },
		rotation,
	};
}
