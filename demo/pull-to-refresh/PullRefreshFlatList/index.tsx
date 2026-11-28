import { withNavigationItem } from 'hybrid-navigation';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { PullToRefresh } from '@sdcx/pull-to-refresh';
import { FlatListPage, useDemoFlatlistData } from '../../components/FlatListPage';
import { DemoSafeAreaView, DemoTopBar } from '../../components/DemoKit';
import { SpinnerPullToRefreshHeader } from '../PullToRefresh/SpinnerPullToRefreshHeader';

interface Props {
	safeArea?: boolean;
}

function PullRefreshFlatList({ safeArea = true }: Props) {
	const [refreshing, setRefreshing] = useState(false);
	const [loadingMore, setLoadingMore] = useState(false);
	const [noMoreData, setNoMoreData] = useState(false);
	const { flatlistData, addFlatlistRefreshItem, addFlatlistLoadMoreItem } = useDemoFlatlistData();
	const pendingAction = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clearPendingAction = () => {
		if (pendingAction.current) {
			clearTimeout(pendingAction.current);
		}
	};

	const beginRefresh = async () => {
		clearPendingAction();
		setRefreshing(true);
		pendingAction.current = setTimeout(() => {
			addFlatlistRefreshItem();
			endRefresh();
		}, 2000);
	};

	const endRefresh = () => {
		clearPendingAction();
		setRefreshing(false);
		setNoMoreData(false);
	};

	const loadMore = () => {
		setLoadingMore(true);
		pendingAction.current = setTimeout(() => {
			addFlatlistLoadMoreItem();
			endLoadMore();
		}, 3500);
	};

	const endLoadMore = () => {
		clearPendingAction();
		setLoadingMore(false);
		setNoMoreData(true);
	};

	useEffect(() => {
		beginRefresh();
		return clearPendingAction;
	}, []);

	const content = (
		<PullToRefresh
			style={styles.fill}
			header={<SpinnerPullToRefreshHeader refreshing={refreshing} onRefresh={beginRefresh} />}
			loadingMore={loadingMore}
			noMoreData={noMoreData}
			onLoadMore={loadMore}
		>
			<FlatListPage data={flatlistData} />
		</PullToRefresh>
	);

	return safeArea ? (
		<DemoSafeAreaView>
			<DemoTopBar title="PullRefresh + FlatList" subtitle="下拉刷新与上拉加载" />
			{content}
		</DemoSafeAreaView>
	) : (
		content
	);
}

const styles = StyleSheet.create({
	fill: {
		flex: 1,
	},
});

export default withNavigationItem({})(PullRefreshFlatList);
