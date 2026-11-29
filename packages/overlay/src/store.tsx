import React, { useSyncExternalStore } from 'react';
import {
	AppRegistry,
	BackHandler,
	Platform,
	StyleSheet,
	View,
	type NativeEventSubscription,
} from 'react-native';
import NativeOverlay from './NativeOverlay';
import { seedOverlayMetrics, useOverlayMetrics } from './metrics';
import type {
	OverlayChannel,
	OverlayChannelComponentProps,
	OverlayChannelConfig,
	OverlayFrame,
	OverlayInsets,
	OverlayOptions,
	OverlayUpdateOptions,
} from './types';

const ROOT_MODULE_NAME = '__sdcx_overlay_root__';

interface OverlayEntry {
	key: string;
	sequence: number;
	element: React.ReactNode;
	passThroughTouches: boolean;
	zIndex: number;
	interceptBack: boolean;
	onHardwareBackPress?: () => void;
}

interface RootInitialProps {
	frame?: OverlayFrame;
	insets?: Partial<OverlayInsets>;
}

const entries = new Map<string, OverlayEntry>();
const storeListeners = new Set<() => void>();

let orderedEntries: readonly OverlayEntry[] = [];
let rootRegistered = false;
let autoKeySerial = 0;
let sequenceSerial = 0;
let lastVisible = false;
let lastPassThrough = true;
let backSubscription: NativeEventSubscription | null = null;

function rebuildOrderedEntries() {
	orderedEntries = Array.from(entries.values()).sort((a, b) => {
		if (a.zIndex !== b.zIndex) {
			return a.zIndex - b.zIndex;
		}
		return a.sequence - b.sequence;
	});
}

function notifyStoreListeners() {
	storeListeners.forEach(listener => listener());
}

function subscribeStore(listener: () => void): () => void {
	storeListeners.add(listener);
	return () => {
		storeListeners.delete(listener);
	};
}

function getOrderedEntries(): readonly OverlayEntry[] {
	return orderedEntries;
}

function findTopBackInterceptor(): OverlayEntry | null {
	for (let i = orderedEntries.length - 1; i >= 0; i--) {
		const entry = orderedEntries[i];
		if (entry.interceptBack) {
			return entry;
		}
	}
	return null;
}

function handleHardwareBackPress(): boolean {
	const top = findTopBackInterceptor();
	if (!top) {
		return false;
	}
	top.onHardwareBackPress?.();
	return true;
}

function syncBackHandler(moveToTop: boolean) {
	if (Platform.OS !== 'android') {
		return;
	}
	if (!findTopBackInterceptor()) {
		if (backSubscription) {
			backSubscription.remove();
			backSubscription = null;
		}
		return;
	}
	if (moveToTop && backSubscription) {
		backSubscription.remove();
		backSubscription = null;
	}
	if (!backSubscription) {
		backSubscription = BackHandler.addEventListener(
			'hardwareBackPress',
			handleHardwareBackPress,
		);
	}
}

function syncNativeHost(forceShow: boolean) {
	const visible = orderedEntries.length > 0;
	const passThrough = !orderedEntries.some(entry => !entry.passThroughTouches);
	if (!forceShow && visible === lastVisible && passThrough === lastPassThrough) {
		return;
	}
	lastVisible = visible;
	lastPassThrough = passThrough;
	NativeOverlay.setHost(ROOT_MODULE_NAME, visible, passThrough);
}

function OverlayRoot(props: RootInitialProps) {
	seedOverlayMetrics(props.frame, props.insets);
	const list = useSyncExternalStore(subscribeStore, getOrderedEntries, getOrderedEntries);

	if (list.length === 0) {
		return null;
	}

	return (
		<View style={styles.root} pointerEvents="box-none" collapsable={false}>
			{list.map(entry => (
				<View
					key={entry.key}
					style={[StyleSheet.absoluteFill, { zIndex: entry.zIndex }]}
					pointerEvents={entry.passThroughTouches ? 'box-none' : 'auto'}
					collapsable={false}
				>
					{entry.element}
				</View>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
});

function ensureRootRegistered() {
	if (rootRegistered) {
		return;
	}
	rootRegistered = true;
	AppRegistry.registerComponent(ROOT_MODULE_NAME, () => OverlayRoot);
}

export function showOverlay(element: React.ReactNode, options?: OverlayOptions): string {
	ensureRootRegistered();
	const key = options?.key ?? `__overlay_${++autoKeySerial}`;
	const existing = entries.get(key);
	const entry: OverlayEntry = {
		key,
		sequence: existing ? existing.sequence : ++sequenceSerial,
		element,
		passThroughTouches: options?.passThroughTouches ?? true,
		zIndex: options?.zIndex ?? 0,
		interceptBack: options?.interceptBack ?? false,
		onHardwareBackPress: options?.onHardwareBackPress,
	};
	entries.set(key, entry);
	rebuildOrderedEntries();
	syncNativeHost(true);
	syncBackHandler(entry.interceptBack);
	notifyStoreListeners();
	return key;
}

export function updateOverlay(
	key: string,
	element: React.ReactNode,
	options?: OverlayUpdateOptions,
) {
	const existing = entries.get(key);
	if (!existing) {
		return;
	}
	const next: OverlayEntry = {
		...existing,
		element,
		passThroughTouches: options?.passThroughTouches ?? existing.passThroughTouches,
		zIndex: options?.zIndex ?? existing.zIndex,
		interceptBack: options?.interceptBack ?? existing.interceptBack,
		onHardwareBackPress:
			options && 'onHardwareBackPress' in options
				? options.onHardwareBackPress
				: existing.onHardwareBackPress,
	};
	entries.set(key, next);
	rebuildOrderedEntries();
	syncNativeHost(false);
	syncBackHandler(Boolean(options?.interceptBack));
	notifyStoreListeners();
}

export function setOverlayOptions(key: string, options: OverlayUpdateOptions) {
	const existing = entries.get(key);
	if (!existing) {
		return;
	}
	updateOverlay(key, existing.element, options);
}

export function hideOverlay(key: string) {
	if (!entries.delete(key)) {
		return;
	}
	rebuildOrderedEntries();
	syncNativeHost(false);
	syncBackHandler(false);
	notifyStoreListeners();
}

export function hideAllOverlays() {
	if (entries.size === 0) {
		return;
	}
	entries.clear();
	rebuildOrderedEntries();
	syncNativeHost(false);
	syncBackHandler(false);
	notifyStoreListeners();
}

export function isOverlayVisible(key: string): boolean {
	return entries.has(key);
}

interface ChannelRendererProps<TState> {
	component: React.ComponentType<OverlayChannelComponentProps<TState>>;
	state: TState;
	passThroughTouches: boolean;
	zIndex: number;
	interceptBack: boolean;
}

function ChannelRenderer<TState>({
	component: Component,
	state,
	passThroughTouches,
	zIndex,
	interceptBack,
}: ChannelRendererProps<TState>) {
	const metrics = useOverlayMetrics();
	return (
		<Component
			state={state}
			metrics={metrics}
			passThroughTouches={passThroughTouches}
			zIndex={zIndex}
			interceptBack={interceptBack}
		/>
	);
}

export function createOverlayChannel<TState>(
	config: OverlayChannelConfig<TState>,
): OverlayChannel<TState> {
	const { key, component } = config;
	const defaultPassThrough = config.passThroughTouches ?? true;
	const defaultZIndex = config.zIndex ?? 0;
	const defaultInterceptBack = config.interceptBack ?? false;
	const defaultOnBack = config.onHardwareBackPress;

	let currentState: TState | null = null;
	let currentPassThrough = defaultPassThrough;
	let currentZIndex = defaultZIndex;
	let currentInterceptBack = defaultInterceptBack;
	let currentOnBack = defaultOnBack;
	const listeners = new Set<(state: TState | null) => void>();

	function notify() {
		listeners.forEach(listener => listener(currentState));
	}

	function renderElement(state: TState) {
		return (
			<ChannelRenderer
				component={component}
				state={state}
				passThroughTouches={currentPassThrough}
				zIndex={currentZIndex}
				interceptBack={currentInterceptBack}
			/>
		);
	}

	return {
		key,
		show(state: TState, options?: OverlayUpdateOptions): string {
			currentState = state;
			currentPassThrough = options?.passThroughTouches ?? defaultPassThrough;
			currentZIndex = options?.zIndex ?? defaultZIndex;
			currentInterceptBack = options?.interceptBack ?? defaultInterceptBack;
			currentOnBack =
				options && 'onHardwareBackPress' in options
					? options.onHardwareBackPress
					: defaultOnBack;
			showOverlay(renderElement(state), {
				key,
				passThroughTouches: currentPassThrough,
				zIndex: currentZIndex,
				interceptBack: currentInterceptBack,
				onHardwareBackPress: currentOnBack,
			});
			notify();
			return key;
		},
		update(state: TState, options?: OverlayUpdateOptions) {
			if (!isOverlayVisible(key)) {
				return;
			}
			currentState = state;
			currentPassThrough = options?.passThroughTouches ?? currentPassThrough;
			currentZIndex = options?.zIndex ?? currentZIndex;
			currentInterceptBack = options?.interceptBack ?? currentInterceptBack;
			currentOnBack =
				options && 'onHardwareBackPress' in options
					? options.onHardwareBackPress
					: currentOnBack;
			updateOverlay(key, renderElement(state), {
				passThroughTouches: currentPassThrough,
				zIndex: currentZIndex,
				interceptBack: currentInterceptBack,
				onHardwareBackPress: currentOnBack,
			});
			notify();
		},
		setOptions(options: OverlayUpdateOptions) {
			if (!isOverlayVisible(key) || currentState === null) {
				return;
			}
			currentPassThrough = options.passThroughTouches ?? currentPassThrough;
			currentZIndex = options.zIndex ?? currentZIndex;
			currentInterceptBack = options.interceptBack ?? currentInterceptBack;
			currentOnBack =
				'onHardwareBackPress' in options ? options.onHardwareBackPress : currentOnBack;
			updateOverlay(key, renderElement(currentState), {
				passThroughTouches: currentPassThrough,
				zIndex: currentZIndex,
				interceptBack: currentInterceptBack,
				onHardwareBackPress: currentOnBack,
			});
		},
		hide() {
			if (!isOverlayVisible(key) && currentState === null) {
				return;
			}
			currentState = null;
			hideOverlay(key);
			notify();
		},
		isVisible(): boolean {
			return isOverlayVisible(key);
		},
		getState(): TState | null {
			return isOverlayVisible(key) ? currentState : null;
		},
		subscribe(listener: (state: TState | null) => void): () => void {
			listeners.add(listener);
			listener(isOverlayVisible(key) ? currentState : null);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
