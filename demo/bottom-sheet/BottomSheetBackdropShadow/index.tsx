import React, { useMemo, useRef } from 'react';
import { Animated, PixelRatio, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LoremIpsum } from '../../components/LoremIpsum';
import BottomSheet, { BottomSheetOnSlideEvent } from '@sdcx/bottom-sheet';
import { withNavigationItem } from 'hybrid-navigation';
import DropShadow from 'react-native-drop-shadow';
import PrimaryButton from '../../components/PrimaryButton';
import { useToast } from 'react-native-toast-hybrid';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { DemoPanel, DemoTopBar, demoTheme } from '../../components/DemoKit';

const HEADER_HEIGHT = 48;

const AnimatedBottomSheet = Animated.createAnimatedComponent(BottomSheet);

function BottomSheetBackdropShadow() {
	const toast = useToast();
	const insets = useSafeAreaInsets();
	const offset = useRef(new Animated.Value(1)).current;

	const backdropStyle = {
		opacity: offset.interpolate({
			inputRange: [0, 1],
			outputRange: [1, 0],
		}),
	};

	const onSlide = useMemo(
		() =>
			Animated.event<BottomSheetOnSlideEvent>(
				[
					{
						nativeEvent: {
							progress: offset,
						},
					},
				],
				{
					useNativeDriver: true,
				},
			),
		[offset],
	);

	return (
		<SafeAreaView edges={['top']} style={styles.container}>
			<DemoTopBar title="遮罩与实时投影" subtitle="Backdrop + Shadow" />
			<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
				<DemoPanel>
					<Text style={styles.title}>联动遮罩演示</Text>
					<Text style={styles.subtitle}>
						向上拖拽底部面板时，背景暗色遮罩会跟随滑动进度平滑渐变。
					</Text>
					<LoremIpsum words={200} style={styles.bodyText} />
				</DemoPanel>
			</ScrollView>
			<Animated.View
				style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
				pointerEvents="box-none"
			/>
			<AnimatedBottomSheet fitToContents peekHeight={200} onSlide={onSlide}>
				<DropShadow style={styles.shadow}>
					<View style={styles.header}>
						<View style={styles.grabber} />
						<Text style={styles.sheetTitle}>实时遮罩面板</Text>
					</View>
				</DropShadow>
				<View style={[styles.content, { paddingBottom: insets.bottom + 20 }]}>
					<PrimaryButton
						text="触发交互反馈"
						onPress={() => {
							toast.info('面板按钮响应正常');
						}}
						style={styles.button}
					/>
					<LoremIpsum words={85} style={styles.sheetText} />
				</View>
			</AnimatedBottomSheet>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	scrollContent: {
		padding: 16,
		paddingBottom: 240,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
	},
	subtitle: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 4,
	},
	bodyText: {
		color: '#475569',
		fontSize: 14,
		lineHeight: 22,
		marginTop: 12,
	},
	backdrop: {
		backgroundColor: 'rgba(15, 23, 42, 0.45)',
	},
	shadow: {
		shadowRadius: 18,
		shadowColor: '#0F172A',
		shadowOpacity: 0.16,
		shadowOffset: {
			width: 0,
			height: -4,
		},
	},
	header: {
		minHeight: PixelRatio.roundToNearestPixel(HEADER_HEIGHT),
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingTop: 10,
		paddingBottom: 12,
		paddingHorizontal: 20,
		alignItems: 'center',
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	grabber: {
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
		marginBottom: 10,
	},
	sheetTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
	},
	content: {
		backgroundColor: demoTheme.colors.surface,
		paddingHorizontal: 20,
		paddingTop: 16,
	},
	button: {
		marginBottom: 14,
	},
	sheetText: {
		color: '#475569',
		fontSize: 14,
		lineHeight: 22,
	},
});

export default withNavigationItem({})(BottomSheetBackdropShadow);
