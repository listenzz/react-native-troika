import { withNavigationItem } from 'hybrid-navigation';
import React from 'react';
import { Animated, Image, StyleSheet } from 'react-native';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import PagerView from 'react-native-pager-view';
import TabBar from '../../components/TabBar';
import usePagerView from '../../components/usePagerView';
import PullRefreshScrollView from '../PullRefreshScrollView';
import PullRefreshWebView from '../PullRefreshWebView';
import { Twitter, TwitterFlatList } from '../../components/twitter';
import { DemoSafeAreaView, DemoTopBar, demoTheme } from '../../components/DemoKit';

const AnimatedPagerView = Animated.createAnimatedComponent<typeof PagerView>(PagerView);

const pages = ['FlatList', 'FlashList', 'ScrollView', 'WebView'];

export function PullRefreshPagerViewNestedScroll() {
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
		<DemoSafeAreaView edges={['top']}>
			<DemoTopBar title="吸顶分页联动刷新" subtitle="NestedScroll + PagerView" />
			<NestedScrollView style={styles.coordinator}>
				<NestedScrollViewHeader stickyHeaderBeginIndex={1}>
					<Image
						source={require('assets/cover.jpg')}
						style={styles.image}
						resizeMode="cover"
					/>
					<TabBar
						tabs={pages}
						onTabPress={setPage}
						position={position}
						offset={offset}
						page={page}
						isIdle={isIdle}
					/>
				</NestedScrollViewHeader>
				<AnimatedPagerView
					ref={pagerRef}
					style={styles.pager}
					overdrag={true}
					overScrollMode="always"
					onPageScroll={onPageScroll}
					onPageSelected={onPageSelected}
					onPageScrollStateChanged={onPageScrollStateChanged}
				>
					<TwitterFlatList />
					<Twitter />
					<PullRefreshScrollView safeArea={false} />
					<PullRefreshWebView safeArea={false} />
				</AnimatedPagerView>
			</NestedScrollView>
		</DemoSafeAreaView>
	);
}

const styles = StyleSheet.create({
	coordinator: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	image: {
		height: 160,
		width: '100%',
	},
	pager: {
		height: '100%',
	},
});

export default withNavigationItem({})(PullRefreshPagerViewNestedScroll);
