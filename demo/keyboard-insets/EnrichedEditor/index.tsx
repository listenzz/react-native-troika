import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	Alert,
	BackHandler,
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
import {
	EnrichedText,
	EnrichedTextInput,
	type ContextMenuItem,
	type EnrichedTextInputInstance,
	type OnChangeMentionEvent,
	type OnChangeSelectionEvent,
	type OnChangeStateEvent,
	type OnLinkDetected,
} from 'react-native-enriched-html';

import { DemoBackButton, DemoPill, demoTheme } from '../../components/DemoKit';
import { RekeyboardInsetsView } from '../KeyboardChatReanimated/RekeyboardInsetsView';
import { EditorIcon } from './EditorIcons';
import {
	EDITOR_TOOLBAR_HEIGHT,
	EditorToolbarBar,
	type ToolbarButtonItem,
} from './EditorToolbarBar';
import { FormatDrawer } from './FormatDrawer';
import {
	EDITOR_HTML_STYLE,
	EDITOR_TEXT_SHORTCUTS,
	formatHtmlForPreview,
	INITIAL_DOCUMENT_HTML,
	INITIAL_DOCUMENT_TITLE,
	MENTION_TOPICS,
	MENTION_USERS,
	PREVIEW_HTML_STYLE,
	type MentionItem,
} from './editorConfig';
import { useEditorKeyboard } from './useEditorKeyboard';

type EditorTab = 'edit' | 'preview' | 'html';
type FocusedField = 'none' | 'title' | 'body';

const CARD_TOP_MARGIN = 12;
const CARD_BOTTOM_GAP = 12;

function triggerTick() {
	HapticFeedback.trigger(Platform.OS === 'ios' ? 'selection' : 'clockTick');
}

function getActiveBlockLabel(state: OnChangeStateEvent | null): string {
	if (!state) return '正文';
	if (state.h1.isActive) return 'H1 标题';
	if (state.h2.isActive) return 'H2 标题';
	if (state.h3.isActive) return 'H3 小节';
	if (state.codeBlock.isActive) return '代码块';
	if (state.blockQuote.isActive) return '引用';
	if (state.checkboxList.isActive) return '清单';
	if (state.unorderedList.isActive) return '无序列表';
	if (state.orderedList.isActive) return '有序列表';
	return '正文';
}

function EnrichedEditorScreen() {
	const insets = useSafeAreaInsets();
	const editorRef = useRef<EnrichedTextInputInstance>(null);
	const titleInputRef = useRef<ComponentRef<typeof TextInput>>(null);
	const linkTextInputRef = useRef<ComponentRef<typeof TextInput>>(null);
	const linkUrlInputRef = useRef<ComponentRef<typeof TextInput>>(null);

	const [tab, setTab] = useState<EditorTab>('edit');
	const [focusedField, setFocusedField] = useState<FocusedField>('none');
	const [title, setTitle] = useState(INITIAL_DOCUMENT_TITLE);
	const [plainText, setPlainText] = useState('');
	const [snapshotHtml, setSnapshotHtml] = useState(INITIAL_DOCUMENT_HTML);
	const [stylesState, setStylesState] = useState<OnChangeStateEvent | null>(null);
	const [detectedLink, setDetectedLink] = useState<OnLinkDetected | null>(null);
	const [mentionState, setMentionState] = useState<{
		indicator: string;
		query: string;
	} | null>(null);
	const [linkBarOpen, setLinkBarOpen] = useState(false);
	const [linkText, setLinkText] = useState('');
	const [linkUrl, setLinkUrl] = useState('https://');
	const [previewNotice, setPreviewNotice] = useState<string | null>(null);
	const [workspaceHeight, setWorkspaceHeight] = useState(0);

	const selectionRef = useRef<OnChangeSelectionEvent>({ start: 0, end: 0, text: '' });
	const drawerSelectionRef = useRef<{ start: number; end: number } | null>(null);
	const linkSelectionRef = useRef<{ start: number; end: number; text: string }>({
		start: 0,
		end: 0,
		text: '',
	});
	const drawerOpenRef = useRef(false);

	const extraFloatingHeight = linkBarOpen ? 98 : mentionState ? 54 : 0;
	const cardBaseBottom = EDITOR_TOOLBAR_HEIGHT + CARD_BOTTOM_GAP + extraFloatingHeight;

	const dismissEditorKeyboard = useCallback(() => {
		titleInputRef.current?.blur();
		editorRef.current?.blur();
	}, []);

	const focusEditor = useCallback(() => {
		editorRef.current?.focus();
	}, []);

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
		onDismissKeyboard: dismissEditorKeyboard,
		onFocusEditor: focusEditor,
	});

	const handleWorkspaceLayout = useCallback((event: LayoutChangeEvent) => {
		const nextHeight = event.nativeEvent.layout.height;
		if (nextHeight > 0) {
			setWorkspaceHeight(prev => (Math.abs(prev - nextHeight) > 0.5 ? nextHeight : prev));
		}
	}, []);

	drawerOpenRef.current = drawerOpen;

	useEffect(() => {
		if (!drawerOpen) {
			drawerSelectionRef.current = null;
		}
	}, [drawerOpen]);

	useEffect(() => {
		if (!linkBarOpen) return;
		const timer = setTimeout(() => {
			if (linkText.trim().length > 0) {
				linkUrlInputRef.current?.focus();
			} else {
				linkTextInputRef.current?.focus();
			}
		}, 40);
		return () => clearTimeout(timer);
	}, [linkBarOpen, linkText]);

	useEffect(() => {
		if (Platform.OS !== 'android' || tab !== 'edit') {
			return;
		}
		if (!linkBarOpen && !mentionState && !drawerOpen) {
			return;
		}
		const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
			if (linkBarOpen) {
				setLinkBarOpen(false);
				editorRef.current?.focus();
				return true;
			}
			if (mentionState) {
				setMentionState(null);
				return true;
			}
			if (drawerOpen) {
				closeDrawer();
				return true;
			}
			return false;
		});
		return () => subscription.remove();
	}, [closeDrawer, drawerOpen, linkBarOpen, mentionState, tab]);

	const charCount = useMemo(() => {
		const trimmed = plainText.replace(/\s+/g, '');
		if (trimmed.length > 0) return trimmed.length;
		return snapshotHtml.replace(/<[^>]+>/g, '').replace(/\s+/g, '').length;
	}, [plainText, snapshotHtml]);

	const activeBlockLabel = useMemo(
		() => (focusedField === 'title' ? '标题' : getActiveBlockLabel(stylesState)),
		[focusedField, stylesState],
	);

	const mentionCandidates = useMemo<MentionItem[]>(() => {
		if (!mentionState) return [];
		const pool = mentionState.indicator === '#' ? MENTION_TOPICS : MENTION_USERS;
		const q = mentionState.query.trim().toLowerCase();
		if (!q) return pool;
		return pool.filter(
			item =>
				item.name.toLowerCase().includes(q) || item.detail.toLowerCase().includes(q),
		);
	}, [mentionState]);

	const switchTab = useCallback(
		async (nextTab: EditorTab) => {
			if (nextTab === tab) return;
			triggerTick();
			setPreviewNotice(null);
			if (nextTab !== 'edit') {
				setLinkBarOpen(false);
				setMentionState(null);
				setFocusedField('none');
				drawerSelectionRef.current = null;
				dismissAll();
				try {
					const html = await editorRef.current?.getHTML();
					if (html) {
						setSnapshotHtml(html);
					}
				} catch {
					// Keep previous snapshot if native read is interrupted
				}
			}
			setTab(nextTab);
		},
		[dismissAll, tab],
	);

	const performReset = useCallback(() => {
		triggerTick();
		setTitle(INITIAL_DOCUMENT_TITLE);
		setSnapshotHtml(INITIAL_DOCUMENT_HTML);
		setPlainText('');
		setMentionState(null);
		setLinkBarOpen(false);
		setPreviewNotice(null);
		drawerSelectionRef.current = null;
		editorRef.current?.setValue(INITIAL_DOCUMENT_HTML);
	}, []);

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
			drawerSelectionRef.current = null;
			switchDrawerToKeyboard();
		} else {
			const currentSelection = selectionRef.current;
			drawerSelectionRef.current =
				currentSelection.start !== currentSelection.end
					? { start: currentSelection.start, end: currentSelection.end }
					: null;
			drawerOpenRef.current = true;
			openDrawer();
		}
	}, [drawerOpen, openDrawer, switchDrawerToKeyboard]);

	const handleSelectMention = useCallback(
		(item: MentionItem) => {
			if (!mentionState) return;
			triggerTick();
			editorRef.current?.setMention(mentionState.indicator, item.name, {
				id: item.id,
				role: item.detail,
			});
			setMentionState(null);
		},
		[mentionState],
	);

	const handleOpenLinkBar = useCallback(() => {
		triggerTick();
		if (linkBarOpen) {
			setLinkBarOpen(false);
			editorRef.current?.focus();
			return;
		}
		const savedSelection =
			drawerOpenRef.current && drawerSelectionRef.current
				? {
						start: drawerSelectionRef.current.start,
						end: drawerSelectionRef.current.end,
						text: selectionRef.current.text,
				  }
				: selectionRef.current;
		linkSelectionRef.current = {
			start: savedSelection.start,
			end: savedSelection.end,
			text: savedSelection.text,
		};
		if (detectedLink) {
			setLinkText(detectedLink.text);
			setLinkUrl(detectedLink.url);
		} else {
			setLinkText(savedSelection.text || 'React Native');
			setLinkUrl('https://reactnative.dev');
		}
		if (drawerOpen) {
			// Keep drawer height bridged while link input raises the keyboard seamlessly.
			notifyFocusTransferToKeyboard();
		}
		setLinkBarOpen(true);
	}, [detectedLink, drawerOpen, linkBarOpen, notifyFocusTransferToKeyboard]);

	const handleApplyLink = useCallback(() => {
		const normalizedUrl = linkUrl.trim();
		const displayText = linkText.trim() || normalizedUrl;
		if (!normalizedUrl) return;
		triggerTick();
		const target = detectedLink ?? linkSelectionRef.current;
		editorRef.current?.setLink(target.start, target.end, displayText, normalizedUrl);
		setLinkBarOpen(false);
		editorRef.current?.focus();
	}, [detectedLink, linkText, linkUrl]);

	const handleRemoveLink = useCallback(() => {
		if (!detectedLink) return;
		triggerTick();
		editorRef.current?.removeLink(detectedLink.start, detectedLink.end);
		setDetectedLink(null);
		setLinkBarOpen(false);
		editorRef.current?.focus();
	}, [detectedLink]);

	const handleCancelLink = useCallback(() => {
		triggerTick();
		setLinkBarOpen(false);
		editorRef.current?.focus();
	}, []);

	const handleDismiss = useCallback(() => {
		triggerTick();
		setLinkBarOpen(false);
		setMentionState(null);
		dismissAll();
	}, [dismissAll]);

	const contextMenuItems = useMemo<ContextMenuItem[]>(
		() => [
			{
				text: '荧光标黄',
				onPress: () => {
					editorRef.current?.setStyle({ backgroundColor: '#FEF08A' });
				},
			},
		],
		[],
	);

	const runFormat = useCallback((action: () => void) => {
		triggerTick();
		const savedSelection = drawerOpenRef.current ? drawerSelectionRef.current : null;
		if (savedSelection && savedSelection.start !== savedSelection.end) {
			editorRef.current?.setSelection(savedSelection.start, savedSelection.end);
		}
		action();
	}, []);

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

	const keyboardBadge = drawerOpen
		? '样式抽屉'
		: keyboardOpen
		? `键盘 ${liveKeyboardHeight}pt`
		: '收起态';

	const toolbarButtons: ToolbarButtonItem[] = [
		{
			key: 'bold',
			icon: 'bold',
			accessibilityLabel: '加粗',
			active: Boolean(stylesState?.bold.isActive),
			disabled: Boolean(stylesState?.bold.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleBold()),
		},
		{
			key: 'italic',
			icon: 'italic',
			accessibilityLabel: '斜体',
			active: Boolean(stylesState?.italic.isActive),
			disabled: Boolean(stylesState?.italic.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleItalic()),
		},
		{
			key: 'underline',
			icon: 'underline',
			accessibilityLabel: '下划线',
			active: Boolean(stylesState?.underline.isActive),
			disabled: Boolean(stylesState?.underline.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleUnderline()),
		},
		{
			key: 'strike',
			icon: 'strike',
			accessibilityLabel: '删除线',
			active: Boolean(stylesState?.strikeThrough.isActive),
			disabled: Boolean(stylesState?.strikeThrough.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleStrikeThrough()),
		},
		{
			key: 'code',
			icon: 'code',
			accessibilityLabel: '行内代码',
			active: Boolean(stylesState?.inlineCode.isActive),
			disabled: Boolean(stylesState?.inlineCode.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleInlineCode()),
		},
		{
			key: 'h1',
			text: 'H1',
			accessibilityLabel: '一级标题',
			dividerBefore: true,
			active: Boolean(stylesState?.h1.isActive),
			disabled: Boolean(stylesState?.h1.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleH1()),
		},
		{
			key: 'h2',
			text: 'H2',
			accessibilityLabel: '二级标题',
			active: Boolean(stylesState?.h2.isActive),
			disabled: Boolean(stylesState?.h2.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleH2()),
		},
		{
			key: 'quote',
			icon: 'quote',
			accessibilityLabel: '引用块',
			active: Boolean(stylesState?.blockQuote.isActive),
			disabled: Boolean(stylesState?.blockQuote.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleBlockQuote()),
		},
		{
			key: 'codeblock',
			icon: 'code-block',
			accessibilityLabel: '代码块',
			active: Boolean(stylesState?.codeBlock.isActive),
			disabled: Boolean(stylesState?.codeBlock.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleCodeBlock()),
		},
		{
			key: 'checkbox',
			icon: 'checkbox',
			accessibilityLabel: '任务清单',
			dividerBefore: true,
			active: Boolean(stylesState?.checkboxList.isActive),
			disabled: Boolean(stylesState?.checkboxList.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleCheckboxList(false)),
		},
		{
			key: 'ul',
			icon: 'ul',
			accessibilityLabel: '无序列表',
			active: Boolean(stylesState?.unorderedList.isActive),
			disabled: Boolean(stylesState?.unorderedList.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleUnorderedList()),
		},
		{
			key: 'ol',
			icon: 'ol',
			accessibilityLabel: '有序列表',
			active: Boolean(stylesState?.orderedList.isActive),
			disabled: Boolean(stylesState?.orderedList.isBlocking),
			onPress: () => runFormat(() => editorRef.current?.toggleOrderedList()),
		},
		{
			key: 'at',
			icon: 'at',
			accessibilityLabel: '提及成员',
			dividerBefore: true,
			active: mentionState?.indicator === '@',
			onPress: () => runFormat(() => editorRef.current?.startMention('@')),
		},
		{
			key: 'hash',
			icon: 'hash',
			accessibilityLabel: '插入话题',
			active: mentionState?.indicator === '#',
			onPress: () => runFormat(() => editorRef.current?.startMention('#')),
		},
		{
			key: 'link',
			icon: 'link',
			accessibilityLabel: '插入或编辑链接',
			active: linkBarOpen || Boolean(stylesState?.link.isActive),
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
				{/* 外壳按 120fps 随键盘/抽屉同步裁切，内部画布仅在落定或展开前更新高度以避免逐帧重排 */}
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
								setMentionState(null);
								notifyFocusTransferToKeyboard();
							}}
							onBlur={() => {
								setFocusedField(prev => (prev === 'title' ? 'none' : prev));
							}}
							onSubmitEditing={focusEditor}
						/>

						<View style={styles.titleDivider} />

						<EnrichedTextInput
							ref={editorRef}
							style={styles.enrichedInput}
							defaultValue={INITIAL_DOCUMENT_HTML}
							placeholder="开始写作，输入 @ 提及或 # 插入话题..."
							placeholderTextColor={demoTheme.colors.subtle}
							cursorColor={demoTheme.colors.blue}
							selectionColor="rgba(37, 99, 235, 0.18)"
							htmlStyle={EDITOR_HTML_STYLE}
							mentionIndicators={['@', '#']}
							textShortcuts={EDITOR_TEXT_SHORTCUTS}
							contextMenuItems={contextMenuItems}
							scrollEnabled
							onFocus={() => {
								setFocusedField('body');
								drawerSelectionRef.current = null;
								setLinkBarOpen(false);
								notifyFocusTransferToKeyboard();
							}}
							onBlur={() => {
								setFocusedField(prev => (prev === 'body' ? 'none' : prev));
								// Android EditText collapses ranged selection on clearFocus(); restore it for palette styling.
								const savedSelection = drawerOpenRef.current
									? drawerSelectionRef.current
									: null;
								if (savedSelection && savedSelection.start !== savedSelection.end) {
									editorRef.current?.setSelection(
										savedSelection.start,
										savedSelection.end,
									);
								}
							}}
							onChangeText={e => setPlainText(e.nativeEvent.value)}
							onChangeState={e => setStylesState(e.nativeEvent)}
							onChangeSelection={e => {
								selectionRef.current = e.nativeEvent;
							}}
							onLinkDetected={link => setDetectedLink(link)}
							onStartMention={indicator => setMentionState({ indicator, query: '' })}
							onChangeMention={(e: OnChangeMentionEvent) =>
								setMentionState({ indicator: e.indicator, query: e.text })
							}
							onEndMention={() => setMentionState(null)}
						/>
					</View>
				</Reanimated.View>

				{/* 原生 EnrichedText 1:1 渲染预览 */}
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
								<DemoPill label="EnrichedText 原生渲染" color={demoTheme.colors.green} />
								<Text style={styles.wordCount}>可点按链接与提及</Text>
							</View>
							<Text style={styles.previewTitle}>{title || '无标题文档'}</Text>
							<View style={styles.titleDivider} />
							<EnrichedText
								style={styles.previewBody}
								htmlStyle={PREVIEW_HTML_STYLE}
								selectable
								onLinkPress={e => setPreviewNotice(`点击链接：${e.url}`)}
								onMentionPress={e =>
									setPreviewNotice(
										`点击 ${e.indicator}${e.text}${
											e.attributes?.role ? ` · ${e.attributes.role}` : ''
										}`,
									)
								}
							>
								{snapshotHtml}
							</EnrichedText>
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
						{/* 提及候选项浮条 */}
						{mentionState && !linkBarOpen ? (
							<Reanimated.View
								entering={FadeInDown.duration(150)}
								exiting={FadeOutDown.duration(110)}
								style={styles.floatingStrip}
							>
								<ScrollView
									horizontal
									keyboardShouldPersistTaps="always"
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.mentionScroll}
								>
									{mentionCandidates.length > 0 ? (
										mentionCandidates.map(item => (
											<Pressable
												key={item.id}
												accessibilityRole="button"
												accessibilityLabel={`选择 ${mentionState.indicator}${item.name}`}
												onPress={() => handleSelectMention(item)}
												style={({ pressed }) => [
													styles.mentionChip,
													pressed && styles.pressedSoft,
												]}
											>
												<View
													style={[
														styles.mentionDot,
														{ backgroundColor: item.accent },
													]}
												/>
												<Text style={styles.mentionName}>
													{mentionState.indicator}
													{item.name}
												</Text>
												<Text style={styles.mentionDetail}>{item.detail}</Text>
											</Pressable>
										))
									) : (
										<Text style={styles.mentionEmpty}>无匹配候选项</Text>
									)}
								</ScrollView>
							</Reanimated.View>
						) : null}

						{/* 轻量链接编辑条 */}
						{linkBarOpen ? (
							<Reanimated.View
								entering={FadeInDown.duration(150)}
								exiting={FadeOutDown.duration(110)}
								style={styles.linkBar}
							>
								<View style={styles.linkInputs}>
									<TextInput
										ref={linkTextInputRef}
										style={styles.linkField}
										value={linkText}
										onChangeText={setLinkText}
										placeholder="显示文本"
										placeholderTextColor={demoTheme.colors.subtle}
										returnKeyType="next"
										submitBehavior="submit"
										onSubmitEditing={() => linkUrlInputRef.current?.focus()}
									/>
									<TextInput
										ref={linkUrlInputRef}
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
								</View>
								<View style={styles.linkActions}>
									{detectedLink ? (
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
							onFocusBody={focusEditor}
							onDismiss={handleDismiss}
						/>
					</Reanimated.View>
				) : null}
			</RekeyboardInsetsView>

			{tab === 'edit' ? (
				<View style={[styles.bottomSafeFill, { height: insets.bottom }]} />
			) : null}

			{/* 与系统键盘等高无缝互换的底部样式与配色抽屉 */}
			<Reanimated.View
				style={[styles.drawerOverlay, drawerAnimatedStyle]}
				pointerEvents={drawerOpen && tab === 'edit' ? 'auto' : 'none'}
			>
				<View onLayout={onDrawerLayout}>
					<FormatDrawer
						bottomInset={insets.bottom}
						panelHeight={drawerPanelHeight}
						stylesState={stylesState}
						onToggleH1={() => runFormat(() => editorRef.current?.toggleH1())}
						onToggleH2={() => runFormat(() => editorRef.current?.toggleH2())}
						onToggleH3={() => runFormat(() => editorRef.current?.toggleH3())}
						onToggleQuote={() => runFormat(() => editorRef.current?.toggleBlockQuote())}
						onToggleCodeBlock={() => runFormat(() => editorRef.current?.toggleCodeBlock())}
						onToggleCheckbox={() =>
							runFormat(() => editorRef.current?.toggleCheckboxList(false))
						}
						onToggleUnorderedList={() =>
							runFormat(() => editorRef.current?.toggleUnorderedList())
						}
						onToggleOrderedList={() =>
							runFormat(() => editorRef.current?.toggleOrderedList())
						}
						onSetAlignment={alignment =>
							runFormat(() => editorRef.current?.setTextAlignment(alignment))
						}
						onSetForegroundColor={color =>
							runFormat(() => editorRef.current?.setStyle({ foregroundColor: color }))
						}
						onSetBackgroundColor={color =>
							runFormat(() => editorRef.current?.setStyle({ backgroundColor: color }))
						}
					/>
				</View>
			</Reanimated.View>
		</View>
	);
}

export default withNavigationItem({})(EnrichedEditorScreen);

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
	enrichedInput: {
		flex: 1,
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 36,
		fontSize: 15.5,
		lineHeight: 24,
		color: demoTheme.colors.text,
		backgroundColor: 'transparent',
	},
	dockWrapper: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
	},
	floatingStrip: {
		marginHorizontal: 12,
		marginBottom: 8,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		...cardShadow,
	},
	mentionScroll: {
		paddingHorizontal: 10,
		paddingVertical: 8,
		gap: 8,
		alignItems: 'center',
	},
	mentionChip: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.background,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 6,
	},
	mentionDot: {
		width: 7,
		height: 7,
		borderRadius: 3.5,
	},
	mentionName: {
		fontSize: 13,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	mentionDetail: {
		fontSize: 11.5,
		color: demoTheme.colors.muted,
	},
	mentionEmpty: {
		fontSize: 12.5,
		color: demoTheme.colors.subtle,
		paddingHorizontal: 6,
		paddingVertical: 4,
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
	linkInputs: {
		flexDirection: 'row',
		gap: 8,
	},
	linkField: {
		flex: 1,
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
	previewBody: {
		paddingHorizontal: 16,
		paddingTop: 14,
		fontSize: 15.5,
		lineHeight: 24,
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
