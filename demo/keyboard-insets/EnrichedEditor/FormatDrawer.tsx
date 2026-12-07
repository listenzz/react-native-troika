import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { OnChangeStateEvent } from 'react-native-enriched-html';
import { demoTheme } from '../../components/demoTheme';
import { EditorIcon, type EditorIconName } from './EditorIcons';
import { HIGHLIGHT_COLORS, INK_COLORS } from './editorConfig';

interface FormatDrawerProps {
	bottomInset: number;
	panelHeight: number;
	stylesState: OnChangeStateEvent | null;
	onToggleH1: () => void;
	onToggleH2: () => void;
	onToggleH3: () => void;
	onToggleQuote: () => void;
	onToggleCodeBlock?: () => void;
	onToggleCheckbox: () => void;
	onToggleUnorderedList: () => void;
	onToggleOrderedList: () => void;
	onSetAlignment?: (alignment: 'left' | 'center' | 'right') => void;
	onSetForegroundColor: (color: string | null) => void;
	onSetBackgroundColor: (color: string | null) => void;
}

function normalizeColor(value?: string | null): string {
	return (value ?? '').trim().toLowerCase();
}

export function FormatDrawer({
	bottomInset,
	panelHeight,
	stylesState,
	onToggleH1,
	onToggleH2,
	onToggleH3,
	onToggleQuote,
	onToggleCodeBlock,
	onToggleCheckbox,
	onToggleUnorderedList,
	onToggleOrderedList,
	onSetAlignment,
	onSetForegroundColor,
	onSetBackgroundColor,
}: FormatDrawerProps) {
	const activeFg = normalizeColor(stylesState?.customStyle?.foregroundColor);
	const activeBg = normalizeColor(stylesState?.customStyle?.backgroundColor);
	const rawAlign = stylesState?.alignment;
	const activeAlign = rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';

	const blockItems: Array<{
		key: string;
		label: string;
		accessibilityLabel: string;
		active: boolean;
		onPress: () => void;
	}> = [
		{
			key: 'h1',
			label: 'H1',
			accessibilityLabel: '一级标题',
			active: Boolean(stylesState?.h1.isActive),
			onPress: onToggleH1,
		},
		{
			key: 'h2',
			label: 'H2',
			accessibilityLabel: '二级标题',
			active: Boolean(stylesState?.h2.isActive),
			onPress: onToggleH2,
		},
		{
			key: 'h3',
			label: 'H3',
			accessibilityLabel: '三级标题',
			active: Boolean(stylesState?.h3.isActive),
			onPress: onToggleH3,
		},
		{
			key: 'quote',
			label: '引用',
			accessibilityLabel: '引用块',
			active: Boolean(stylesState?.blockQuote.isActive),
			onPress: onToggleQuote,
		},
		...(onToggleCodeBlock
			? [
					{
						key: 'code',
						label: '代码块',
						accessibilityLabel: '代码块',
						active: Boolean(stylesState?.codeBlock.isActive),
						onPress: onToggleCodeBlock,
					},
			  ]
			: []),
	];

	const listItems: Array<{
		key: string;
		icon: EditorIconName;
		label: string;
		accessibilityLabel: string;
		active: boolean;
		onPress: () => void;
	}> = [
		{
			key: 'checkbox',
			icon: 'checkbox',
			label: '清单',
			accessibilityLabel: '任务清单',
			active: Boolean(stylesState?.checkboxList.isActive),
			onPress: onToggleCheckbox,
		},
		{
			key: 'ul',
			icon: 'ul',
			label: '无序',
			accessibilityLabel: '无序列表',
			active: Boolean(stylesState?.unorderedList.isActive),
			onPress: onToggleUnorderedList,
		},
		{
			key: 'ol',
			icon: 'ol',
			label: '有序',
			accessibilityLabel: '有序列表',
			active: Boolean(stylesState?.orderedList.isActive),
			onPress: onToggleOrderedList,
		},
	];

	const alignItems: Array<{
		key: 'left' | 'center' | 'right';
		icon: EditorIconName;
		accessibilityLabel: string;
	}> = [
		{ key: 'left', icon: 'align-left', accessibilityLabel: '左对齐' },
		{ key: 'center', icon: 'align-center', accessibilityLabel: '居中对齐' },
		{ key: 'right', icon: 'align-right', accessibilityLabel: '右对齐' },
	];

	return (
		<View style={[styles.container, { height: panelHeight }]}>
			<ScrollView
				bounces={false}
				keyboardShouldPersistTaps="always"
				showsVerticalScrollIndicator={false}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: Math.max(bottomInset, 12) },
				]}
			>
				<View style={styles.section}>
					<Text style={styles.sectionLabel}>段落结构</Text>
					<View style={styles.blockRow}>
						{blockItems.map(item => (
							<Pressable
								key={item.key}
								accessibilityRole="button"
								accessibilityLabel={item.accessibilityLabel}
								accessibilityState={{ selected: item.active }}
								onPress={item.onPress}
								style={({ pressed }) => [
									styles.blockPill,
									item.active && styles.blockPillActive,
									pressed && styles.pressed,
								]}
							>
								<Text
									style={[styles.blockPillText, item.active && styles.blockPillTextActive]}
								>
									{item.label}
								</Text>
							</Pressable>
						))}
					</View>
				</View>

				<View style={styles.splitRow}>
					<View style={styles.splitGroup}>
						<Text style={styles.sectionLabel}>列表</Text>
						<View style={styles.segmented}>
							{listItems.map(item => (
								<Pressable
									key={item.key}
									accessibilityRole="button"
									accessibilityLabel={item.accessibilityLabel}
									accessibilityState={{ selected: item.active }}
									onPress={item.onPress}
									style={({ pressed }) => [
										styles.segmentBtn,
										item.active && styles.segmentBtnActive,
										pressed && styles.pressed,
									]}
								>
									<EditorIcon
										name={item.icon}
										size={15}
										color={item.active ? '#FFFFFF' : demoTheme.colors.text}
									/>
									<Text
										style={[
											styles.segmentText,
											item.active && styles.segmentTextActive,
										]}
									>
										{item.label}
									</Text>
								</Pressable>
							))}
						</View>
					</View>

					{onSetAlignment ? (
						<View style={styles.alignGroup}>
							<Text style={styles.sectionLabel}>对齐</Text>
							<View style={styles.segmented}>
								{alignItems.map(item => {
									const active = activeAlign === item.key;
									return (
										<Pressable
											key={item.key}
											accessibilityRole="button"
											accessibilityLabel={item.accessibilityLabel}
											accessibilityState={{ selected: active }}
											onPress={() => onSetAlignment(item.key)}
											style={({ pressed }) => [
												styles.alignBtn,
												active && styles.segmentBtnActive,
												pressed && styles.pressed,
											]}
										>
											<EditorIcon
												name={item.icon}
												size={15}
												color={active ? '#FFFFFF' : demoTheme.colors.text}
											/>
										</Pressable>
									);
								})}
							</View>
						</View>
					) : null}
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionLabel}>文字墨色</Text>
					<View style={styles.swatchRow}>
						{INK_COLORS.map(swatch => {
							const isDefault = swatch.value === null;
							const active = isDefault
								? activeFg === '' || activeFg === '#18181b'
								: activeFg === normalizeColor(swatch.value);
							return (
								<Pressable
									key={swatch.label}
									accessibilityRole="button"
									accessibilityLabel={`文字颜色 ${swatch.label}`}
									accessibilityState={{ selected: active }}
									onPress={() => onSetForegroundColor(swatch.value)}
									style={({ pressed }) => [
										styles.swatchRing,
										active && styles.swatchRingActive,
										pressed && styles.pressed,
									]}
								>
									<View
										style={[
											styles.inkDot,
											{ backgroundColor: swatch.preview },
										]}
									/>
								</Pressable>
							);
						})}
					</View>
				</View>

				<View style={styles.section}>
					<Text style={styles.sectionLabel}>荧光高亮</Text>
					<View style={styles.swatchRow}>
						{HIGHLIGHT_COLORS.map(swatch => {
							const isClear = swatch.value === null;
							const active = isClear
								? activeBg === '' || activeBg === 'transparent'
								: activeBg === normalizeColor(swatch.value);
							return (
								<Pressable
									key={swatch.label}
									accessibilityRole="button"
									accessibilityLabel={`高亮颜色 ${swatch.label}`}
									accessibilityState={{ selected: active }}
									onPress={() => onSetBackgroundColor(swatch.value)}
									style={({ pressed }) => [
										styles.swatchRing,
										active && styles.swatchRingActive,
										pressed && styles.pressed,
									]}
								>
									<View
										style={[
											styles.highlightChip,
											{ backgroundColor: swatch.preview },
											isClear && styles.highlightClear,
										]}
									>
										{isClear ? <View style={styles.clearSlash} /> : null}
									</View>
								</Pressable>
							);
						})}
					</View>
				</View>
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		backgroundColor: '#F9F8F6',
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	scrollContent: {
		paddingTop: 12,
		paddingHorizontal: 16,
		gap: 11,
	},
	section: {
		gap: 6,
	},
	sectionLabel: {
		fontSize: 11.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
		letterSpacing: 0.3,
	},
	blockRow: {
		flexDirection: 'row',
		gap: 7,
	},
	blockPill: {
		flex: 1,
		height: 33,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		alignItems: 'center',
		justifyContent: 'center',
	},
	blockPillActive: {
		backgroundColor: demoTheme.colors.text,
		borderColor: demoTheme.colors.text,
	},
	blockPillText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	blockPillTextActive: {
		color: '#FFFFFF',
	},
	splitRow: {
		flexDirection: 'row',
		gap: 10,
	},
	splitGroup: {
		flex: 1,
		gap: 6,
	},
	alignGroup: {
		width: 114,
		gap: 6,
	},
	segmented: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderRadius: 10,
		padding: 3,
		gap: 2,
	},
	segmentBtn: {
		flex: 1,
		height: 31,
		borderRadius: 8,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 4,
	},
	alignBtn: {
		flex: 1,
		height: 31,
		borderRadius: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	segmentBtnActive: {
		backgroundColor: demoTheme.colors.text,
	},
	segmentText: {
		fontSize: 12,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	segmentTextActive: {
		color: '#FFFFFF',
	},
	swatchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	swatchRing: {
		width: 34,
		height: 34,
		borderRadius: 17,
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 2,
		borderColor: 'transparent',
	},
	swatchRingActive: {
		borderColor: demoTheme.colors.text,
		backgroundColor: demoTheme.colors.surface,
	},
	inkDot: {
		width: 22,
		height: 22,
		borderRadius: 11,
	},
	highlightChip: {
		width: 25,
		height: 21,
		borderRadius: 6.5,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	highlightClear: {
		backgroundColor: '#FFFFFF',
	},
	clearSlash: {
		width: 22,
		height: 1.5,
		backgroundColor: '#DC2626',
		transform: [{ rotate: '-32deg' }],
	},
	pressed: {
		opacity: 0.72,
	},
});
