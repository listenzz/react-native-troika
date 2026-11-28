import React from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LoremIpsum } from '../../components/LoremIpsum';
import BottomSheet from '@sdcx/bottom-sheet';
import { withNavigationItem } from 'hybrid-navigation';
import Contacts from '../../components/contacts/Contacts';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DemoPanel, DemoTopBar, demoTheme } from '../../components/DemoKit';

function BottomSheetFlashList() {
	return (
		<SafeAreaView edges={['top']} style={styles.container}>
			<DemoTopBar title="BottomSheet + FlashList" subtitle="大列表手势协同" />
			<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
				<DemoPanel>
					<Text style={styles.title}>底层页面内容</Text>
					<Text style={styles.subtitle}>
						上拉底部面板可展开完整通讯录列表，列表滚动与面板拖拽自动衔接。
					</Text>
					<LoremIpsum words={200} style={styles.bodyText} />
				</DemoPanel>
			</ScrollView>
			<BottomSheet onSlide={e => console.log(e.nativeEvent)} style={styles.bottomSheet}>
				<View style={styles.header}>
					<View style={styles.grabber} />
				</View>
				<Contacts />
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
	header: {
		height: 30,
		alignItems: 'center',
		justifyContent: 'center',
		backgroundColor: demoTheme.colors.surface,
	},
	grabber: {
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
	},
	bottomSheet: {
		position: 'absolute',
		right: 0,
		bottom: 0,
		left: 0,
		top: 84,
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		overflow: 'hidden',
		...sheetShadow,
	},
});

export default withNavigationItem({})(BottomSheetFlashList);
