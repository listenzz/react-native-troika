import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LoremIpsum } from '../../components/LoremIpsum';
import BottomSheet, { BottomSheetState, BottomSheetOnStateChangedEvent } from '@sdcx/bottom-sheet';
import { withNavigationItem } from 'hybrid-navigation';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from 'react-native-toast-hybrid';
import { DemoPanel, DemoPill, DemoTopBar, demoTheme } from '../../components/DemoKit';
import Button from './Button';

function BottomSheetWithoutScrollView() {
	const [bottomSheetState, setBottomSheetState] = useState<BottomSheetState>('expanded');
	const insets = useSafeAreaInsets();
	const toast = useToast();

	const onStateChanged = (e: BottomSheetOnStateChangedEvent) => {
		console.log(e.nativeEvent);
		setBottomSheetState(e.nativeEvent.state);
	};

	const stateLabel =
		bottomSheetState === 'expanded'
			? '已展开'
			: bottomSheetState === 'collapsed'
			? '已折叠'
			: '已隐藏';

	return (
		<SafeAreaView edges={['top']} style={styles.container}>
			<DemoTopBar
				title="固定内容面板"
				subtitle="Without ScrollView"
				right={<DemoPill label={stateLabel} color={demoTheme.colors.indigo} />}
			/>
			<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
				<DemoPanel>
					<Text style={styles.sectionTitle}>面板控制</Text>
					<Text style={styles.sectionDesc}>
						当底部面板处于折叠或隐藏状态时，可从此处重新唤起。
					</Text>
					<View style={styles.toolbar}>
						<Button
							text="展开面板"
							active={bottomSheetState === 'expanded'}
							onPress={() => setBottomSheetState('expanded')}
						/>
						<Button
							text="折叠"
							active={bottomSheetState === 'collapsed'}
							onPress={() => setBottomSheetState('collapsed')}
						/>
						<Button
							text="隐藏"
							active={bottomSheetState === 'hidden'}
							onPress={() => setBottomSheetState('hidden')}
						/>
					</View>
				</DemoPanel>
				<DemoPanel style={styles.articleCard}>
					<Text style={styles.sectionTitle}>背景内容区</Text>
					<LoremIpsum words={160} style={styles.articleText} />
					<LoremIpsum words={160} style={styles.articleText} />
				</DemoPanel>
			</ScrollView>

			<BottomSheet
				fitToContents
				peekHeight={200}
				state={bottomSheetState}
				onStateChanged={onStateChanged}
				style={styles.bottomSheet}
			>
				<View
					style={styles.header}
					onTouchCancel={() => console.log('touch cancel')}
					onTouchEnd={() => console.log('touch end')}
					onTouchMove={() => {
						console.log('touch move');
						toast.text('touch move');
					}}
				>
					<View style={styles.grabber} />
					<View style={styles.headerRow}>
						<Text style={styles.sheetTitle}>快速状态切换</Text>
						<View style={styles.headerActions}>
							<Button
								text="折叠"
								active={bottomSheetState === 'collapsed'}
								onPress={() => setBottomSheetState('collapsed')}
							/>
							<Button
								text="展开"
								active={bottomSheetState === 'expanded'}
								onPress={() => setBottomSheetState('expanded')}
							/>
							<Button
								text="隐藏"
								active={bottomSheetState === 'hidden'}
								onPress={() => setBottomSheetState('hidden')}
							/>
						</View>
					</View>
				</View>
				<View style={[styles.sheetBody, { paddingBottom: insets.bottom + 20 }]}>
					<LoremIpsum words={120} style={styles.sheetText} />
				</View>
			</BottomSheet>
		</SafeAreaView>
	);
}

const sheetShadow = Platform.select({
	ios: {
		shadowColor: '#0F172A',
		shadowOpacity: 0.12,
		shadowRadius: 20,
		shadowOffset: { width: 0, height: -6 },
	},
	android: {
		elevation: 10,
	},
	default: {},
});

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	scrollContent: {
		padding: 16,
		paddingBottom: 220,
	},
	sectionTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '700',
	},
	sectionDesc: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginTop: 4,
	},
	toolbar: {
		flexDirection: 'row',
		marginTop: 14,
	},
	articleCard: {
		paddingBottom: 12,
	},
	articleText: {
		color: '#475569',
		fontSize: 14,
		lineHeight: 22,
		marginTop: 10,
	},
	bottomSheet: {
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		...sheetShadow,
	},
	header: {
		paddingTop: 10,
		paddingBottom: 14,
		paddingHorizontal: 18,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.lineSoft,
	},
	grabber: {
		alignSelf: 'center',
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
		marginBottom: 12,
	},
	headerRow: {
		gap: 12,
	},
	sheetTitle: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
	},
	headerActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	sheetBody: {
		paddingHorizontal: 18,
		paddingTop: 14,
	},
	sheetText: {
		color: '#475569',
		fontSize: 14,
		lineHeight: 23,
	},
});

export default withNavigationItem({})(BottomSheetWithoutScrollView);
