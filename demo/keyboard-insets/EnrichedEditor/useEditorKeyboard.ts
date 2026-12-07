import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, type LayoutChangeEvent } from 'react-native';
import {
	Easing,
	interpolate,
	runOnJS,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated';
import type { KeyboardPositionPayload, KeyboardStatusPayload } from '@sdcx/keyboard-insets';

const TARGET_NONE = 0;
const TARGET_KEYBOARD = 1;
const TARGET_DRAWER = 2;

const DEFAULT_DRAWER_HEIGHT = 292;
const MIN_DRAWER_HEIGHT = 248;
const MIN_TRACKED_KEYBOARD_HEIGHT = 160;

const DRAWER_DURATION = 220;
const FLOATING_DURATION = 170;
const DRAWER_EASING = Easing.out(Easing.cubic);
const HARDWARE_KEYBOARD_FALLBACK_MS = 380;

interface UseEditorKeyboardOptions {
	bottomInset: number;
	cardBaseBottom?: number;
	onBeforeDismissKeyboard?: () => void;
	onDismissKeyboard?: () => void;
	onFocusEditor?: () => void;
}

function resolveKeyboardHeight(
	position: number,
	keyboardHeight: number,
	previousHeight: number,
) {
	'worklet';
	if (keyboardHeight <= 0) {
		return 0;
	}
	return interpolate(position, [0, keyboardHeight], [previousHeight, keyboardHeight], 'clamp');
}

function resolveRaisedHeight(
	target: number,
	position: number,
	keyboardHeight: number,
	previousHeight: number,
	drawerPosition: number,
) {
	'worklet';
	if (target === TARGET_KEYBOARD) {
		return resolveKeyboardHeight(position, keyboardHeight, previousHeight);
	}
	if (target === TARGET_DRAWER) {
		return drawerPosition;
	}
	return resolveKeyboardHeight(position, keyboardHeight, 0);
}

export function useEditorKeyboard({
	bottomInset,
	cardBaseBottom = 64,
	onBeforeDismissKeyboard,
	onDismissKeyboard,
	onFocusEditor,
}: UseEditorKeyboardOptions) {
	const position = useSharedValue(0);
	const height = useSharedValue(0);
	const shown = useSharedValue(false);
	const activeTarget = useSharedValue(TARGET_NONE);
	const previousHeight = useSharedValue(0);
	const drawerHeight = useSharedValue(DEFAULT_DRAWER_HEIGHT);
	const drawerPosition = useSharedValue(0);
	const drawerVisible = useSharedValue(0);
	const animatedCardBaseBottom = useSharedValue(cardBaseBottom);
	const bottomInsetValue = useSharedValue(bottomInset);

	const [drawerOpen, setDrawerOpen] = useState(false);
	const [keyboardOpen, setKeyboardOpen] = useState(false);
	const [settledInset, setSettledInset] = useState(0);
	const [liveKeyboardHeight, setLiveKeyboardHeight] = useState(0);
	const [lastKeyboardHeight, setLastKeyboardHeight] = useState(0);

	const drawerPanelHeight =
		lastKeyboardHeight > 0
			? Math.max(MIN_DRAWER_HEIGHT, lastKeyboardHeight)
			: DEFAULT_DRAWER_HEIGHT;

	const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const hasMountedCardBaseRef = useRef(false);

	const clearFallbackTimer = useCallback(() => {
		if (fallbackTimerRef.current !== null) {
			clearTimeout(fallbackTimerRef.current);
			fallbackTimerRef.current = null;
		}
	}, []);

	useEffect(() => clearFallbackTimer, [clearFallbackTimer]);

	useEffect(() => {
		drawerHeight.value = drawerPanelHeight;
	}, [drawerHeight, drawerPanelHeight]);

	useEffect(() => {
		bottomInsetValue.value = bottomInset;
	}, [bottomInset, bottomInsetValue]);

	useEffect(() => {
		if (!hasMountedCardBaseRef.current) {
			hasMountedCardBaseRef.current = true;
			animatedCardBaseBottom.value = cardBaseBottom;
			return;
		}
		animatedCardBaseBottom.value = withTiming(cardBaseBottom, {
			duration: FLOATING_DURATION,
			easing: DRAWER_EASING,
		});
	}, [animatedCardBaseBottom, cardBaseBottom]);

	const dismissSystemKeyboard = useCallback(() => {
		onBeforeDismissKeyboard?.();
		Keyboard.dismiss();
		onDismissKeyboard?.();
	}, [onBeforeDismissKeyboard, onDismissKeyboard]);

	const trackKeyboardHeight = useCallback((nextHeight: number) => {
		const rounded = Math.round(nextHeight);
		if (rounded >= MIN_TRACKED_KEYBOARD_HEIGHT) {
			setLastKeyboardHeight(prev => (Math.abs(prev - rounded) >= 2 ? rounded : prev));
		}
	}, []);

	const markKeyboardOpening = useCallback(
		(nextHeight: number) => {
			clearFallbackTimer();
			setDrawerOpen(false);
			setKeyboardOpen(true);
			if (nextHeight > 0) {
				setLiveKeyboardHeight(Math.round(nextHeight));
				trackKeyboardHeight(nextHeight);
			}
		},
		[clearFallbackTimer, trackKeyboardHeight],
	);

	const syncDrawerSettled = useCallback(
		(targetHeight: number) => {
			setSettledInset(Math.max(0, targetHeight - bottomInset));
		},
		[bottomInset],
	);

	const clearSettledInset = useCallback(() => {
		setSettledInset(0);
	}, []);

	const syncSettled = useCallback(
		(nextKeyboardOpen: boolean, nextHeight: number, nextDrawerOpen: boolean) => {
			setKeyboardOpen(nextKeyboardOpen);
			setLiveKeyboardHeight(Math.round(nextHeight));
			if (nextKeyboardOpen) {
				clearFallbackTimer();
				setDrawerOpen(false);
				trackKeyboardHeight(nextHeight);
				setSettledInset(Math.max(0, nextHeight - bottomInset));
			} else if (!nextDrawerOpen) {
				setSettledInset(0);
			}
		},
		[bottomInset, clearFallbackTimer, trackKeyboardHeight],
	);

	const onStatusChanged = useCallback(
		(e: KeyboardStatusPayload) => {
			'worklet';
			const wasShown = shown.value;
			height.value = e.height;
			shown.value = e.shown;

			if (e.shown) {
				if (wasShown && activeTarget.value === TARGET_DRAWER) {
					return;
				}

				if (!wasShown) {
					if (activeTarget.value === TARGET_DRAWER) {
						previousHeight.value = drawerPosition.value;
						drawerPosition.value = previousHeight.value;
					} else {
						previousHeight.value = 0;
					}
					runOnJS(markKeyboardOpening)(e.height);
				}

				activeTarget.value = TARGET_KEYBOARD;

				if (!e.transitioning) {
					drawerVisible.value = 0;
					drawerPosition.value = 0;
					runOnJS(syncSettled)(true, e.height, false);
				}
				return;
			}

			if (activeTarget.value === TARGET_KEYBOARD) {
				activeTarget.value = TARGET_NONE;
				previousHeight.value = 0;
				// Expanding back to full height: update inner content up front behind the clipping shell
				// so sliding down reveals real content instead of blank space.
				runOnJS(clearSettledInset)();
			}

			if (!e.transitioning) {
				runOnJS(syncSettled)(false, 0, activeTarget.value === TARGET_DRAWER);
			}
		},
		[
			activeTarget,
			clearSettledInset,
			drawerPosition,
			drawerVisible,
			height,
			markKeyboardOpening,
			previousHeight,
			shown,
			syncSettled,
		],
	);

	const onPositionChanged = useCallback(
		(e: KeyboardPositionPayload) => {
			'worklet';
			position.value = e.position;
		},
		[position],
	);

	const currentRaisedHeight = useCallback(() => {
		const target = activeTarget.value;
		if (target === TARGET_KEYBOARD || target === TARGET_NONE) {
			return resolveKeyboardHeight(
				position.value,
				height.value,
				target === TARGET_KEYBOARD ? previousHeight.value : 0,
			);
		}
		return drawerPosition.value;
	}, [activeTarget, drawerPosition, height, position, previousHeight]);

	const openDrawer = useCallback(() => {
		clearFallbackTimer();
		const startHeight = currentRaisedHeight();
		const targetHeight = drawerHeight.value;
		drawerPosition.value = startHeight;
		drawerVisible.value = 1;
		previousHeight.value = 0;
		activeTarget.value = TARGET_DRAWER;
		setKeyboardOpen(false);
		setDrawerOpen(true);

		if (Math.abs(startHeight - targetHeight) < 1) {
			// Keyboard and drawer heights match: lock in place with zero vertical jump.
			drawerPosition.value = targetHeight;
			setSettledInset(Math.max(0, targetHeight - bottomInset));
		} else {
			if (startHeight > targetHeight) {
				// Expanding slightly from a taller keyboard: update inner height immediately behind the shell.
				setSettledInset(Math.max(0, targetHeight - bottomInset));
			}

			drawerPosition.value = withTiming(
				targetHeight,
				{ duration: DRAWER_DURATION, easing: DRAWER_EASING },
				finished => {
					if (finished && activeTarget.value === TARGET_DRAWER) {
						runOnJS(syncDrawerSettled)(targetHeight);
					}
				},
			);
		}

		dismissSystemKeyboard();
	}, [
		activeTarget,
		bottomInset,
		clearFallbackTimer,
		currentRaisedHeight,
		dismissSystemKeyboard,
		drawerHeight,
		drawerPosition,
		drawerVisible,
		previousHeight,
		syncDrawerSettled,
	]);

	const closeDrawer = useCallback(() => {
		clearFallbackTimer();
		if (activeTarget.value !== TARGET_DRAWER) {
			setDrawerOpen(false);
			return;
		}
		previousHeight.value = 0;
		setDrawerOpen(false);
		setSettledInset(0);

		drawerPosition.value = withTiming(
			0,
			{ duration: DRAWER_DURATION, easing: DRAWER_EASING },
			finished => {
				if (finished && activeTarget.value === TARGET_DRAWER && !shown.value) {
					activeTarget.value = TARGET_NONE;
					drawerVisible.value = 0;
				}
			},
		);
	}, [
		activeTarget,
		clearFallbackTimer,
		drawerPosition,
		drawerVisible,
		previousHeight,
		shown,
	]);

	const notifyFocusTransferToKeyboard = useCallback(() => {
		if (activeTarget.value !== TARGET_DRAWER) {
			return;
		}
		clearFallbackTimer();
		// If a hardware keyboard suppresses the software IME, collapse the drawer instead of getting stuck.
		fallbackTimerRef.current = setTimeout(() => {
			fallbackTimerRef.current = null;
			if (!shown.value && activeTarget.value === TARGET_DRAWER) {
				closeDrawer();
			}
		}, HARDWARE_KEYBOARD_FALLBACK_MS);
	}, [activeTarget, clearFallbackTimer, closeDrawer, shown]);

	const switchDrawerToKeyboard = useCallback(() => {
		notifyFocusTransferToKeyboard();
		onFocusEditor?.();
	}, [notifyFocusTransferToKeyboard, onFocusEditor]);

	const dismissAll = useCallback(() => {
		clearFallbackTimer();
		if (activeTarget.value === TARGET_DRAWER) {
			closeDrawer();
		}
		dismissSystemKeyboard();
	}, [activeTarget, clearFallbackTimer, closeDrawer, dismissSystemKeyboard]);

	const onDrawerLayout = useCallback(
		(event: LayoutChangeEvent) => {
			const nextHeight = event.nativeEvent.layout.height;
			if (nextHeight > 0 && Math.abs(drawerHeight.value - nextHeight) >= 1) {
				drawerHeight.value = nextHeight;
				if (activeTarget.value === TARGET_DRAWER && drawerOpen) {
					drawerPosition.value = nextHeight;
					setSettledInset(Math.max(0, nextHeight - bottomInset));
				}
			}
		},
		[activeTarget, bottomInset, drawerHeight, drawerOpen, drawerPosition],
	);

	const dockAnimatedStyle = useAnimatedStyle(() => {
		const raised = resolveRaisedHeight(
			activeTarget.value,
			position.value,
			height.value,
			previousHeight.value,
			drawerPosition.value,
		);
		return {
			transform: [{ translateY: -Math.max(0, raised - bottomInsetValue.value) }],
		};
	});

	const cardAnimatedStyle = useAnimatedStyle(() => {
		const raised = resolveRaisedHeight(
			activeTarget.value,
			position.value,
			height.value,
			previousHeight.value,
			drawerPosition.value,
		);
		return {
			bottom: animatedCardBaseBottom.value + Math.max(0, raised - bottomInsetValue.value),
		};
	});

	const drawerAnimatedStyle = useAnimatedStyle(() => ({
		opacity: drawerVisible.value > 0 ? 1 : 0,
		transform: [{ translateY: drawerHeight.value - drawerPosition.value }],
	}));

	return {
		drawerOpen,
		keyboardOpen,
		settledInset,
		liveKeyboardHeight,
		drawerPanelHeight,
		dockAnimatedStyle,
		cardAnimatedStyle,
		drawerAnimatedStyle,
		onPositionChanged,
		onStatusChanged,
		onDrawerLayout,
		openDrawer,
		closeDrawer,
		notifyFocusTransferToKeyboard,
		switchDrawerToKeyboard,
		dismissAll,
	};
}
