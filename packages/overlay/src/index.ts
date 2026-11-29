import { getOverlayMetrics, subscribeOverlayMetrics, useOverlayMetrics } from './metrics';
import {
	createOverlayChannel,
	hideAllOverlays,
	hideOverlay,
	isOverlayVisible,
	setOverlayOptions,
	showOverlay,
	updateOverlay,
} from './store';
import {
	OverlayZIndex,
	type OverlayChannel,
	type OverlayChannelComponentProps,
	type OverlayChannelConfig,
	type OverlayFrame,
	type OverlayInsets,
	type OverlayMetrics,
	type OverlayOptions,
	type OverlayUpdateOptions,
} from './types';

const Overlay = {
	show: showOverlay,
	update: updateOverlay,
	setOptions: setOverlayOptions,
	hide: hideOverlay,
	hideAll: hideAllOverlays,
	isVisible: isOverlayVisible,
	getMetrics: getOverlayMetrics,
	subscribeMetrics: subscribeOverlayMetrics,
};

export {
	Overlay,
	OverlayZIndex,
	getOverlayMetrics,
	subscribeOverlayMetrics,
	useOverlayMetrics,
	createOverlayChannel,
};

export type {
	OverlayOptions,
	OverlayUpdateOptions,
	OverlayFrame,
	OverlayInsets,
	OverlayMetrics,
	OverlayChannel,
	OverlayChannelConfig,
	OverlayChannelComponentProps,
};
