import { withNavigationItem } from 'hybrid-navigation';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';
import { FlatListPage } from '../../components/FlatListPage';
import { DemoPill, DemoSafeAreaView, DemoTopBar, demoTheme } from '../../components/DemoKit';

export function NestedScrollFlatList() {
	return (
		<DemoSafeAreaView edges={['top']}>
			<DemoTopBar title="NestedScroll + FlatList" subtitle="头部吸顶与长列表协同" />
			<NestedScrollView style={styles.coordinator} bounces>
				<NestedScrollViewHeader
					stickyHeaderHeight={56}
					onScroll={e => console.log(e.nativeEvent)}
				>
					<Image
						source={require('assets/cover.webp')}
						style={styles.image}
						resizeMode="cover"
					/>
					<View style={styles.stickyBar} collapsable={false}>
						<Text style={styles.stickyTitle}>吸顶锚点栏</Text>
						<DemoPill label="Sticky 56pt" color={demoTheme.colors.green} />
					</View>
				</NestedScrollViewHeader>
				<FlatListPage />
			</NestedScrollView>
		</DemoSafeAreaView>
	);
}

const styles = StyleSheet.create({
	coordinator: {
		backgroundColor: demoTheme.colors.background,
	},
	image: {
		height: 168,
		width: '100%',
	},
	stickyBar: {
		height: 56,
		paddingHorizontal: 16,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	stickyTitle: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '700',
	},
});

export default withNavigationItem({})(NestedScrollFlatList);
