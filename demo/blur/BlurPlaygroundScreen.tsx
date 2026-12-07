import React, { useRef, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import {
	BlurView,
	isNativeBlurSupported,
	type BlurMode,
	type BlurType,
	type BlurViewRef,
} from '@sdcx/blur';
import {
	DemoButton,
	DemoPanel,
	DemoPill,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';

const coverImage = require('../assets/cover.jpg');
const album1 = require('../assets/album-art-1.jpg');
const album2 = require('../assets/album-art-3.jpg');
const album3 = require('../assets/album-art-6.jpg');

const BLUR_TYPES: Array<{ value: BlurType; label: string }> = [
	{ value: 'systemUltraThinMaterial', label: 'UltraThin' },
	{ value: 'systemThinMaterial', label: 'Thin' },
	{ value: 'systemMaterial', label: 'Material' },
	{ value: 'systemThickMaterial', label: 'Thick' },
	{ value: 'light', label: 'Light' },
	{ value: 'extraLight', label: 'ExtraLight' },
	{ value: 'dark', label: 'Dark' },
	{ value: 'chromeDark', label: 'ChromeDark' },
];

const INTENSITY_PRESETS = [0, 20, 45, 70, 88, 100];

const OVERLAY_SWATCHES: Array<{ label: string; color?: string }> = [
	{ label: '默认', color: undefined },
	{ label: '冰蓝', color: 'rgba(56, 189, 248, 0.24)' },
	{ label: '暖琥珀', color: 'rgba(251, 146, 60, 0.24)' },
	{ label: '深墨', color: 'rgba(15, 23, 42, 0.36)' },
];

const SATURATION_PRESETS = [1.0, 1.25, 1.75];

function isDarkBlurType(blurType: BlurType): boolean {
	return blurType === 'dark' || blurType.endsWith('Dark');
}

function BlurPlaygroundScreen() {
	const blurRef = useRef<BlurViewRef>(null);

	const [blurType, setBlurType] = useState<BlurType>('systemThinMaterial');
	const [intensity, setIntensity] = useState<number>(100);
	const [overlayColor, setOverlayColor] = useState<string | undefined>(undefined);
	const [topCornersOnly, setTopCornersOnly] = useState<boolean>(false);
	const [enabled, setEnabled] = useState<boolean>(true);
	const [blurMode, setBlurMode] = useState<BlurMode>('realtime');
	const [saturation, setSaturation] = useState<number>(1.25);
	const [updateCount, setUpdateCount] = useState<number>(0);

	const darkText = !isDarkBlurType(blurType) && overlayColor !== 'rgba(15, 23, 42, 0.36)';

	return (
		<DemoScreen
			title="材质与强度画廊"
			subtitle="横向拖动下方背景图，实时观察毛玻璃折射与圆角裁剪"
			eyebrow="BlurView"
		>
			{/* Live stage */}
			<View style={styles.stageContainer}>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					nestedScrollEnabled
					contentContainerStyle={styles.backdropStrip}
				>
					<Image source={coverImage} style={styles.backdropPhoto} resizeMode="cover" />
					<View style={styles.colorColumns}>
						<View style={[styles.colorBand, styles.bandRed]}>
							<Text style={styles.bandText}>LIVE</Text>
						</View>
						<View style={[styles.colorBand, styles.bandAmber]}>
							<Text style={styles.bandText}>BLUR</Text>
						</View>
						<View style={[styles.colorBand, styles.bandGreen]}>
							<Text style={styles.bandText}>60FPS</Text>
						</View>
						<View style={[styles.colorBand, styles.bandBlue]}>
							<Text style={styles.bandText}>SDCX</Text>
						</View>
					</View>
					<Image source={album1} style={styles.backdropPhoto} resizeMode="cover" />
					<Image source={album2} style={styles.backdropPhoto} resizeMode="cover" />
					<Image source={album3} style={styles.backdropPhoto} resizeMode="cover" />
				</ScrollView>

				<View style={styles.overlayCenter} pointerEvents="box-none">
					<BlurView
						ref={blurRef}
						blurType={blurType}
						intensity={intensity}
						overlayColor={overlayColor}
						enabled={enabled}
						blurMode={blurMode}
						saturation={saturation}
						style={[
							styles.blurCard,
							topCornersOnly ? styles.topOnlyCorners : styles.uniformCorners,
						]}
					>
						<Text style={[styles.cardTitle, darkText ? styles.textDark : styles.textLight]}>
							{blurType}
						</Text>
						<Text style={[styles.cardMeta, darkText ? styles.metaDark : styles.metaLight]}>
							intensity {intensity} · {enabled ? blurMode : 'disabled'} ·{' '}
							{topCornersOnly ? '仅顶部圆角' : '全圆角 24'}
						</Text>
						<Text style={[styles.cardHint, darkText ? styles.metaDark : styles.metaLight]}>
							← 左右滑动背后画廊测试实时跟随 →
						</Text>
					</BlurView>
				</View>
			</View>

			{/* Material presets */}
			<DemoSectionTitle title="材质预设（blurType）" meta={blurType} />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{BLUR_TYPES.map(item => {
						const active = blurType === item.value;
						return (
							<Pressable
								key={item.value}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setBlurType(item.value)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{item.label}
								</Text>
							</Pressable>
						);
					})}
				</View>
			</DemoPanel>

			{/* Intensity controls */}
			<DemoSectionTitle title="模糊强度（intensity）" meta={`${intensity} / 100`} />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{INTENSITY_PRESETS.map(value => {
						const active = intensity === value;
						return (
							<Pressable
								key={value}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setIntensity(value)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>{value}</Text>
							</Pressable>
						);
					})}
				</View>
				<View style={styles.actionRow}>
					<DemoButton
						title="-10"
						variant="secondary"
						style={styles.flexBtn}
						onPress={() => setIntensity(v => Math.max(0, v - 10))}
					/>
					<DemoButton
						title="+10"
						variant="secondary"
						style={styles.flexBtn}
						onPress={() => setIntensity(v => Math.min(100, v + 10))}
					/>
				</View>
			</DemoPanel>

			{/* Overlay & corners */}
			<DemoSectionTitle title="染色与圆角裁剪" />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{OVERLAY_SWATCHES.map(swatch => {
						const active = overlayColor === swatch.color;
						return (
							<Pressable
								key={swatch.label}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setOverlayColor(swatch.color)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{swatch.label}
								</Text>
							</Pressable>
						);
					})}
				</View>
				<View style={styles.actionRow}>
					<DemoButton
						title={topCornersOnly ? '切换全圆角 (24)' : '切换仅顶部圆角 (28/0)'}
						variant="outline"
						style={styles.flexBtn}
						onPress={() => setTopCornersOnly(v => !v)}
					/>
					<DemoButton
						title={enabled ? '禁用模糊' : '启用模糊'}
						variant={enabled ? 'secondary' : 'primary'}
						style={styles.flexBtn}
						onPress={() => setEnabled(v => !v)}
					/>
				</View>
			</DemoPanel>

			{/* Android specific tuning */}
			<DemoSectionTitle
				title="Android 引擎调优"
				meta={Platform.OS === 'android' ? (isNativeBlurSupported ? 'API 31+ 生效' : '降级模式') : 'iOS 自动忽略'}
			/>
			<DemoPanel style={styles.panel}>
				<View style={styles.rowBetween}>
					<View style={styles.chipWrap}>
						<Pressable
							style={[styles.chip, blurMode === 'realtime' && styles.chipActive]}
							onPress={() => setBlurMode('realtime')}
						>
							<Text style={[styles.chipText, blurMode === 'realtime' && styles.chipTextActive]}>
								realtime
							</Text>
						</Pressable>
						<Pressable
							style={[styles.chip, blurMode === 'static' && styles.chipActive]}
							onPress={() => setBlurMode('static')}
						>
							<Text style={[styles.chipText, blurMode === 'static' && styles.chipTextActive]}>
								static
							</Text>
						</Pressable>
					</View>
					<DemoPill label={`update ×${updateCount}`} />
				</View>

				<View style={styles.chipWrap}>
					{SATURATION_PRESETS.map(s => {
						const active = saturation === s;
						return (
							<Pressable
								key={s}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setSaturation(s)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									饱和度 {s.toFixed(2)}x
								</Text>
							</Pressable>
						);
					})}
				</View>

				<DemoButton
					title="调用 ref.update() 手动刷新背景"
					variant="outline"
					onPress={() => {
						blurRef.current?.update();
						setUpdateCount(c => c + 1);
					}}
				/>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(BlurPlaygroundScreen);

const styles = StyleSheet.create({
	stageContainer: {
		height: 230,
		borderRadius: 22,
		overflow: 'hidden',
		marginBottom: 20,
		backgroundColor: '#111827',
	},
	backdropStrip: {
		flexDirection: 'row',
		alignItems: 'stretch',
	},
	backdropPhoto: {
		width: 240,
		height: 230,
	},
	colorColumns: {
		flexDirection: 'row',
		height: 230,
	},
	colorBand: {
		width: 68,
		height: 230,
		alignItems: 'center',
		justifyContent: 'center',
	},
	bandRed: {
		backgroundColor: '#EF4444',
	},
	bandAmber: {
		backgroundColor: '#F59E0B',
	},
	bandGreen: {
		backgroundColor: '#10B981',
	},
	bandBlue: {
		backgroundColor: '#3B82F6',
	},
	bandText: {
		color: '#FFFFFF',
		fontWeight: '800',
		fontSize: 16,
		letterSpacing: 1,
	},
	overlayCenter: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 22,
	},
	blurCard: {
		width: '100%',
		paddingVertical: 20,
		paddingHorizontal: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.45)',
		gap: 6,
	},
	uniformCorners: {
		borderRadius: 24,
	},
	topOnlyCorners: {
		borderTopLeftRadius: 28,
		borderTopRightRadius: 28,
		borderBottomLeftRadius: 0,
		borderBottomRightRadius: 0,
	},
	cardTitle: {
		fontSize: 17,
		fontWeight: '700',
	},
	cardMeta: {
		fontSize: 12.5,
		fontWeight: '500',
	},
	cardHint: {
		fontSize: 11.5,
		marginTop: 4,
	},
	textDark: {
		color: '#111827',
	},
	textLight: {
		color: '#F9FAFB',
	},
	metaDark: {
		color: 'rgba(17, 24, 39, 0.72)',
	},
	metaLight: {
		color: 'rgba(249, 250, 251, 0.8)',
	},
	panel: {
		gap: 12,
		marginBottom: 18,
	},
	chipWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.text,
	},
	chipText: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	actionRow: {
		flexDirection: 'row',
		gap: 10,
	},
	flexBtn: {
		flex: 1,
	},
	rowBetween: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
});
