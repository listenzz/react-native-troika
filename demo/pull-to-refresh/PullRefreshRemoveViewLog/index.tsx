import { withNavigationItem } from 'hybrid-navigation';
import React, { useRef, useState } from 'react';
import { PullToRefresh } from '@sdcx/pull-to-refresh';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DemoPill, DemoSafeAreaView, DemoTopBar, demoTheme, demoTint } from '../../components/DemoKit';

function PullRefreshRemoveViewLog() {
	const [enableRefresh, setEnableRefresh] = useState(true);
	const [enableLoadMore, setEnableLoadMore] = useState(true);
	const [contentVersion, setContentVersion] = useState(1);
	const [refreshing, setRefreshing] = useState(false);
	const [loadingMore, setLoadingMore] = useState(false);

	const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const loadMoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clearRefreshTimer = () => {
		if (refreshTimer.current) {
			clearTimeout(refreshTimer.current);
			refreshTimer.current = null;
		}
	};

	const clearLoadMoreTimer = () => {
		if (loadMoreTimer.current) {
			clearTimeout(loadMoreTimer.current);
			loadMoreTimer.current = null;
		}
	};

	const beginRefresh = () => {
		setRefreshing(true);
		clearRefreshTimer();
		refreshTimer.current = setTimeout(() => {
			setRefreshing(false);
			refreshTimer.current = null;
		}, 1200);
	};

	const beginLoadMore = () => {
		setLoadingMore(true);
		clearLoadMoreTimer();
		loadMoreTimer.current = setTimeout(() => {
			setLoadingMore(false);
			loadMoreTimer.current = null;
		}, 1200);
	};

	return (
		<DemoSafeAreaView style={styles.container}>
			<DemoTopBar title="RemoveView 诊断" subtitle="PullToRefresh Lifecycle" />
			<View style={styles.toolbar}>
				<ActionButton
					text={enableRefresh ? '移除 Header' : '添加 Header'}
					active={enableRefresh}
					onPress={() => {
						setEnableRefresh(value => !value);
						setRefreshing(false);
						clearRefreshTimer();
					}}
				/>
				<ActionButton
					text={enableLoadMore ? '移除 Footer' : '添加 Footer'}
					active={enableLoadMore}
					onPress={() => {
						setEnableLoadMore(value => !value);
						setLoadingMore(false);
						clearLoadMoreTimer();
					}}
				/>
				<ActionButton
					text="替换 Content"
					primary
					onPress={() => setContentVersion(value => value + 1)}
				/>
			</View>

			<PullToRefresh
				style={styles.pull}
				onRefresh={enableRefresh ? beginRefresh : undefined}
				refreshing={enableRefresh ? refreshing : false}
				onLoadMore={enableLoadMore ? beginLoadMore : undefined}
				loadingMore={enableLoadMore ? loadingMore : false}
			>
				<View key={`content-${contentVersion}`} style={styles.content}>
					<View style={styles.headerRow}>
						<Text style={styles.title}>Content #{contentVersion}</Text>
						<DemoPill
							label={`Header ${enableRefresh ? 'ON' : 'OFF'} · Footer ${
								enableLoadMore ? 'ON' : 'OFF'
							}`}
							color={demoTheme.colors.amber}
						/>
					</View>
					<Text style={styles.desc}>
						点击上方按钮动态挂载或卸载子节点，观察 Android Logcat 中 PullToRefresh 的
						removeViewAt 日志。
					</Text>
					<View style={styles.tipBox}>
						<Text style={styles.tipLabel}>Logcat 建议过滤关键字</Text>
						<Text style={styles.tipCode}>PullToRefresh | SurfaceMountingManager</Text>
					</View>
				</View>
			</PullToRefresh>
		</DemoSafeAreaView>
	);
}

function ActionButton({
	text,
	active = false,
	primary = false,
	onPress,
}: {
	text: string;
	active?: boolean;
	primary?: boolean;
	onPress?: () => void;
}) {
	return (
		<Pressable
			style={({ pressed }) => [
				styles.button,
				active && styles.buttonActive,
				primary && styles.buttonPrimary,
				pressed && styles.pressed,
			]}
			onPress={onPress}
		>
			<Text
				style={[
					styles.buttonText,
					active && styles.buttonTextActive,
					primary && styles.buttonTextPrimary,
				]}
			>
				{text}
			</Text>
		</Pressable>
	);
}

export default withNavigationItem({})(PullRefreshRemoveViewLog);

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	toolbar: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		paddingHorizontal: 16,
		paddingTop: 14,
		paddingBottom: 6,
		gap: 8,
	},
	button: {
		height: 36,
		paddingHorizontal: 14,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		alignItems: 'center',
		justifyContent: 'center',
	},
	buttonActive: {
		backgroundColor: demoTint(demoTheme.colors.indigo, '14'),
		borderColor: demoTint(demoTheme.colors.indigo, '30'),
	},
	buttonPrimary: {
		backgroundColor: demoTheme.colors.indigo,
		borderColor: demoTheme.colors.indigo,
	},
	pressed: {
		opacity: 0.8,
	},
	buttonText: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		fontWeight: '700',
	},
	buttonTextActive: {
		color: demoTheme.colors.indigo,
	},
	buttonTextPrimary: {
		color: '#FFFFFF',
	},
	pull: {
		flex: 1,
	},
	content: {
		flex: 1,
		backgroundColor: demoTheme.colors.surface,
		margin: 16,
		borderRadius: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		padding: 20,
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 14,
		gap: 8,
	},
	title: {
		fontSize: 18,
		fontWeight: '800',
		color: demoTheme.colors.text,
	},
	desc: {
		color: demoTheme.colors.muted,
		fontSize: 14,
		lineHeight: 22,
	},
	tipBox: {
		marginTop: 18,
		padding: 14,
		borderRadius: 14,
		backgroundColor: demoTheme.colors.background,
	},
	tipLabel: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		fontWeight: '600',
	},
	tipCode: {
		color: demoTheme.colors.text,
		fontSize: 13,
		fontWeight: '700',
		marginTop: 4,
	},
});
