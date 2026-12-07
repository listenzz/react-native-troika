import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	Alert,
	BackHandler,
	type GestureResponderEvent,
	type LayoutChangeEvent,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import HapticFeedback from 'react-native-haptic-feedback';
import Reanimated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
	CoreBridge,
	PlaceholderBridge,
	RichText,
	TenTapStartKit,
	useBridgeState,
	useEditorBridge,
	useEditorContent,
	type BridgeState,
} from '@10play/tentap-editor';
import type { OnChangeStateEvent } from 'react-native-enriched-html';

import { DemoBackButton, DemoPill, demoTheme } from '../../components/DemoKit';
import { RekeyboardInsetsView } from '../KeyboardChatReanimated/RekeyboardInsetsView';
import { EditorIcon } from '../EnrichedEditor/EditorIcons';
import {
	EDITOR_TOOLBAR_HEIGHT,
	EditorToolbarBar,
	type ToolbarButtonItem,
} from '../EnrichedEditor/EditorToolbarBar';
import { FormatDrawer } from '../EnrichedEditor/FormatDrawer';
import { formatHtmlForPreview } from '../EnrichedEditor/editorConfig';
import { useEditorKeyboard } from '../EnrichedEditor/useEditorKeyboard';
import {
	buildTenTapPreviewDocument,
	INITIAL_TENTAP_HTML,
	INITIAL_TENTAP_TITLE,
	TENTAP_CUSTOM_CSS,
	TENTAP_ENSURE_CARET_VISIBLE_SCRIPT,
	TENTAP_RESTORE_IME_SCRIPT,
	TENTAP_SUPPRESS_IME_SCRIPT,
} from './editorHtml';

type EditorTab = 'edit' | 'preview' | 'html';
type FocusedField = 'none' | 'title' | 'body';

const CARD_TOP_MARGIN = 12;
const CARD_BOTTOM_GAP = 12;

function toDrawerStylesState(state: BridgeState): OnChangeStateEvent {
	const flag = (isActive: boolean) => ({ isActive, isConflicting: false, isBlocking: false });
	return {
		bold: flag(Boolean(state.isBoldActive)),
		italic: flag(Boolean(state.isItalicActive)),
		underline: flag(Boolean(state.isUnderlineActive)),
		strikeThrough: flag(Boolean(state.isStrikeActive)),
		inlineCode: flag(Boolean(state.isCodeActive)),
		h1: flag(state.headingLevel === 1),
		h2: flag(state.headingLevel === 2),
		h3: flag(state.headingLevel === 3),
		h4: flag(false),
		h5: flag(false),
		h6: flag(false),
		codeBlock: flag(false),
		blockQuote: flag(Boolean(state.isBlockquoteActive)),
		orderedList: flag(Boolean(state.isOrderedListActive)),
		unorderedList: flag(Boolean(state.isBulletListActive)),
		checkboxList: flag(Boolean(state.isTaskListActive)),
		link: flag(Boolean(state.isLinkActive)),
		image: flag(false),
		mention: flag(false),
		alignment: 'left',
		customStyle: {
			foregroundColor: state.activeColor ?? '',
			backgroundColor: state.activeHighlight ?? '',
			fontSize: 0,
			fontFamily: '',
		},
	};
}

function getActiveBlockLabel(state: BridgeState): string {
	if (state.headingLevel === 1) return 'H1 标题';
	if (state.headingLevel === 2) return 'H2 标题';
	if (state.headingLevel === 3) return 'H3 小节';
	if (state.isBlockquoteActive) return '引用';
	if (state.isTaskListActive) return '清单';
	if (state.isBulletListActive) return '无序列表';
	if (state.isOrderedListActive) return '有序列表';
	return '正文';
}

function triggerTick() {
	HapticFeedback.trigger(Platform.OS === 'ios' ? 'selection' : 'clockTick');
}

const TENTAP_BRIDGES = [
	...TenTapStartKit,
	CoreBridge.configureCSS(TENTAP_CUSTOM_CSS),
	PlaceholderBridge.configureExtension({
		placeholder: '开始写作，支持 Markdown 快捷键与富文本排版...',
	}),
];

function WebViewEditorScreen() {
	const insets = useSafeAreaInsets();
	const titleInputRef = useRef<ComponentRef<typeof TextInput>>(null);
	const linkInputRef = useRef<ComponentRef<typeof TextInput>>(null);
	const imeBridgeInputRef = useRef<ComponentRef<typeof TextInput>>(null);
	const refocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const webTouchRef = useRef<{ x: number; y: number; time: number; moved: boolean } | null>(null);
	const prevWebFocusedRef = useRef(false);
	const imeSuppressedRef = useRef(false);

	const [tab, setTab] = useState<EditorTab>('edit');
	const [focusedField, setFocusedField] = useState<FocusedField>('none');
	const [title, setTitle] = useState(INITIAL_TENTAP_TITLE);
	const [snapshotHtml, setSnapshotHtml] = useState(INITIAL_TENTAP_HTML);
	const [linkBarOpen, setLinkBarOpen] = useState(false);
	const [linkUrl, setLinkUrl] = useState('https://');
	const [previewNotice, setPreviewNotice] = useState<string | null>(null);
	const [previewHeight, setPreviewHeight] = useState(420);
	const [workspaceHeight, setWorkspaceHeight] = useState(0);
	const [suppressWebKeyboard, setSuppressWebKeyboard] = useState(false);

	const editor = useEditorBridge({
		bridgeExtensions: TENTAP_BRIDGES,
		initialContent: INITIAL_TENTAP_HTML,
		avoidIosKeyboard: false,
		scrollBottomOffset: 0,
		mergeStyles: true,
	});

	// Our RekeyboardInsetsView + settledCardHeight already shrinks RichText to sit completely
	// above the toolbar and keyboard. Clamp TenTap's transient useKeyboardCover scrollThreshold
	// so it never injects a 250–360px scrollMargin that catapults the caret to the top edge.
	useEffect(() => {
		const rawUpdate = editor.updateScrollThresholdAndMargin;
		if (!rawUpdate) return;
		const clampedUpdate = (offset: number) => {
			rawUpdate(Math.min(Math.max(0, offset), 24));
		};
		editor.updateScrollThresholdAndMargin = clampedUpdate;
		return () => {
			if (editor.updateScrollThresholdAndMargin === clampedUpdate) {
				editor.updateScrollThresholdAndMargin = rawUpdate;
			}
		};
	}, [editor]);

	const editorState = useBridgeState(editor);
	const liveHtml = useEditorContent(editor, { type: 'html', debounceInterval: 150 });

	useEffect(() => {
		if (typeof liveHtml === 'string' && liveHtml.length > 0) {
			setSnapshotHtml(liveHtml);
		}
	}, [liveHtml]);

	const clearRefocusTimer = useCallback(() => {
		if (refocusTimerRef.current !== null) {
			clearTimeout(refocusTimerRef.current);
			refocusTimerRef.current = null;
		}
	}, []);

	useEffect(() => clearRefocusTimer, [clearRefocusTimer]);

	const suppressWebIme = useCallback(() => {
		imeSuppressedRef.current = true;
		setSuppressWebKeyboard(true);
		editor.injectJS(TENTAP_SUPPRESS_IME_SCRIPT);
	}, [editor]);

	const restoreWebIme = useCallback(() => {
		imeSuppressedRef.current = false;
		setSuppressWebKeyboard(false);
		editor.injectJS(TENTAP_RESTORE_IME_SCRIPT);
	}, [editor]);

	const extraFloatingHeight = linkBarOpen ? 92 : 0;
	const cardBaseBottom = EDITOR_TOOLBAR_HEIGHT + CARD_BOTTOM_GAP + extraFloatingHeight;

	const dismissWebKeyboard = useCallback(() => {
		titleInputRef.current?.blur();
		editor.blur();
	}, [editor]);

	const focusWebEditor = useCallback(() => {
		clearRefocusTimer();
		const wasSuppressed = imeSuppressedRef.current;
		restoreWebIme();

		if (Platform.OS === 'android' && wasSuppressed) {
			// Android Chromium won't show the IME merely from removing inputmode="none" while
			// WebView stays focused; briefly focusing a hidden TextInput raises the IME reliably.
			imeBridgeInputRef.current?.focus();
			refocusTimerRef.current = setTimeout(() => {
				refocusTimerRef.current = null;
				editor.focus(true);
			}, 60);
			return;
		}

		if (Platform.OS === 'ios' && wasSuppressed) {
			// Give WKWebView one frame to flip keyboardDisplayRequiresUserAction back to false.
			refocusTimerRef.current = setTimeout(() => {
				refocusTimerRef.current = null;
				editor.focus(true);
			}, 36);
			return;
		}

		editor.focus(true);
	}, [clearRefocusTimer, editor, restoreWebIme]);

	const {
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
	} = useEditorKeyboard({
		bottomInset: insets.bottom,
		cardBaseBottom,
		onDismissKeyboard: dismissWebKeyboard,
		onFocusEditor: focusWebEditor,
	});

	// Always release inputmode suppression whenever FormatDrawer closes by any path.
	useEffect(() => {
		if (!drawerOpen && imeSuppressedRef.current) {
			restoreWebIme();
		}
	}, [drawerOpen, restoreWebIme]);

	// Once keyboard or drawer finishes settling (or swaps cleanly at the same height), ensure the
	// caret sits comfortably inside the visible band (fixing top-edge over-scroll or bottom clipping).
	useEffect(() => {
		if (tab !== 'edit' || settledInset <= 0 || (!keyboardOpen && !drawerOpen)) return;
		const timer = setTimeout(() => {
			editor.injectJS(TENTAP_ENSURE_CARET_VISIBLE_SCRIPT);
		}, 120);
		return () => clearTimeout(timer);
	}, [drawerOpen, editor, keyboardOpen, settledInset, tab]);

	// Track WebView focus transitions cleanly without racing against LinkBar opening.
	useEffect(() => {
		const isFocused = Boolean(editorState.isFocused);
		if (isFocused && !prevWebFocusedRef.current) {
			setFocusedField('body');
			setLinkBarOpen(false);
		} else if (!isFocused && prevWebFocusedRef.current) {
			setFocusedField(prev => (prev === 'body' ? 'none' : prev));
		}
		prevWebFocusedRef.current = isFocused;
	}, [editorState.isFocused]);

	useEffect(() => {
		if (!linkBarOpen) return;
		const timer = setTimeout(() => {
			linkInputRef.current?.focus();
		}, 40);
		return () => clearTimeout(timer);
	}, [linkBarOpen]);

	useEffect(() => {
		if (Platform.OS !== 'android' || tab !== 'edit') {
			return;
		}
		if (!linkBarOpen && !drawerOpen) {
			return;
		}
		const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
			if (linkBarOpen) {
				setLinkBarOpen(false);
				focusWebEditor();
				return true;
			}
			if (drawerOpen) {
				restoreWebIme();
				closeDrawer();
				return true;
			}
			return false;
		});
		return () => subscription.remove();
	}, [closeDrawer, drawerOpen, focusWebEditor, linkBarOpen, restoreWebIme, tab]);

	const handleWorkspaceLayout = useCallback((event: LayoutChangeEvent) => {
		const nextHeight = event.nativeEvent.layout.height;
		if (nextHeight > 0) {
			setWorkspaceHeight(prev => (Math.abs(prev - nextHeight) > 0.5 ? nextHeight : prev));
		}
	}, []);

	// Passive tap detector on the WebView container: if the user taps inside the document
	// while FormatDrawer is open (not scrolling), seamlessly switch from drawer back to keyboard.
	const handleWebTouchStart = useCallback(
		(e: GestureResponderEvent) => {
			if (!drawerOpen) {
				webTouchRef.current = null;
				return;
			}
			webTouchRef.current = {
				x: e.nativeEvent.pageX,
				y: e.nativeEvent.pageY,
				time: Date.now(),
				moved: false,
			};
		},
		[drawerOpen],
	);

	const handleWebTouchMove = useCallback((e: GestureResponderEvent) => {
		const start = webTouchRef.current;
		if (!start || start.moved) return;
		const dx = Math.abs(e.nativeEvent.pageX - start.x);
		const dy = Math.abs(e.nativeEvent.pageY - start.y);
		if (dx > 10 || dy > 10) {
			start.moved = true;
		}
	}, []);

	const handleWebTouchEnd = useCallback(() => {
		const start = webTouchRef.current;
		webTouchRef.current = null;
		if (!drawerOpen || !start || start.moved) return;
		if (Date.now() - start.time < 350) {
			switchDrawerToKeyboard();
		}
	}, [drawerOpen, switchDrawerToKeyboard]);

	const previewSource = useMemo(
		() => ({ html: buildTenTapPreviewDocument(snapshotHtml) }),
		[snapshotHtml],
	);

	const drawerStylesState = useMemo(() => toDrawerStylesState(editorState), [editorState]);
	const activeBlockLabel = useMemo(
		() => (focusedField === 'title' ? '标题' : getActiveBlockLabel(editorState)),
		[editorState, focusedField],
	);

	const charCount = useMemo(
		() => snapshotHtml.replace(/<[^>]+>/g, '').replace(/\s+/g, '').length,
		[snapshotHtml],
	);

	const settledCardHeight =
		workspaceHeight > 0
			? Math.max(
					160,
					workspaceHeight -
						CARD_TOP_MARGIN -
						cardBaseBottom -
						settledInset -
						StyleSheet.hairlineWidth * 2,
			  )
			: undefined;

	const handlePreviewMessage = useCallback((event: WebViewMessageEvent) => {
		try {
			const msg = JSON.parse(event.nativeEvent.data);
			if (msg.type === 'previewHeight' && typeof msg.height === 'number' && msg.height > 80) {
				setPreviewHeight(msg.height);
			} else if (msg.type === 'previewLink') {
				setPreviewNotice(`点击链接：${msg.url}`);
			}
		} catch {
			// Ignore malformed bridge messages
		}
	}, []);

	const switchTab = useCallback(
		async (nextTab: EditorTab) => {
			if (nextTab === tab) return;
			triggerTick();
			setPreviewNotice(null);
			if (nextTab !== 'edit') {
				setLinkBarOpen(false);
				setFocusedField('none');
				restoreWebIme();
				dismissAll();
				try {
					const html = await editor.getHTML();
					if (html) {
						setSnapshotHtml(html);
					}
				} catch {
					// Keep previous snapshot if WebView read is interrupted
				}
			}
			setTab(nextTab);
		},
		[dismissAll, editor, restoreWebIme, tab],
	);

	const performReset = useCallback(() => {
		triggerTick();
		setTitle(INITIAL_TENTAP_TITLE);
		setSnapshotHtml(INITIAL_TENTAP_HTML);
		setLinkBarOpen(false);
		setPreviewNotice(null);
		editor.setContent(INITIAL_TENTAP_HTML);
	}, [editor]);

	const handleReset = useCallback(() => {
		triggerTick();
		Alert.alert('重置示例文档', '将恢复初始标题与正文内容，当前修改会被清空。', [
			{ text: '取消', style: 'cancel' },
			{ text: '重置', style: 'destructive', onPress: performReset },
		]);
	}, [performReset]);

	const handleToggleDrawer = useCallback(() => {
		triggerTick();
		setLinkBarOpen(false);
		if (drawerOpen) {
			switchDrawerToKeyboard();
		} else {
			suppressWebIme();
			openDrawer();
		}
	}, [drawerOpen, openDrawer, suppressWebIme, switchDrawerToKeyboard]);

	const handleOpenLinkBar = useCallback(() => {
		triggerTick();
		if (linkBarOpen) {
			setLinkBarOpen(false);
			focusWebEditor();
			return;
		}
		setLinkUrl(editorState.activeLink || 'https://github.com/10play/10tap-editor');
		if (drawerOpen) {
			restoreWebIme();
			notifyFocusTransferToKeyboard();
		}
		setLinkBarOpen(true);
	}, [
		drawerOpen,
		editorState.activeLink,
		focusWebEditor,
		linkBarOpen,
		notifyFocusTransferToKeyboard,
		restoreWebIme,
	]);

	const handleApplyLink = useCallback(() => {
		const normalizedUrl = linkUrl.trim();
		if (!normalizedUrl) return;
		triggerTick();
		editor.setLink(normalizedUrl);
		setLinkBarOpen(false);
		focusWebEditor();
	}, [editor, focusWebEditor, linkUrl]);

	const handleRemoveLink = useCallback(() => {
		triggerTick();
		editor.setLink('');
		setLinkBarOpen(false);
		focusWebEditor();
	}, [editor, focusWebEditor]);

	const handleCancelLink = useCallback(() => {
		triggerTick();
		setLinkBarOpen(false);
		focusWebEditor();
	}, [focusWebEditor]);

	const handleDismiss = useCallback(() => {
		triggerTick();
		setLinkBarOpen(false);
		restoreWebIme();
		dismissAll();
	}, [dismissAll, restoreWebIme]);

	const runFormat = useCallback(
		(action: () => void) => {
			triggerTick();
			if (drawerOpen && !imeSuppressedRef.current) {
				suppressWebIme();
			}
			action();
		},
		[drawerOpen, suppressWebIme],
	);

	const keyboardBadge = drawerOpen
		? '样式抽屉'
		: keyboardOpen
		? `键盘 ${liveKeyboardHeight}pt`
		: '收起态';

	const toolbarButtons: ToolbarButtonItem[] = [
		{
			key: 'undo',
			icon: 'undo',
			accessibilityLabel: '撤销',
			disabled: !editorState.canUndo,
			onPress: () => runFormat(() => editor.undo()),
		},
		{
			key: 'redo',
			icon: 'redo',
			accessibilityLabel: '重做',
			disabled: !editorState.canRedo,
			onPress: () => runFormat(() => editor.redo()),
		},
		{
			key: 'bold',
			icon: 'bold',
			accessibilityLabel: '加粗',
			dividerBefore: true,
			active: Boolean(editorState.isBoldActive),
			onPress: () => runFormat(() => editor.toggleBold()),
		},
		{
			key: 'italic',
			icon: 'italic',
			accessibilityLabel: '斜体',
			active: Boolean(editorState.isItalicActive),
			onPress: () => runFormat(() => editor.toggleItalic()),
		},
		{
			key: 'underline',
			icon: 'underline',
			accessibilityLabel: '下划线',
			active: Boolean(editorState.isUnderlineActive),
			onPress: () => runFormat(() => editor.toggleUnderline()),
		},
		{
			key: 'strike',
			icon: 'strike',
			accessibilityLabel: '删除线',
			active: Boolean(editorState.isStrikeActive),
			onPress: () => runFormat(() => editor.toggleStrike()),
		},
		{
			key: 'code',
			icon: 'code',
			accessibilityLabel: '行内代码',
			active: Boolean(editorState.isCodeActive),
			onPress: () => runFormat(() => editor.toggleCode()),
		},
		{
			key: 'h1',
			text: 'H1',
			accessibilityLabel: '一级标题',
			dividerBefore: true,
			active: editorState.headingLevel === 1,
			onPress: () => runFormat(() => editor.toggleHeading(1)),
		},
		{
			key: 'h2',
			text: 'H2',
			accessibilityLabel: '二级标题',
			active: editorState.headingLevel === 2,
			onPress: () => runFormat(() => editor.toggleHeading(2)),
		},
		{
			key: 'quote',
			icon: 'quote',
			accessibilityLabel: '引用块',
			active: Boolean(editorState.isBlockquoteActive),
			onPress: () => runFormat(() => editor.toggleBlockquote()),
		},
		{
			key: 'checkbox',
			icon: 'checkbox',
			accessibilityLabel: '任务清单',
			dividerBefore: true,
			active: Boolean(editorState.isTaskListActive),
			onPress: () => runFormat(() => editor.toggleTaskList()),
		},
		{
			key: 'ul',
			icon: 'ul',
			accessibilityLabel: '无序列表',
			active: Boolean(editorState.isBulletListActive),
			onPress: () => runFormat(() => editor.toggleBulletList()),
		},
		{
			key: 'ol',
			icon: 'ol',
			accessibilityLabel: '有序列表',
			active: Boolean(editorState.isOrderedListActive),
			onPress: () => runFormat(() => editor.toggleOrderedList()),
		},
		{
			key: 'link',
			icon: 'link',
			accessibilityLabel: '插入或编辑链接',
			dividerBefore: true,
			active: linkBarOpen || Boolean(editorState.isLinkActive),
			disabled: !editorState.isLinkActive && !editorState.canSetLink,
			onPress: handleOpenLinkBar,
		},
	];

	return (
		<View style={[styles.root, { paddingTop: insets.top }]}>
			<View style={styles.topBar}>
				<View style={styles.topBarSide}>
					<DemoBackButton />
				</View>

				<View style={styles.tabTrack}>
					{(
						[
							{ key: 'edit', label: '编辑' },
							{ key: 'preview', label: '预览' },
							{ key: 'html', label: 'HTML' },
						] as const
					).map(item => {
						const active = tab === item.key;
						return (
							<Pressable
								key={item.key}
								accessibilityRole="button"
								accessibilityLabel={item.label}
								accessibilityState={{ selected: active }}
								onPress={() => switchTab(item.key)}
								style={[styles.tabItem, active && styles.tabItemActive]}
							>
								<Text style={[styles.tabText, active && styles.tabTextActive]}>
									{item.label}
								</Text>
							</Pressable>
						);
					})}
				</View>

				<View style={[styles.topBarSide, styles.topBarRight]}>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="重置示例文档"
						onPress={handleReset}
						hitSlop={8}
						style={({ pressed }) => [styles.iconAction, pressed && styles.pressedSoft]}
					>
						<EditorIcon name="reset" size={17} color={demoTheme.colors.muted} />
					</Pressable>
				</View>
			</View>

			<RekeyboardInsetsView
				style={styles.workspace}
				onLayout={handleWorkspaceLayout}
				onPositionChanged={onPositionChanged}
				onStatusChanged={onStatusChanged}
			>
				{/* 必须位于 RekeyboardInsetsView 内部，Android KeyboardInsetsCallback 才能识别焦点并驱动 120fps 过渡 */}
				{Platform.OS === 'android' ? (
					<TextInput
						ref={imeBridgeInputRef}
						accessible={false}
						importantForAccessibility="no-hide-descendants"
						caretHidden
						style={styles.hiddenImeBridge}
					/>
				) : null}
				{/* 外壳按 120fps 随键盘/抽屉同步裁切，内部 TenTap 画布仅在落定或展开前更新高度 */}
				<Reanimated.View
					style={[
						styles.editorHost,
						tab !== 'edit' && styles.hiddenHost,
						cardAnimatedStyle,
					]}
				>
					<View
						style={
							settledCardHeight !== undefined
								? [styles.editorContentFixed, { height: settledCardHeight }]
								: styles.editorContentFlex
						}
					>
						<Pressable
							onPress={() => {
								if (drawerOpen) {
									triggerTick();
									restoreWebIme();
									closeDrawer();
								}
							}}
							style={styles.metaBar}
						>
							<View style={styles.metaLeft}>
								<DemoPill
									label={activeBlockLabel}
									color={
										focusedField === 'title'
											? demoTheme.colors.blue
											: demoTheme.colors.text
									}
								/>
								<DemoPill
									label={keyboardBadge}
									color={
										drawerOpen
											? demoTheme.colors.violet
											: keyboardOpen
											? demoTheme.colors.blue
											: demoTheme.colors.muted
									}
								/>
								<DemoPill label="TenTap" color={demoTheme.colors.green} />
							</View>
							<Text style={styles.wordCount}>{charCount} 字</Text>
						</Pressable>

						<TextInput
							ref={titleInputRef}
							style={styles.titleInput}
							value={title}
							onChangeText={setTitle}
							placeholder="输入文档标题..."
							placeholderTextColor={demoTheme.colors.subtle}
							returnKeyType="next"
							submitBehavior="submit"
							onFocus={() => {
								setFocusedField('title');
								setLinkBarOpen(false);
								if (drawerOpen) {
									restoreWebIme();
									notifyFocusTransferToKeyboard();
								}
							}}
							onBlur={() => {
								setFocusedField(prev => (prev === 'title' ? 'none' : prev));
							}}
							onSubmitEditing={focusWebEditor}
						/>

						<View style={styles.titleDivider} />

						<View
							style={styles.webViewContainer}
							onTouchStart={handleWebTouchStart}
							onTouchMove={handleWebTouchMove}
							onTouchEnd={handleWebTouchEnd}
						>
							<RichText
								editor={editor}
								style={styles.webView}
								containerStyle={styles.webViewContainer}
								keyboardDisplayRequiresUserAction={suppressWebKeyboard}
								automaticallyAdjustContentInsets={false}
								contentInsetAdjustmentBehavior="never"
								showsVerticalScrollIndicator={false}
								bounces={false}
							/>
						</View>
					</View>
				</Reanimated.View>

				{/* H5 只读预览 */}
				{tab === 'preview' ? (
					<ScrollView
						style={styles.previewScroll}
						contentContainerStyle={[
							styles.previewContent,
							{ paddingBottom: Math.max(insets.bottom, 16) + 24 },
						]}
						showsVerticalScrollIndicator={false}
					>
						{previewNotice ? (
							<View style={styles.noticeBanner}>
								<Text style={styles.noticeText} numberOfLines={2}>
									{previewNotice}
								</Text>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="关闭提示"
									onPress={() => setPreviewNotice(null)}
									hitSlop={8}
								>
									<Text style={styles.noticeClose}>关闭</Text>
								</Pressable>
							</View>
						) : null}

						<View style={styles.previewCard}>
							<View style={styles.previewBadgeRow}>
								<DemoPill label="TenTap HTML 预览" color={demoTheme.colors.green} />
								<Text style={styles.wordCount}>可点按链接</Text>
							</View>
							<Text style={styles.previewTitle}>{title || '无标题文档'}</Text>
							<View style={styles.titleDivider} />
							<WebView
								style={[styles.previewWebView, { height: previewHeight }]}
								originWhitelist={['*']}
								source={previewSource}
								javaScriptEnabled
								scrollEnabled={false}
								automaticallyAdjustContentInsets={false}
								contentInsetAdjustmentBehavior="never"
								onMessage={handlePreviewMessage}
							/>
						</View>
					</ScrollView>
				) : null}

				{/* HTML 源码检查器 */}
				{tab === 'html' ? (
					<ScrollView
						style={styles.previewScroll}
						contentContainerStyle={[
							styles.previewContent,
							{ paddingBottom: Math.max(insets.bottom, 16) + 24 },
						]}
						showsVerticalScrollIndicator={false}
					>
						<View style={styles.codeCard}>
							<View style={styles.codeHeader}>
								<View style={styles.codeDots}>
									<View style={[styles.codeDot, styles.codeDotRed]} />
									<View style={[styles.codeDot, styles.codeDotAmber]} />
									<View style={[styles.codeDot, styles.codeDotGreen]} />
								</View>
								<Text style={styles.codeMeta}>{snapshotHtml.length} chars · HTML</Text>
							</View>
							<Text selectable style={styles.codeText}>
								{formatHtmlForPreview(snapshotHtml)}
							</Text>
						</View>
					</ScrollView>
				) : null}

				{/* 跟随键盘与样式抽屉 120fps 联动的底部停靠栏 */}
				{tab === 'edit' ? (
					<Reanimated.View style={[styles.dockWrapper, dockAnimatedStyle]}>
						{linkBarOpen ? (
							<Reanimated.View
								entering={FadeInDown.duration(150)}
								exiting={FadeOutDown.duration(110)}
								style={styles.linkBar}
							>
								<TextInput
									ref={linkInputRef}
									style={styles.linkField}
									value={linkUrl}
									onChangeText={setLinkUrl}
									placeholder="https://example.com"
									placeholderTextColor={demoTheme.colors.subtle}
									autoCapitalize="none"
									autoCorrect={false}
									keyboardType="url"
									returnKeyType="done"
									onSubmitEditing={handleApplyLink}
								/>
								<View style={styles.linkActions}>
									{editorState.isLinkActive ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel="移除链接"
											onPress={handleRemoveLink}
											style={({ pressed }) => [
												styles.linkSecondaryBtn,
												pressed && styles.pressedSoft,
											]}
										>
											<Text style={styles.linkSecondaryText}>移除</Text>
										</Pressable>
									) : null}
									<Pressable
										accessibilityRole="button"
										accessibilityLabel="取消编辑链接"
										onPress={handleCancelLink}
										style={({ pressed }) => [
											styles.linkSecondaryBtn,
											pressed && styles.pressedSoft,
										]}
									>
										<Text style={styles.linkSecondaryText}>取消</Text>
									</Pressable>
									<Pressable
										accessibilityRole="button"
										accessibilityLabel="应用链接"
										onPress={handleApplyLink}
										style={({ pressed }) => [
											styles.linkPrimaryBtn,
											pressed && styles.pressedSoft,
										]}
									>
										<Text style={styles.linkPrimaryText}>应用链接</Text>
									</Pressable>
								</View>
							</Reanimated.View>
						) : null}

						<EditorToolbarBar
							buttons={toolbarButtons}
							drawerOpen={drawerOpen}
							keyboardOpen={keyboardOpen}
							isTitleFocused={focusedField === 'title'}
							onToggleDrawer={handleToggleDrawer}
							onFocusBody={focusWebEditor}
							onDismiss={handleDismiss}
						/>
					</Reanimated.View>
				) : null}
			</RekeyboardInsetsView>

			{tab === 'edit' ? (
				<View style={[styles.bottomSafeFill, { height: insets.bottom }]} />
			) : null}

			<Reanimated.View
				style={[styles.drawerOverlay, drawerAnimatedStyle]}
				pointerEvents={drawerOpen && tab === 'edit' ? 'auto' : 'none'}
			>
				<View onLayout={onDrawerLayout}>
					<FormatDrawer
						bottomInset={insets.bottom}
						panelHeight={drawerPanelHeight}
						stylesState={drawerStylesState}
						onToggleH1={() => runFormat(() => editor.toggleHeading(1))}
						onToggleH2={() => runFormat(() => editor.toggleHeading(2))}
						onToggleH3={() => runFormat(() => editor.toggleHeading(3))}
						onToggleQuote={() => runFormat(() => editor.toggleBlockquote())}
						onToggleCheckbox={() => runFormat(() => editor.toggleTaskList())}
						onToggleUnorderedList={() => runFormat(() => editor.toggleBulletList())}
						onToggleOrderedList={() => runFormat(() => editor.toggleOrderedList())}
						onSetForegroundColor={color =>
							runFormat(() => (color ? editor.setColor(color) : editor.unsetColor()))
						}
						onSetBackgroundColor={color =>
							runFormat(() =>
								color ? editor.setHighlight(color) : editor.unsetHighlight(),
							)
						}
					/>
				</View>
			</Reanimated.View>
		</View>
	);
}

export default withNavigationItem({})(WebViewEditorScreen);

const cardShadow = Platform.select({
	ios: {
		shadowColor: '#18181B',
		shadowOpacity: 0.045,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 3 },
	},
	android: {
		elevation: 1,
	},
	default: {},
});

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	hiddenImeBridge: {
		position: 'absolute',
		width: 1,
		height: 1,
		opacity: 0,
		left: 0,
		top: 0,
	},
	topBar: {
		height: 52,
		paddingHorizontal: 14,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: demoTheme.colors.background,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	topBarSide: {
		width: 72,
		flexDirection: 'row',
		alignItems: 'center',
	},
	topBarRight: {
		justifyContent: 'flex-end',
	},
	tabTrack: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderRadius: 11,
		padding: 3,
		gap: 2,
	},
	tabItem: {
		minWidth: 54,
		height: 30,
		paddingHorizontal: 10,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tabItemActive: {
		backgroundColor: demoTheme.colors.surface,
		...Platform.select({
			ios: {
				shadowColor: '#18181B',
				shadowOpacity: 0.07,
				shadowRadius: 4,
				shadowOffset: { width: 0, height: 1 },
			},
			android: { elevation: 1 },
		}),
	},
	tabText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	tabTextActive: {
		color: demoTheme.colors.text,
	},
	iconAction: {
		width: 34,
		height: 34,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	workspace: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	editorHost: {
		position: 'absolute',
		top: CARD_TOP_MARGIN,
		left: 14,
		right: 14,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		overflow: 'hidden',
		...cardShadow,
	},
	editorContentFlex: {
		flex: 1,
	},
	editorContentFixed: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
	},
	hiddenHost: {
		display: 'none',
	},
	metaBar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingTop: 13,
		paddingBottom: 6,
	},
	metaLeft: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	wordCount: {
		fontSize: 12,
		fontWeight: '500',
		color: demoTheme.colors.subtle,
		fontVariant: ['tabular-nums'],
	},
	titleInput: {
		paddingHorizontal: 16,
		paddingTop: 4,
		paddingBottom: 10,
		fontSize: 20,
		lineHeight: 26,
		fontWeight: '700',
		letterSpacing: -0.35,
		color: demoTheme.colors.text,
	},
	titleDivider: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: demoTheme.colors.lineSoft,
		marginHorizontal: 16,
	},
	webViewContainer: {
		flex: 1,
		backgroundColor: 'transparent',
	},
	webView: {
		flex: 1,
		backgroundColor: 'transparent',
	},
	previewWebView: {
		width: '100%',
		backgroundColor: 'transparent',
	},
	dockWrapper: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
	},
	linkBar: {
		marginHorizontal: 12,
		marginBottom: 8,
		padding: 10,
		borderRadius: 14,
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 8,
		...cardShadow,
	},
	linkField: {
		height: 36,
		paddingHorizontal: 10,
		paddingVertical: 0,
		borderRadius: 9,
		backgroundColor: demoTheme.colors.background,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		fontSize: 13,
		color: demoTheme.colors.text,
	},
	linkActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 8,
	},
	linkSecondaryBtn: {
		height: 30,
		paddingHorizontal: 12,
		borderRadius: 8,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	linkSecondaryText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.textSecondary,
	},
	linkPrimaryBtn: {
		height: 30,
		paddingHorizontal: 14,
		borderRadius: 8,
		backgroundColor: demoTheme.colors.text,
		alignItems: 'center',
		justifyContent: 'center',
	},
	linkPrimaryText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: '#FFFFFF',
	},
	bottomSafeFill: {
		backgroundColor: demoTheme.colors.surface,
	},
	drawerOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: -100,
		paddingBottom: 100,
		backgroundColor: '#F9F8F6',
	},
	previewScroll: {
		flex: 1,
	},
	previewContent: {
		paddingHorizontal: 14,
		paddingTop: 12,
		gap: 10,
	},
	noticeBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 12,
		backgroundColor: '#18181B',
	},
	noticeText: {
		flex: 1,
		fontSize: 13,
		color: '#FFFFFF',
	},
	noticeClose: {
		fontSize: 12.5,
		fontWeight: '600',
		color: '#93C5FD',
	},
	previewCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		paddingVertical: 14,
		overflow: 'hidden',
		...cardShadow,
	},
	previewBadgeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		marginBottom: 8,
	},
	previewTitle: {
		paddingHorizontal: 16,
		paddingBottom: 12,
		fontSize: 21,
		lineHeight: 28,
		fontWeight: '700',
		letterSpacing: -0.35,
		color: demoTheme.colors.text,
	},
	codeCard: {
		backgroundColor: '#18181B',
		borderRadius: 16,
		overflow: 'hidden',
	},
	codeHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 11,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: 'rgba(255, 255, 255, 0.1)',
	},
	codeDots: {
		flexDirection: 'row',
		gap: 6,
	},
	codeDot: {
		width: 8,
		height: 8,
		borderRadius: 4,
	},
	codeDotRed: {
		backgroundColor: '#EF4444',
	},
	codeDotAmber: {
		backgroundColor: '#F59E0B',
	},
	codeDotGreen: {
		backgroundColor: '#22C55E',
	},
	codeMeta: {
		fontSize: 11.5,
		fontWeight: '600',
		color: '#A1A1AA',
		fontVariant: ['tabular-nums'],
	},
	codeText: {
		padding: 16,
		fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
		fontSize: 12.5,
		lineHeight: 20,
		color: '#E4E4E7',
	},
	pressedSoft: {
		opacity: 0.65,
	},
});
