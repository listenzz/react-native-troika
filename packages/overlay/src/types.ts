import type React from 'react';

export const OverlayZIndex = {
	NOTICE: 100,
	BLOCKING: 200,
	TOAST: 300,
	SYSTEM: 400,
} as const;

export interface OverlayFrame {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface OverlayInsets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface OverlayMetrics {
	frame: OverlayFrame;
	insets: OverlayInsets;
}

export interface OverlayUpdateOptions {
	passThroughTouches?: boolean;
	zIndex?: number;
	interceptBack?: boolean;
	onHardwareBackPress?: () => void;
}

export interface OverlayOptions extends OverlayUpdateOptions {
	key?: string;
}

export interface OverlayChannelComponentProps<TState> {
	state: TState;
	metrics: OverlayMetrics;
	passThroughTouches: boolean;
	zIndex: number;
	interceptBack: boolean;
}

export interface OverlayChannelConfig<TState> {
	key: string;
	component: React.ComponentType<OverlayChannelComponentProps<TState>>;
	passThroughTouches?: boolean;
	zIndex?: number;
	interceptBack?: boolean;
	onHardwareBackPress?: () => void;
}

export interface OverlayChannel<TState> {
	readonly key: string;
	show(state: TState, options?: OverlayUpdateOptions): string;
	update(state: TState, options?: OverlayUpdateOptions): void;
	setOptions(options: OverlayUpdateOptions): void;
	hide(): void;
	isVisible(): boolean;
	getState(): TState | null;
	subscribe(listener: (state: TState | null) => void): () => void;
}
