import React, { ReactNode } from 'react';
import {
	FlatList,
	ListRenderItem,
	Platform,
	Pressable,
	ScrollView,
	StyleProp,
	StyleSheet,
	Text,
	View,
	ViewStyle,
} from 'react-native';
import { useNavigator } from 'hybrid-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DemoIcon, DemoIconName } from './DemoIcons';

export const demoTheme = {
	colors: {
		background: '#F4F5F7',
		surface: '#FFFFFF',
		surfaceMuted: '#EEF1F6',
		text: '#0F172A',
		muted: '#64748B',
		subtle: '#94A3B8',
		line: '#E2E8F0',
		lineSoft: '#EEF2F6',
		blue: '#2563EB',
		cyan: '#0891B2',
		green: '#059669',
		amber: '#D97706',
		rose: '#E11D48',
		indigo: '#4F46E5',
		violet: '#7C3AED',
		orange: '#EA580C',
	},
	radii: {
		sm: 10,
		md: 14,
		lg: 18,
		xl: 22,
		pill: 999,
	},
};

export function demoTint(color: string, alpha: string) {
	if (color.startsWith('#') && color.length === 7) {
		return `${color}${alpha}`;
	}
	return '#EEF2FF';
}

export interface DemoItem {
	title: string;
	subtitle?: string;
	badge?: string;
	accentColor?: string;
	icon?: DemoIconName;
}

interface DemoListProps<T extends DemoItem> {
	title: string;
	subtitle?: string;
	eyebrow?: string;
	data: Array<T>;
	accentColor?: string;
	headerMedia?: ReactNode;
	contentContainerStyle?: StyleProp<ViewStyle>;
	showBack?: boolean;
	sectionLabel?: string;
	onItemPress: (item: T) => void;
	keyExtractor?: (item: T, index: number) => string;
}

interface DemoListHeaderProps {
	title: string;
	subtitle?: string;
	eyebrow?: string;
	accentColor?: string;
	showBack?: boolean;
	children?: ReactNode;
}

interface DemoScreenProps extends DemoListHeaderProps {
	children: ReactNode;
	contentContainerStyle?: StyleProp<ViewStyle>;
}

interface DemoPanelProps {
	children: ReactNode;
	style?: StyleProp<ViewStyle>;
}

interface DemoSafeAreaViewProps {
	children: ReactNode;
	style?: StyleProp<ViewStyle>;
	edges?: Array<'top' | 'bottom'>;
}

interface DemoButtonProps {
	title: string;
	accentColor?: string;
	variant?: 'primary' | 'secondary' | 'outline';
	disabled?: boolean;
	style?: StyleProp<ViewStyle>;
	onPress?: () => void;
}

interface DemoTopBarProps {
	title?: string;
	subtitle?: string;
	right?: ReactNode;
	transparent?: boolean;
	dark?: boolean;
}

export function DemoBackButton({ dark = false }: { dark?: boolean }) {
	const navigator = useNavigator();

	const handlePress = () => {
		navigator?.pop?.();
	};

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="返回上一页"
			onPress={handlePress}
			hitSlop={8}
			style={({ pressed }) => [
				styles.backButton,
				dark && styles.backButtonDark,
				pressed && styles.pressed,
			]}
		>
			<DemoIcon
				name="chevron-left"
				size={18}
				color={dark ? '#FFFFFF' : demoTheme.colors.text}
				strokeWidth={2.2}
			/>
			<Text style={[styles.backText, dark && styles.backTextDark]}>返回</Text>
		</Pressable>
	);
}

export function DemoTopBar({
	title,
	subtitle,
	right,
	transparent = false,
	dark = false,
}: DemoTopBarProps) {
	return (
		<View style={[styles.topBar, !transparent && styles.topBarSurface]}>
			<View style={styles.topBarSide}>
				<DemoBackButton dark={dark} />
			</View>
			<View style={styles.topBarCenter}>
				{title ? (
					<Text
						style={[styles.topBarTitle, dark && styles.topBarTitleDark]}
						numberOfLines={1}
					>
						{title}
					</Text>
				) : null}
				{subtitle ? (
					<Text
						style={[styles.topBarSubtitle, dark && styles.topBarSubtitleDark]}
						numberOfLines={1}
					>
						{subtitle}
					</Text>
				) : null}
			</View>
			<View style={[styles.topBarSide, styles.topBarRight]}>{right}</View>
		</View>
	);
}

export function DemoPill({
	label,
	color = demoTheme.colors.indigo,
	style,
}: {
	label: string;
	color?: string;
	style?: StyleProp<ViewStyle>;
}) {
	return (
		<View
			style={[
				styles.pill,
				{
					backgroundColor: demoTint(color, '14'),
					borderColor: demoTint(color, '24'),
				},
				style,
			]}
		>
			<Text style={[styles.pillText, { color }]} numberOfLines={1}>
				{label}
			</Text>
		</View>
	);
}

export function DemoSectionTitle({
	title,
	meta,
	style,
}: {
	title: string;
	meta?: string;
	style?: StyleProp<ViewStyle>;
}) {
	return (
		<View style={[styles.sectionTitleRow, style]}>
			<Text style={styles.sectionTitle}>{title}</Text>
			{meta ? <Text style={styles.sectionMeta}>{meta}</Text> : null}
		</View>
	);
}

export function DemoList<T extends DemoItem>({
	title,
	subtitle,
	eyebrow,
	data,
	accentColor = demoTheme.colors.indigo,
	headerMedia,
	contentContainerStyle,
	showBack = true,
	sectionLabel,
	onItemPress,
	keyExtractor,
}: DemoListProps<T>) {
	const insets = useSafeAreaInsets();
	const renderItem: ListRenderItem<T> = ({ item, index }) => (
		<DemoListCard
			item={item}
			index={index}
			accentColor={item.accentColor ?? accentColor}
			onPress={() => onItemPress(item)}
		/>
	);

	return (
		<FlatList
			style={styles.screen}
			contentContainerStyle={[
				styles.listContent,
				contentContainerStyle,
				{
					paddingTop: insets.top + (showBack ? 10 : 18),
					paddingBottom: insets.bottom + pagePaddingBottom,
				},
			]}
			data={data}
			keyExtractor={keyExtractor ?? ((item, index) => `${item.title}-${index}`)}
			ListHeaderComponent={
				<View>
					<DemoListHeader
						title={title}
						subtitle={subtitle}
						eyebrow={eyebrow}
						accentColor={accentColor}
						showBack={showBack}
					>
						{headerMedia}
					</DemoListHeader>
					{sectionLabel ? (
						<DemoSectionTitle
							title={sectionLabel}
							meta={`${data.length} 项`}
							style={styles.listSectionHeader}
						/>
					) : null}
				</View>
			}
			renderItem={renderItem}
			showsVerticalScrollIndicator={false}
		/>
	);
}

export function DemoScreen({
	title,
	subtitle,
	eyebrow,
	accentColor = demoTheme.colors.indigo,
	showBack = true,
	children,
	contentContainerStyle,
}: DemoScreenProps) {
	const insets = useSafeAreaInsets();

	return (
		<ScrollView
			style={styles.screen}
			contentContainerStyle={[
				styles.screenContent,
				contentContainerStyle,
				{
					paddingTop: insets.top + (showBack ? 10 : 18),
					paddingBottom: insets.bottom + pagePaddingBottom,
				},
			]}
			showsVerticalScrollIndicator={false}
			keyboardShouldPersistTaps="handled"
		>
			<DemoListHeader
				title={title}
				subtitle={subtitle}
				eyebrow={eyebrow}
				accentColor={accentColor}
				showBack={showBack}
			/>
			{children}
		</ScrollView>
	);
}

export function DemoListHeader({
	title,
	subtitle,
	eyebrow,
	accentColor = demoTheme.colors.indigo,
	showBack = false,
	children,
}: DemoListHeaderProps) {
	return (
		<View style={styles.header}>
			{(showBack || eyebrow) && (
				<View style={styles.headerTopRow}>
					{showBack ? <DemoBackButton /> : null}
					{eyebrow ? (
						<View
							style={[
								styles.eyebrowPill,
								{
									backgroundColor: demoTint(accentColor, '14'),
								},
							]}
						>
							<View
								style={[styles.eyebrowDot, { backgroundColor: accentColor }]}
							/>
							<Text style={[styles.eyebrow, { color: accentColor }]}>{eyebrow}</Text>
						</View>
					) : null}
				</View>
			)}
			<Text
				style={styles.headerTitle}
				numberOfLines={2}
				adjustsFontSizeToFit
				minimumFontScale={0.82}
			>
				{title}
			</Text>
			{subtitle ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
			{children ? <View style={styles.headerMedia}>{children}</View> : null}
		</View>
	);
}

export function DemoPanel({ children, style }: DemoPanelProps) {
	return <View style={[styles.panel, style]}>{children}</View>;
}

export function DemoSafeAreaView({
	children,
	style,
	edges = ['top', 'bottom'],
}: DemoSafeAreaViewProps) {
	const insets = useSafeAreaInsets();

	return (
		<View
			style={[
				styles.safeArea,
				style,
				{
					paddingTop: edges.includes('top') ? insets.top : 0,
					paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
				},
			]}
		>
			{children}
		</View>
	);
}

export function DemoButton({
	title,
	accentColor = demoTheme.colors.indigo,
	variant = 'primary',
	disabled = false,
	style,
	onPress,
}: DemoButtonProps) {
	const isSecondary = variant === 'secondary';
	const isOutline = variant === 'outline';

	const backgroundColor = disabled
		? demoTheme.colors.surfaceMuted
		: isSecondary
		? demoTheme.colors.surfaceMuted
		: isOutline
		? 'transparent'
		: accentColor;

	const textColor = disabled
		? demoTheme.colors.subtle
		: isSecondary
		? demoTheme.colors.text
		: isOutline
		? accentColor
		: '#FFFFFF';

	return (
		<Pressable
			accessibilityRole="button"
			style={({ pressed }) => [
				styles.button,
				{ backgroundColor },
				isOutline && {
					borderWidth: 1,
					borderColor: disabled ? demoTheme.colors.line : demoTint(accentColor, '40'),
				},
				pressed && !disabled && styles.buttonPressed,
				style,
			]}
			disabled={disabled}
			onPress={onPress}
		>
			<Text
				style={[styles.buttonText, { color: textColor }]}
				numberOfLines={1}
				adjustsFontSizeToFit
				minimumFontScale={0.82}
			>
				{title}
			</Text>
		</Pressable>
	);
}

function DemoListCard({
	item,
	index,
	accentColor,
	onPress,
}: {
	item: DemoItem;
	index: number;
	accentColor: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			style={({ pressed }) => [styles.itemCard, pressed && styles.itemCardPressed]}
			onPress={onPress}
		>
			{item.icon ? (
				<View
					style={[
						styles.iconTile,
						{ backgroundColor: demoTint(accentColor, '14') },
					]}
				>
					<DemoIcon name={item.icon} size={21} color={accentColor} strokeWidth={2} />
				</View>
			) : (
				<View
					style={[
						styles.indexTile,
						{ backgroundColor: demoTint(accentColor, '14') },
					]}
				>
					<Text style={[styles.indexText, { color: accentColor }]}>
						{String(index + 1).padStart(2, '0')}
					</Text>
				</View>
			)}
			<View style={styles.itemBody}>
				<View style={styles.itemTopRow}>
					<Text style={styles.itemTitle} numberOfLines={2}>
						{item.title}
					</Text>
					{item.badge ? (
						<View
							style={[
								styles.badge,
								{
									backgroundColor: demoTint(accentColor, '12'),
								},
							]}
						>
							<Text
								style={[styles.badgeText, { color: accentColor }]}
								numberOfLines={1}
							>
								{item.badge}
							</Text>
						</View>
					) : null}
				</View>
				{item.subtitle ? (
					<Text style={styles.itemSubtitle} numberOfLines={2}>
						{item.subtitle}
					</Text>
				) : null}
			</View>
			<View style={styles.chevronWrap}>
				<DemoIcon
					name="chevron-right"
					size={16}
					color={demoTheme.colors.subtle}
					strokeWidth={2.1}
				/>
			</View>
		</Pressable>
	);
}

const elevated = Platform.select({
	ios: {
		shadowColor: '#0F172A',
		shadowOpacity: 0.05,
		shadowRadius: 14,
		shadowOffset: { width: 0, height: 6 },
	},
	android: {
		elevation: 1,
	},
	default: {},
});

const pagePaddingBottom = 32;

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	listContent: {
		paddingHorizontal: 16,
	},
	screenContent: {
		paddingHorizontal: 16,
	},
	safeArea: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	header: {
		paddingTop: 4,
		paddingBottom: 18,
	},
	headerTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 14,
		minHeight: 34,
	},
	backButton: {
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'flex-start',
		height: 34,
		paddingLeft: 8,
		paddingRight: 13,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		gap: 2,
	},
	backButtonDark: {
		backgroundColor: 'rgba(255, 255, 255, 0.14)',
		borderColor: 'rgba(255, 255, 255, 0.2)',
	},
	backText: {
		color: demoTheme.colors.text,
		fontSize: 13,
		fontWeight: '600',
	},
	backTextDark: {
		color: '#FFFFFF',
	},
	topBar: {
		height: 52,
		paddingHorizontal: 16,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	topBarSurface: {
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	topBarSide: {
		minWidth: 74,
		flexDirection: 'row',
		alignItems: 'center',
	},
	topBarRight: {
		justifyContent: 'flex-end',
	},
	topBarCenter: {
		flex: 1,
		alignItems: 'center',
		paddingHorizontal: 8,
	},
	topBarTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
	},
	topBarTitleDark: {
		color: '#FFFFFF',
	},
	topBarSubtitle: {
		color: demoTheme.colors.muted,
		fontSize: 11,
		marginTop: 1,
	},
	topBarSubtitleDark: {
		color: 'rgba(255, 255, 255, 0.72)',
	},
	eyebrowPill: {
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 999,
		gap: 6,
	},
	eyebrowDot: {
		width: 6,
		height: 6,
		borderRadius: 3,
	},
	eyebrow: {
		fontSize: 11,
		lineHeight: 14,
		fontWeight: '700',
		textTransform: 'uppercase',
		letterSpacing: 0.6,
	},
	headerTitle: {
		color: demoTheme.colors.text,
		fontSize: 30,
		lineHeight: 36,
		fontWeight: '800',
		letterSpacing: -0.6,
	},
	headerSubtitle: {
		color: demoTheme.colors.muted,
		fontSize: 15,
		lineHeight: 22,
		marginTop: 6,
	},
	headerMedia: {
		marginTop: 18,
	},
	listSectionHeader: {
		marginBottom: 10,
	},
	sectionTitleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 4,
	},
	sectionTitle: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		fontWeight: '700',
		letterSpacing: 0.4,
		textTransform: 'uppercase',
	},
	sectionMeta: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '600',
	},
	itemCard: {
		minHeight: 74,
		flexDirection: 'row',
		alignItems: 'center',
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		marginBottom: 10,
		paddingVertical: 14,
		paddingHorizontal: 14,
		...elevated,
	},
	itemCardPressed: {
		opacity: 0.88,
		transform: [{ scale: 0.99 }],
	},
	iconTile: {
		width: 44,
		height: 44,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 13,
	},
	indexTile: {
		width: 36,
		height: 36,
		borderRadius: 11,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 13,
	},
	indexText: {
		fontSize: 13,
		fontWeight: '800',
		fontVariant: ['tabular-nums'],
	},
	itemBody: {
		flex: 1,
		minWidth: 0,
		marginRight: 8,
	},
	itemTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	itemTitle: {
		flex: 1,
		minWidth: 0,
		color: demoTheme.colors.text,
		fontSize: 16,
		lineHeight: 21,
		fontWeight: '700',
		letterSpacing: -0.2,
	},
	itemSubtitle: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 18,
		marginTop: 3,
	},
	badge: {
		maxWidth: 88,
		borderRadius: 999,
		paddingHorizontal: 8,
		paddingVertical: 3,
	},
	badgeText: {
		fontSize: 11,
		lineHeight: 14,
		fontWeight: '700',
	},
	chevronWrap: {
		width: 24,
		height: 24,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.background,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pill: {
		alignSelf: 'flex-start',
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
	},
	pillText: {
		fontSize: 12,
		fontWeight: '700',
	},
	panel: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		padding: 18,
		marginBottom: 14,
		...elevated,
	},
	button: {
		height: 48,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 18,
	},
	buttonPressed: {
		opacity: 0.85,
		transform: [{ scale: 0.985 }],
	},
	buttonText: {
		fontSize: 15,
		lineHeight: 20,
		fontWeight: '700',
		letterSpacing: -0.1,
	},
	pressed: {
		opacity: 0.72,
	},
});
