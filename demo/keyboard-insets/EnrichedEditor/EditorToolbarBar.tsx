import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
	type LayoutChangeEvent,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	PanResponder,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { demoTheme } from '../../components/demoTheme';
import { EditorIcon, type EditorIconName } from './EditorIcons';

export const EDITOR_TOOLBAR_HEIGHT = 52;

export interface ToolbarButtonItem {
	key: string;
	icon?: EditorIconName;
	text?: string;
	accessibilityLabel: string;
	active?: boolean;
	disabled?: boolean;
	dividerBefore?: boolean;
	onPress: () => void;
}

interface EditorToolbarBarProps {
	buttons: ToolbarButtonItem[];
	drawerOpen: boolean;
	keyboardOpen: boolean;
	isTitleFocused: boolean;
	onToggleDrawer: () => void;
	onFocusBody: () => void;
	onDismiss: () => void;
}

export function EditorToolbarBar({
	buttons,
	drawerOpen,
	keyboardOpen,
	isTitleFocused,
	onToggleDrawer,
	onFocusBody,
	onDismiss,
}: EditorToolbarBarProps) {
	const canDismiss = keyboardOpen || drawerOpen;
	const [viewportWidth, setViewportWidth] = useState(0);
	const [contentWidth, setContentWidth] = useState(0);
	const [scrollX, setScrollX] = useState(0);

	const canDismissRef = useRef(canDismiss);
	const onDismissRef = useRef(onDismiss);
	const dismissedInGestureRef = useRef(false);
	canDismissRef.current = canDismiss;
	onDismissRef.current = onDismiss;

	const panResponder = useMemo(
		() =>
			PanResponder.create({
				onStartShouldSetPanResponderCapture: () => false,
				onMoveShouldSetPanResponderCapture: (_, gesture) => {
					if (!canDismissRef.current) return false;
					return gesture.dy > 10 && gesture.dy > Math.abs(gesture.dx) * 1.35;
				},
				onPanResponderGrant: () => {
					dismissedInGestureRef.current = false;
				},
				onPanResponderMove: (_, gesture) => {
					if (!dismissedInGestureRef.current && gesture.dy > 34) {
						dismissedInGestureRef.current = true;
						onDismissRef.current();
					}
				},
				onPanResponderRelease: (_, gesture) => {
					if (!dismissedInGestureRef.current && (gesture.dy > 22 || gesture.vy > 0.55)) {
						dismissedInGestureRef.current = true;
						onDismissRef.current();
					}
				},
			}),
		[],
	);

	const handleScrollLayout = useCallback((event: LayoutChangeEvent) => {
		const width = event.nativeEvent.layout.width;
		if (width > 0) {
			setViewportWidth(width);
		}
	}, []);

	const handleContentSizeChange = useCallback((width: number) => {
		if (width > 0) {
			setContentWidth(width);
		}
	}, []);

	const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
		setScrollX(event.nativeEvent.contentOffset.x);
	}, []);

	const hasMoreRight = contentWidth > viewportWidth + 6 && scrollX + viewportWidth < contentWidth - 8;
	const hasMoreLeft = scrollX > 8;

	return (
		<View style={styles.toolbar} {...panResponder.panHandlers}>
			{canDismiss ? <View pointerEvents="none" style={styles.grabber} /> : null}

			{isTitleFocused ? (
				<View style={styles.titleModeRow}>
					<View style={styles.titleModeCopy}>
						<View style={styles.titleModeDot} />
						<Text style={styles.titleModeHint} numberOfLines={1}>
							正在编辑标题
						</Text>
					</View>

					<Pressable
						accessible
						accessibilityRole="button"
						accessibilityLabel="进入正文继续编辑"
						onPress={onFocusBody}
						style={({ pressed }) => [styles.enterBodyBtn, pressed && styles.pressedSoft]}
					>
						<Text style={styles.enterBodyText}>进入正文</Text>
						<EditorIcon name="enter" size={14} color="#FFFFFF" />
					</Pressable>
				</View>
			) : (
				<>
					<Pressable
						accessible
						accessibilityRole="button"
						accessibilityLabel={drawerOpen ? '切回键盘' : '展开样式与配色抽屉'}
						accessibilityState={{ selected: drawerOpen }}
						onPress={onToggleDrawer}
						style={({ pressed }) => [
							styles.toolbarBtn,
							styles.drawerToggleBtn,
							drawerOpen && styles.toolbarBtnActive,
							pressed && styles.pressedSoft,
						]}
					>
						<EditorIcon
							name={drawerOpen ? 'keyboard' : 'palette'}
							size={18}
							color={drawerOpen ? '#FFFFFF' : demoTheme.colors.text}
						/>
					</Pressable>

					<View style={styles.toolbarDivider} />

					<View style={styles.scrollHost} onLayout={handleScrollLayout}>
						<ScrollView
							horizontal
							keyboardShouldPersistTaps="always"
							showsHorizontalScrollIndicator={false}
							scrollEventThrottle={32}
							onContentSizeChange={handleContentSizeChange}
							onScroll={handleScroll}
							contentContainerStyle={styles.toolbarScroll}
						>
							{buttons.map(btn => (
								<React.Fragment key={btn.key}>
									{btn.dividerBefore ? (
										<View style={styles.toolbarInlineDivider} />
									) : null}
									<Pressable
										accessible
										accessibilityRole="button"
										accessibilityLabel={btn.accessibilityLabel}
										accessibilityState={{
											selected: Boolean(btn.active),
											disabled: Boolean(btn.disabled),
										}}
										disabled={btn.disabled}
										onPress={btn.onPress}
										style={({ pressed }) => [
											styles.toolbarBtn,
											btn.active && styles.toolbarBtnActive,
											btn.disabled && styles.toolbarBtnDisabled,
											pressed && styles.pressedSoft,
										]}
									>
										{btn.icon ? (
											<EditorIcon
												name={btn.icon}
												size={17}
												color={btn.active ? '#FFFFFF' : demoTheme.colors.text}
											/>
										) : (
											<Text
												style={[
													styles.toolbarLabel,
													btn.active && styles.toolbarLabelActive,
												]}
											>
												{btn.text}
											</Text>
										)}
									</Pressable>
								</React.Fragment>
							))}
						</ScrollView>

						{hasMoreLeft ? (
							<View pointerEvents="none" style={styles.leftFadeEdge}>
								<View style={[styles.fadeBand, styles.fadeStrong]} />
								<View style={[styles.fadeBand, styles.fadeSoft]} />
							</View>
						) : null}

						{hasMoreRight ? (
							<View pointerEvents="none" style={styles.rightFadeEdge}>
								<View style={[styles.fadeBand, styles.fadeSoft]} />
								<View style={[styles.fadeBand, styles.fadeStrong]} />
								<View style={styles.rightChevronWrap}>
									<EditorIcon
										name="chevron-right"
										size={13}
										color={demoTheme.colors.subtle}
										strokeWidth={2.2}
									/>
								</View>
							</View>
						) : null}
					</View>
				</>
			)}

			{canDismiss ? (
				<>
					<View style={styles.toolbarDivider} />
					<Pressable
						accessible
						accessibilityRole="button"
						accessibilityLabel="收起键盘或面板"
						onPress={onDismiss}
						style={({ pressed }) => [styles.toolbarBtn, pressed && styles.pressedSoft]}
					>
						<EditorIcon name="keyboard-down" size={18} color={demoTheme.colors.muted} />
					</Pressable>
				</>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	toolbar: {
		height: EDITOR_TOOLBAR_HEIGHT,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 10,
		backgroundColor: demoTheme.colors.surface,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	grabber: {
		position: 'absolute',
		top: 3,
		left: '50%',
		marginLeft: -14,
		width: 28,
		height: 3,
		borderRadius: 1.5,
		backgroundColor: demoTheme.colors.line,
		opacity: 0.9,
	},
	scrollHost: {
		flex: 1,
		height: '100%',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	toolbarScroll: {
		alignItems: 'center',
		gap: 4,
		paddingLeft: 4,
		paddingRight: 22,
	},
	toolbarBtn: {
		width: 36,
		height: 34,
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
	},
	drawerToggleBtn: {
		backgroundColor: demoTheme.colors.background,
	},
	toolbarBtnActive: {
		backgroundColor: demoTheme.colors.text,
	},
	toolbarBtnDisabled: {
		opacity: 0.3,
	},
	toolbarLabel: {
		fontSize: 13,
		fontWeight: '700',
		color: demoTheme.colors.text,
		letterSpacing: -0.3,
	},
	toolbarLabelActive: {
		color: '#FFFFFF',
	},
	toolbarDivider: {
		width: StyleSheet.hairlineWidth,
		height: 20,
		backgroundColor: demoTheme.colors.line,
		marginHorizontal: 6,
	},
	toolbarInlineDivider: {
		width: StyleSheet.hairlineWidth,
		height: 16,
		backgroundColor: demoTheme.colors.line,
		marginHorizontal: 4,
	},
	leftFadeEdge: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		flexDirection: 'row',
	},
	rightFadeEdge: {
		position: 'absolute',
		right: 0,
		top: 0,
		bottom: 0,
		flexDirection: 'row',
		alignItems: 'center',
	},
	fadeBand: {
		width: 7,
		height: '100%',
	},
	fadeSoft: {
		backgroundColor: 'rgba(255, 255, 255, 0.58)',
	},
	fadeStrong: {
		backgroundColor: 'rgba(255, 255, 255, 0.94)',
	},
	rightChevronWrap: {
		width: 18,
		height: '100%',
		backgroundColor: demoTheme.colors.surface,
		alignItems: 'center',
		justifyContent: 'center',
	},
	titleModeRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 4,
		gap: 10,
	},
	titleModeCopy: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 7,
		flex: 1,
		minWidth: 0,
	},
	titleModeDot: {
		width: 6,
		height: 6,
		borderRadius: 3,
		backgroundColor: demoTheme.colors.blue,
	},
	titleModeHint: {
		fontSize: 13,
		fontWeight: '500',
		color: demoTheme.colors.muted,
	},
	enterBodyBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		height: 32,
		paddingHorizontal: 12,
		borderRadius: 9,
		backgroundColor: demoTheme.colors.text,
	},
	enterBodyText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: '#FFFFFF',
	},
	pressedSoft: {
		opacity: 0.65,
	},
});
