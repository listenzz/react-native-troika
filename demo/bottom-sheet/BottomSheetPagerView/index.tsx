import React from 'react';
import { Animated, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LoremIpsum } from '../../components/LoremIpsum';
import BottomSheet from '@sdcx/bottom-sheet';
import { withNavigationItem } from 'hybrid-navigation';
import PagerView from 'react-native-pager-view';
import { ScrollViewPage } from '../../components/ScrollViewPage';
import { WebViewPage } from '../../components/WebViewPage';
import TabBar from '../../components/TabBar';
import usePagerView from '../../components/usePagerView';
import Contacts from '../../components/contacts/Contacts';
import ContactsSectionList from '../../components/contacts/ContactsSectionList';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DemoPanel, DemoTopBar, demoTheme } from '../../components/DemoKit';

const AnimatedPagerView = Animated.createAnimatedComponent<typeof PagerView>(PagerView);

const pages = ['SectionList', 'FlashList', 'ScrollView', 'WebView'];

function BottomSheetPagerView() {
	const {
		pagerRef,
		setPage,
		page,
		position,
		offset,
		isIdle,
		onPageScroll,
		onPageSelected,
		onPageScrollStateChanged,
	} = usePagerView();

	return (
		<SafeAreaView edges={['top']} style={styles.container}>
			<DemoTopBar title="BottomSheet + PagerView" subtitle="横向分页与多容器承载" />
			<ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
				<DemoPanel>
					<Text style={styles.title}>多标签底部面板</Text>
					<Text style={styles.subtitle}>
						支持左右滑动切换 SectionList、FlashList、ScrollView 与 WebView。
					</Text>
					<LoremIpsum words={180} style={styles.bodyText} />
				</DemoPanel>
			</ScrollView>
			<BottomSheet style={styles.bottomSheet}>
				<View style={styles.header}>
					<View style={styles.grabber} />
					<TabBar
						tabs={pages}
						onTabPress={setPage}
						position={position}
						offset={offset}
						page={page}
						isIdle={isIdle}
					/>
				</View>
				<AnimatedPagerView
					ref={pagerRef}
					style={styles.pager}
					overdrag={true}
					overScrollMode="always"
					onPageScroll={onPageScroll}
					onPageSelected={onPageSelected}
					onPageScrollStateChanged={onPageScrollStateChanged}
				>
					<ContactsSectionList />
					<Contacts />
					<ScrollViewPage />
					<WebViewPage url="https://wangdoc.com" />
				</AnimatedPagerView>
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
		paddingTop: 10,
		backgroundColor: demoTheme.colors.surface,
	},
	grabber: {
		alignSelf: 'center',
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
		marginBottom: 6,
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
	pager: {
		flex: 1,
	},
});

export default withNavigationItem({})(BottomSheetPagerView);
