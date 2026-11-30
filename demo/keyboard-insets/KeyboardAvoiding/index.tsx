import React, { useRef, useState } from 'react';
import { withNavigationItem } from 'hybrid-navigation';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DemoTopBar, demoTheme } from '../../components/DemoKit';

const colors = {
	background: demoTheme.colors.background,
	surface: demoTheme.colors.surface,
	text: demoTheme.colors.text,
	secondary: demoTheme.colors.muted,
	placeholder: demoTheme.colors.subtle,
	field: demoTheme.colors.surface,
	line: demoTheme.colors.line,
	focus: demoTheme.colors.accent,
};

const inputLength = 9;
const multilineLength = 10;

function KeyboardAvoiding() {
	return (
		<SafeAreaProvider>
			<SafeAreaView edges={['top']} style={styles.topSafeArea} />
			<DemoTopBar title="Keyboard Avoiding" subtitle="表单与输入框避让" />
			<KeyboardInsetsView extraHeight={16} style={styles.screen}>
				<ScrollView
					style={styles.screen}
					contentContainerStyle={styles.scrollContent}
					keyboardShouldPersistTaps="handled"
					showsVerticalScrollIndicator={false}
				>
					<View style={styles.intro}>
						<Text style={styles.pageTitle}>键盘避让</Text>
						<Text style={styles.pageDescription}>
							点击输入框，体验键盘弹起与焦点切换。
						</Text>
					</View>

					<Section
						title="连续输入"
						meta="9 项"
						description="使用键盘上的“下一项”依次填写。"
					>
						<SubmitToNextInputs />
					</Section>

					<Section title="显式跟随" description="输入框随键盘位置移动。">
						<ExplicitKeyboardInput />
					</Section>

					<Section
						title="多行输入"
						meta="10 项"
						description="聚焦下方输入框，查看长表单自动避让。"
					>
						<MultilineInputs />
					</Section>
				</ScrollView>
				<FixedComposer />
			</KeyboardInsetsView>
		</SafeAreaProvider>
	);
}

function Section({
	title,
	description,
	meta,
	children,
}: {
	title: string;
	description: string;
	meta?: string;
	children: React.ReactNode;
}) {
	return (
		<View style={styles.section}>
			<View style={styles.sectionHeader}>
				<Text style={styles.sectionTitle}>{title}</Text>
				{meta ? <Text style={styles.sectionMeta}>{meta}</Text> : null}
			</View>
			<Text style={styles.sectionDescription}>{description}</Text>
			{children}
		</View>
	);
}

function SubmitToNextInputs() {
	const inputRefs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);
	const [activeIndex, setActiveIndex] = useState<number | null>(null);

	return (
		<View style={styles.inputList}>
			{Array.from({ length: inputLength }, (_, index) => {
				const isLast = index === inputLength - 1;
				const isActive = activeIndex === index;

				return (
					<View
						key={index}
						style={[
							styles.inputRow,
							!isLast && styles.inputRowDivider,
							isActive && styles.inputRowActive,
						]}
					>
						<Text style={[styles.inputNumber, isActive && styles.inputNumberActive]}>
							{String(index + 1).padStart(2, '0')}
						</Text>
						<TextInput
							ref={ref => {
								inputRefs.current[index] = ref;
							}}
							style={styles.singleInput}
							placeholder={isLast ? '输入内容，完成填写' : '输入内容'}
							placeholderTextColor={colors.placeholder}
							textAlignVertical="center"
							submitBehavior={isLast ? 'blurAndSubmit' : 'submit'}
							autoCorrect={false}
							returnKeyType={isLast ? 'done' : 'next'}
							onFocus={() => setActiveIndex(index)}
							onBlur={() => {
								setActiveIndex(current => (current === index ? null : current));
							}}
							onSubmitEditing={() => {
								if (!isLast) {
									inputRefs.current[index + 1]?.focus();
								}
							}}
							accessibilityLabel={`连续填写输入框 ${index + 1}`}
						/>
					</View>
				);
			})}
		</View>
	);
}

function ExplicitKeyboardInput() {
	const [focused, setFocused] = useState(false);

	return (
		<KeyboardInsetsView explicitly extraHeight={16}>
			<TextInput
				style={[styles.explicitInput, focused && styles.inputFocused]}
				placeholder="点击输入"
				placeholderTextColor={colors.placeholder}
				textAlignVertical="center"
				returnKeyType="done"
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				onSubmitEditing={Keyboard.dismiss}
				accessibilityLabel="显式跟随键盘输入框"
			/>
		</KeyboardInsetsView>
	);
}

function MultilineInputs() {
	const [activeIndex, setActiveIndex] = useState<number | null>(null);

	return (
		<View style={styles.multilineList}>
			{Array.from({ length: multilineLength }, (_, index) => {
				const isActive = activeIndex === index;

				return (
					<View
						key={index}
						style={[styles.multilineField, isActive && styles.inputFocused]}
					>
						<Text style={styles.multilineLabel}>
							内容 {String(index + 1).padStart(2, '0')}
						</Text>
						<TextInput
							style={styles.multilineInput}
							multiline
							placeholder="输入多行文字…"
							placeholderTextColor={colors.placeholder}
							textAlignVertical="top"
							onFocus={() => setActiveIndex(index)}
							onBlur={() => {
								setActiveIndex(current => (current === index ? null : current));
							}}
							accessibilityLabel={`多行输入框 ${index + 1}`}
						/>
					</View>
				);
			})}
		</View>
	);
}

function FixedComposer() {
	const [value, setValue] = useState('');

	const finishInput = () => {
		setValue('');
		Keyboard.dismiss();
	};

	return (
		<KeyboardInsetsView extraHeight={16} style={styles.composerShell}>
			<SafeAreaView edges={['bottom']} style={styles.composerSafeArea}>
				<View style={styles.composerRow}>
					<TextInput
						style={styles.composerInput}
						value={value}
						onChangeText={setValue}
						placeholder="在此输入，体验底栏跟随"
						placeholderTextColor={colors.placeholder}
						textAlignVertical="center"
						returnKeyType="done"
						onSubmitEditing={finishInput}
						accessibilityLabel="固定输入栏"
					/>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="完成并收起键盘"
						onPress={finishInput}
						style={({ pressed }) => [
							styles.composerButton,
							pressed && styles.composerButtonPressed,
						]}
					>
						<Text style={styles.composerButtonText}>完成</Text>
					</Pressable>
				</View>
			</SafeAreaView>
		</KeyboardInsetsView>
	);
}

export default withNavigationItem({})(KeyboardAvoiding);

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: colors.background,
	},
	topSafeArea: {
		backgroundColor: colors.background,
	},
	scrollContent: {
		paddingHorizontal: 18,
		paddingTop: 20,
		paddingBottom: 12,
	},
	intro: {
		marginBottom: 24,
	},
	pageTitle: {
		color: colors.text,
		fontSize: 24,
		lineHeight: 30,
		fontWeight: '700',
		letterSpacing: -0.4,
	},
	pageDescription: {
		color: colors.secondary,
		fontSize: 13.5,
		lineHeight: 20,
		marginTop: 6,
	},
	section: {
		marginBottom: 24,
	},
	sectionHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	sectionTitle: {
		color: colors.text,
		fontSize: 15,
		lineHeight: 22,
		fontWeight: '600',
	},
	sectionMeta: {
		color: colors.secondary,
		fontSize: 12,
		lineHeight: 18,
	},
	sectionDescription: {
		color: colors.secondary,
		fontSize: 12.5,
		lineHeight: 18,
		marginTop: 3,
		marginBottom: 12,
	},
	inputList: {
		backgroundColor: colors.field,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.line,
		overflow: 'hidden',
	},
	inputRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
	},
	inputRowDivider: {
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	inputRowActive: {
		backgroundColor: demoTheme.colors.surfacePressed,
	},
	inputNumber: {
		width: 32,
		color: colors.placeholder,
		fontSize: 12,
		fontVariant: ['tabular-nums'],
	},
	inputNumberActive: {
		color: colors.text,
	},
	singleInput: {
		flex: 1,
		minWidth: 0,
		height: 52,
		padding: 0,
		color: colors.text,
		fontSize: 14,
		lineHeight: 22,
	},
	explicitInput: {
		height: 50,
		paddingHorizontal: 16,
		paddingVertical: 0,
		color: colors.text,
		backgroundColor: colors.field,
		borderWidth: 1,
		borderColor: colors.line,
		borderRadius: 14,
		fontSize: 14,
		lineHeight: 22,
	},
	inputFocused: {
		borderColor: colors.focus,
	},
	multilineList: {
		gap: 10,
	},
	multilineField: {
		paddingHorizontal: 16,
		paddingTop: 12,
		paddingBottom: 12,
		backgroundColor: colors.field,
		borderWidth: 1,
		borderColor: colors.line,
		borderRadius: 14,
	},
	multilineLabel: {
		color: colors.secondary,
		fontSize: 12,
		lineHeight: 18,
		marginBottom: 6,
	},
	multilineInput: {
		minHeight: 70,
		padding: 0,
		color: colors.text,
		fontSize: 14,
		lineHeight: 22,
	},
	composerShell: {
		backgroundColor: colors.surface,
	},
	composerSafeArea: {
		paddingHorizontal: 16,
		paddingTop: 10,
		paddingBottom: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
	},
	composerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	composerInput: {
		flex: 1,
		minWidth: 0,
		height: 44,
		paddingHorizontal: 14,
		paddingVertical: 0,
		color: colors.text,
		backgroundColor: colors.background,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.line,
		borderRadius: 12,
		fontSize: 14,
		lineHeight: 20,
	},
	composerButton: {
		width: 64,
		height: 44,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: colors.text,
		borderRadius: 12,
	},
	composerButtonPressed: {
		opacity: 0.78,
	},
	composerButtonText: {
		color: '#FFFFFF',
		fontSize: 14,
		lineHeight: 20,
		fontWeight: '600',
	},
});
