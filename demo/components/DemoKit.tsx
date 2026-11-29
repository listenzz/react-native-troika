import React, { ReactNode } from 'react';
import {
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
import { demoTheme, demoTint } from './demoTheme';

export { demoTheme, demoTint };

export interface DemoItem {
	title: string;
	subtitle?: string;
	badge?: string;
	accentColor?: string;
	icon?: DemoIconName;
}

export interface DemoSection<T extends DemoItem> {
	title?: string;
	meta?: string;
	data: Array<T>;
}

interface DemoListProps<T extends DemoItem> {
	title?: string;
	subtitle?: string;
	eyebrow?: string;
	data?: Array<T>;
	sections?: Array<DemoSection<T>>;
	accentColor?: string;
	headerComponent?: ReactNode;
	headerMedia?: ReactNode;
	footerComponent?: ReactNode;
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
			hitSlop={10}
			style={({ pressed }) => [styles.backButton, pressed && styles.pressedSoft]}
		>
			<DemoIcon
				name="chevron-left"
				size={20}
				color={dark ? '#FFFFFF' : demoTheme.colors.text}
				strokeWidth={2}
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
	color = demoTheme.colors.text,
	style,
}: {
	label: string;
	color?: string;
	style?: StyleProp<ViewStyle>;
}) {
	const isNeutral = color === demoTheme.colors.text || color === demoTheme.colors.muted;
	return (
		<View
			style={[
				styles.pill,
				{
					backgroundColor: isNeutral ? demoTheme.colors.surfaceMuted : demoTint(color, '12'),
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
	sections,
	accentColor = demoTheme.colors.accent,
	headerComponent,
	headerMedia,
	footerComponent,
	contentContainerStyle,
	showBack = true,
	sectionLabel,
	onItemPress,
	keyExtractor,
}: DemoListProps<T>) {
	const insets = useSafeAreaInsets();
	const resolvedSections: Array<DemoSection<T>> =
		sections ??
		(data
			? [
					{
						title: sectionLabel,
						meta: sectionLabel ? `${data.length}` : undefined,
						data,
					},
			  ]
			: []);

	let runningIndex = 0;

	return (
		<ScrollView
			style={styles.screen}
			contentContainerStyle={[
				styles.listContent,
				contentContainerStyle,
				{
					paddingTop: insets.top + (showBack ? 6 : 14),
					paddingBottom: insets.bottom + pagePaddingBottom,
				},
			]}
			showsVerticalScrollIndicator={false}
		>
			{headerComponent ? (
				headerComponent
			) : title ? (
				<DemoListHeader
					title={title}
					subtitle={subtitle}
					eyebrow={eyebrow}
					accentColor={accentColor}
					showBack={showBack}
				>
					{headerMedia}
				</DemoListHeader>
			) : null}

			{resolvedSections.map((section, sectionIdx) => {
				const sectionKey = section.title ?? `section-${sectionIdx}`;
				return (
					<View key={sectionKey} style={styles.groupBlock}>
						{section.title ? (
							<DemoSectionTitle
								title={section.title}
								meta={section.meta ?? `${section.data.length}`}
								style={styles.listSectionHeader}
							/>
						) : null}
						<View style={styles.groupCard}>
							{section.data.map((item, idx) => {
								const globalIndex = runningIndex++;
								const key = keyExtractor
									? keyExtractor(item, globalIndex)
									: `${item.title}-${globalIndex}`;
								const isLast = idx === section.data.length - 1;
								return (
									<DemoListRow
										key={key}
										item={item}
										index={globalIndex}
										isLast={isLast}
										onPress={() => onItemPress(item)}
									/>
								);
							})}
						</View>
					</View>
				);
			})}

			{footerComponent}
		</ScrollView>
	);
}

export function DemoScreen({
	title,
	subtitle,
	eyebrow,
	accentColor = demoTheme.colors.accent,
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
					paddingTop: insets.top + (showBack ? 6 : 14),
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
	showBack = false,
	children,
}: DemoListHeaderProps) {
	return (
		<View style={styles.header}>
			{showBack ? (
				<View style={styles.headerBackRow}>
					<DemoBackButton />
				</View>
			) : null}
			{eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
			<Text
				style={styles.headerTitle}
				numberOfLines={2}
				adjustsFontSizeToFit
				minimumFontScale={0.85}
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
	accentColor = demoTheme.colors.accent,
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
		? demoTheme.colors.surface
		: accentColor;

	const textColor = disabled
		? demoTheme.colors.subtle
		: isSecondary
		? demoTheme.colors.text
		: isOutline
		? demoTheme.colors.text
		: '#FFFFFF';

	return (
		<Pressable
			accessibilityRole="button"
			style={({ pressed }) => [
				styles.button,
				{ backgroundColor },
				isOutline && {
					borderWidth: 1,
					borderColor: disabled ? demoTheme.colors.lineSoft : demoTheme.colors.line,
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
				minimumFontScale={0.84}
			>
				{title}
			</Text>
		</Pressable>
	);
}

function DemoListRow({
	item,
	index,
	isLast,
	onPress,
}: {
	item: DemoItem;
	index: number;
	isLast: boolean;
	onPress: () => void;
}) {
	const hasIcon = Boolean(item.icon);

	return (
		<View>
			<Pressable
				style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
				onPress={onPress}
			>
				{item.icon ? (
					<View style={styles.iconWell}>
						<DemoIcon
							name={item.icon}
							size={18}
							color={demoTheme.colors.text}
							strokeWidth={1.75}
						/>
					</View>
				) : (
					<View style={styles.indexWrap}>
						<Text style={styles.indexText}>{String(index + 1).padStart(2, '0')}</Text>
					</View>
				)}
				<View style={styles.rowBody}>
					<Text style={styles.rowTitle} numberOfLines={2}>
						{item.title}
					</Text>
					{item.subtitle ? (
						<Text style={styles.rowSubtitle} numberOfLines={2}>
							{item.subtitle}
						</Text>
					) : null}
				</View>
				<View style={styles.rowTrailing}>
					{item.badge ? (
						<Text style={styles.rowBadge} numberOfLines={1}>
							{item.badge}
						</Text>
					) : null}
					<DemoIcon
						name="chevron-right"
						size={15}
						color="#C4C2BC"
						strokeWidth={2}
					/>
				</View>
			</Pressable>
			{!isLast ? (
				<View
					style={[
						styles.rowDivider,
						hasIcon ? styles.rowDividerIcon : styles.rowDividerIndex,
					]}
				/>
			) : null}
		</View>
	);
}

const softSurfaceShadow = Platform.select({
	ios: {
		shadowColor: '#18181B',
		shadowOpacity: 0.035,
		shadowRadius: 10,
		shadowOffset: { width: 0, height: 2 },
	},
	android: {
		elevation: 0.5,
	},
	default: {},
});

const pagePaddingBottom = 36;

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	listContent: {
		paddingHorizontal: 18,
	},
	screenContent: {
		paddingHorizontal: 18,
	},
	safeArea: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	header: {
		paddingTop: 2,
		paddingBottom: 18,
	},
	headerBackRow: {
		flexDirection: 'row',
		alignItems: 'center',
		marginBottom: 10,
	},
	backButton: {
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'flex-start',
		height: 36,
		marginLeft: -6,
		paddingHorizontal: 4,
		gap: 1,
	},
	backText: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '500',
	},
	backTextDark: {
		color: '#FFFFFF',
	},
	pressedSoft: {
		opacity: 0.52,
	},
	topBar: {
		minHeight: 52,
		paddingHorizontal: 16,
		paddingVertical: 4,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	topBarSurface: {
		backgroundColor: demoTheme.colors.background,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	topBarSide: {
		minWidth: 72,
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
		fontWeight: '600',
		letterSpacing: -0.2,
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
	eyebrow: {
		color: demoTheme.colors.subtle,
		fontSize: 11,
		lineHeight: 14,
		fontWeight: '600',
		textTransform: 'uppercase',
		letterSpacing: 1.1,
		marginBottom: 4,
	},
	headerTitle: {
		color: demoTheme.colors.text,
		fontSize: 28,
		lineHeight: 34,
		fontWeight: '700',
		letterSpacing: -0.6,
	},
	headerSubtitle: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 20,
		marginTop: 5,
	},
	headerMedia: {
		marginTop: 16,
	},
	groupBlock: {
		marginBottom: 20,
	},
	listSectionHeader: {
		marginBottom: 8,
	},
	sectionTitleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 6,
	},
	sectionTitle: {
		color: demoTheme.colors.muted,
		fontSize: 12.5,
		fontWeight: '600',
		letterSpacing: 0.2,
	},
	sectionMeta: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '500',
		fontVariant: ['tabular-nums'],
	},
	groupCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		overflow: 'hidden',
		...softSurfaceShadow,
	},
	row: {
		minHeight: 60,
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 13,
		paddingHorizontal: 14,
		backgroundColor: demoTheme.colors.surface,
	},
	rowPressed: {
		backgroundColor: demoTheme.colors.surfacePressed,
	},
	iconWell: {
		width: 36,
		height: 36,
		borderRadius: 10,
		backgroundColor: '#F3F2EE',
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 14,
	},
	indexWrap: {
		width: 24,
		alignItems: 'flex-start',
		justifyContent: 'center',
		marginRight: 8,
	},
	indexText: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	rowBody: {
		flex: 1,
		minWidth: 0,
		marginRight: 10,
	},
	rowTitle: {
		color: demoTheme.colors.text,
		fontSize: 15.5,
		lineHeight: 20,
		fontWeight: '600',
		letterSpacing: -0.15,
	},
	rowSubtitle: {
		color: demoTheme.colors.muted,
		fontSize: 12.5,
		lineHeight: 17.5,
		marginTop: 2,
	},
	rowTrailing: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	rowBadge: {
		color: demoTheme.colors.subtle,
		fontSize: 12,
		fontWeight: '500',
		fontVariant: ['tabular-nums'],
	},
	rowDivider: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: demoTheme.colors.lineSoft,
		marginRight: 14,
	},
	rowDividerIcon: {
		marginLeft: 64,
	},
	rowDividerIndex: {
		marginLeft: 46,
	},
	pill: {
		alignSelf: 'flex-start',
		paddingHorizontal: 9,
		paddingVertical: 3.5,
		borderRadius: 999,
	},
	pillText: {
		fontSize: 11.5,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	panel: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		padding: 16,
		marginBottom: 12,
		...softSurfaceShadow,
	},
	button: {
		height: 46,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 18,
	},
	buttonPressed: {
		opacity: 0.82,
	},
	buttonText: {
		fontSize: 14.5,
		lineHeight: 20,
		fontWeight: '600',
		letterSpacing: -0.1,
	},
});
