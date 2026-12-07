import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated';
import { withNavigationItem } from 'hybrid-navigation';
import {
	GlassContainerView,
	GlassView,
	isLiquidGlassSupported,
	type GlassStyle,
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

const TINT_OPTIONS: Array<{ label: string; color?: string }> = [
	{ label: '原生无染色', color: undefined },
	{ label: '海蓝', color: 'rgba(59, 130, 246, 0.28)' },
	{ label: '翡翠', color: 'rgba(16, 185, 129, 0.28)' },
	{ label: '珊瑚', color: 'rgba(244, 63, 94, 0.28)' },
];

const SPACING_OPTIONS = [0, 16, 32, 48];

function LiquidGlassScreen() {
	const [glassStyle, setGlassStyle] = useState<GlassStyle>('regular');
	const [interactive, setInteractive] = useState<boolean>(true);
	const [tintColor, setTintColor] = useState<string | undefined>(undefined);
	const [spacing, setSpacing] = useState<number>(32);
	const [merged, setMerged] = useState<boolean>(false);
	const [tapCount, setTapCount] = useState<number>(0);

	const offset = useSharedValue(0);

	const toggleMerge = () => {
		const next = !merged;
		setMerged(next);
		offset.value = withSpring(next ? 1 : 0, {
			damping: 16,
			stiffness: 170,
		});
	};

	const leftPillStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: offset.value * 24 }],
	}));

	const rightPillStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: -offset.value * 24 }],
	}));

	return (
		<DemoScreen
			title="液态玻璃与融合"
			subtitle="iOS 26+ 原生 UIGlassEffect / UIGlassContainerEffect，其余环境自动降级为 BlurView"
			eyebrow="GlassView"
		>
			<DemoPanel style={styles.statusBanner}>
				<View style={styles.statusRow}>
					<DemoPill
						label={
							isLiquidGlassSupported
								? '当前模式: 原生 Liquid Glass'
								: '当前模式: BlurView 自动降级'
						}
						color={isLiquidGlassSupported ? '#2563EB' : '#047857'}
					/>
					<DemoPill label={`点击计数 ${tapCount}`} />
				</View>
				<Text style={styles.statusCopy}>
					{isLiquidGlassSupported
						? '点击「合拢胶囊」观察 UIGlassContainerEffect 在 spacing 阈值内液态融合；按住玻璃胶囊可感受 interactive 弹性高光。'
						: '当前平台/系统版本不支持 UIGlassEffect，GlassView 已自动降级为 calibrated BlurView，GlassContainerView 零开销直通为普通 View。'}
				</Text>
			</DemoPanel>

			{/* Full-bleed vibrant backdrop with Liquid Glass pills */}
			<View style={styles.canvas}>
				<Image source={coverImage} style={StyleSheet.absoluteFill} resizeMode="cover" />
				<View style={styles.decorDots} pointerEvents="none">
					<View style={[styles.dot, styles.dotRose]} />
					<View style={[styles.dot, styles.dotYellow]} />
					<View style={[styles.dot, styles.dotSky]} />
				</View>

				<GlassContainerView spacing={spacing} style={styles.glassRow}>
					<Animated.View style={leftPillStyle}>
						<GlassView
							glassStyle={glassStyle}
							interactive={interactive}
							tintColor={tintColor}
							style={styles.glassPill}
						>
							<Pressable style={styles.pillHit} onPress={() => setTapCount(c => c + 1)}>
								<Text style={styles.pillLabel}>探索</Text>
							</Pressable>
						</GlassView>
					</Animated.View>

					<GlassView
						glassStyle={glassStyle}
						interactive={interactive}
						tintColor={tintColor}
						style={styles.glassCircle}
					>
						<Pressable style={styles.circleHit} onPress={() => setTapCount(c => c + 1)}>
							<Text style={styles.circleSymbol}>+</Text>
						</Pressable>
					</GlassView>

					<Animated.View style={rightPillStyle}>
						<GlassView
							glassStyle={glassStyle}
							interactive={interactive}
							tintColor={tintColor}
							style={styles.glassPill}
						>
							<Pressable style={styles.pillHit} onPress={() => setTapCount(c => c + 1)}>
								<Text style={styles.pillLabel}>收藏</Text>
							</Pressable>
						</GlassView>
					</Animated.View>
				</GlassContainerView>

				<GlassView
					glassStyle={glassStyle}
					interactive={interactive}
					tintColor={tintColor}
					style={styles.glassCard}
				>
					<Text style={styles.cardTitle}>
						{glassStyle === 'regular' ? 'Regular Glass' : 'Clear Glass'}
					</Text>
					<Text style={styles.cardSub}>
						spacing={spacing}pt · interactive={interactive ? 'ON' : 'OFF'}
					</Text>
				</GlassView>
			</View>

			<DemoButton
				title={merged ? '展开胶囊（分离融合）' : '合拢胶囊（触发液态融合）'}
				onPress={toggleMerge}
				style={styles.mergeBtn}
			/>

			<DemoSectionTitle title="材质风格与交互" />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{(['regular', 'clear'] as const).map(styleItem => {
						const active = glassStyle === styleItem;
						return (
							<Pressable
								key={styleItem}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setGlassStyle(styleItem)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									glassStyle: {styleItem}
								</Text>
							</Pressable>
						);
					})}
					<Pressable
						style={[styles.chip, interactive && styles.chipActive]}
						onPress={() => setInteractive(v => !v)}
					>
						<Text style={[styles.chipText, interactive && styles.chipTextActive]}>
							interactive: {interactive ? 'true' : 'false'}
						</Text>
					</Pressable>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="融合距离（GlassContainerView.spacing）" meta={`${spacing} pt`} />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{SPACING_OPTIONS.map(value => {
						const active = spacing === value;
						return (
							<Pressable
								key={value}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setSpacing(value)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{value} pt
								</Text>
							</Pressable>
						);
					})}
				</View>
			</DemoPanel>

			<DemoSectionTitle title="染色（tintColor）" />
			<DemoPanel style={styles.panel}>
				<View style={styles.chipWrap}>
					{TINT_OPTIONS.map(option => {
						const active = tintColor === option.color;
						return (
							<Pressable
								key={option.label}
								style={[styles.chip, active && styles.chipActive]}
								onPress={() => setTintColor(option.color)}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{option.label}
								</Text>
							</Pressable>
						);
					})}
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(LiquidGlassScreen);

const styles = StyleSheet.create({
	statusBanner: {
		marginBottom: 16,
		gap: 8,
	},
	statusRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	statusCopy: {
		fontSize: 12.5,
		lineHeight: 18,
		color: demoTheme.colors.muted,
	},
	canvas: {
		height: 276,
		borderRadius: 26,
		overflow: 'hidden',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingVertical: 28,
		paddingHorizontal: 18,
		marginBottom: 14,
		backgroundColor: '#0F172A',
	},
	decorDots: {
		...StyleSheet.absoluteFill,
	},
	dot: {
		position: 'absolute',
		width: 66,
		height: 66,
		borderRadius: 33,
		opacity: 0.78,
	},
	dotRose: {
		backgroundColor: '#F43F5E',
		top: 22,
		left: 26,
	},
	dotYellow: {
		backgroundColor: '#FACC15',
		bottom: 26,
		right: 32,
	},
	dotSky: {
		backgroundColor: '#38BDF8',
		top: 38,
		right: 86,
	},
	glassRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 28,
		paddingVertical: 8,
	},
	glassPill: {
		borderRadius: 999,
		borderWidth: isLiquidGlassSupported ? 0 : StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.5)',
	},
	pillHit: {
		paddingHorizontal: 22,
		paddingVertical: 12,
	},
	pillLabel: {
		fontSize: 15,
		fontWeight: '700',
		color: '#FFFFFF',
		textShadowColor: 'rgba(0, 0, 0, 0.25)',
		textShadowOffset: { width: 0, height: 1 },
		textShadowRadius: 3,
	},
	glassCircle: {
		width: 52,
		height: 52,
		borderRadius: 26,
		borderWidth: isLiquidGlassSupported ? 0 : StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.5)',
	},
	circleHit: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	circleSymbol: {
		fontSize: 24,
		fontWeight: '600',
		color: '#FFFFFF',
		lineHeight: 26,
	},
	glassCard: {
		width: '100%',
		borderRadius: 22,
		paddingVertical: 16,
		paddingHorizontal: 18,
		borderWidth: isLiquidGlassSupported ? 0 : StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.45)',
		gap: 4,
	},
	cardTitle: {
		fontSize: 16,
		fontWeight: '700',
		color: '#FFFFFF',
		textShadowColor: 'rgba(0, 0, 0, 0.2)',
		textShadowOffset: { width: 0, height: 1 },
		textShadowRadius: 2,
	},
	cardSub: {
		fontSize: 12.5,
		fontWeight: '500',
		color: 'rgba(255, 255, 255, 0.88)',
	},
	mergeBtn: {
		marginBottom: 18,
	},
	panel: {
		gap: 10,
		marginBottom: 16,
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
});
