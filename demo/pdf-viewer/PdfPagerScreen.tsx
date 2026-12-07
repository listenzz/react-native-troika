import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import PagerView from '@sdcx/pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PdfViewer } from '@sdcx/pdf-viewer';
import { DemoIcon } from '../components/DemoIcons';
import { demoTheme } from '../components/demoTheme';
import { ONLINE_PDF_SAMPLES, downloadSamplePdf } from './pdfSamples';

interface PaneStatus {
	source?: string;
	page: number;
	pageCount: number;
	scale: number;
	error?: string;
}

const TABS = [
	{ key: 'left', label: '宽幅速查表 (tidyr)', sample: ONLINE_PDF_SAMPLES.tidyr },
	{ key: 'right', label: '长文档 (19页)', sample: ONLINE_PDF_SAMPLES.usConstitution },
] as const;

function PdfPagerScreen() {
	const navigator = useNavigator();
	const insets = useSafeAreaInsets();
	const pagerRef = useRef<PagerView>(null);
	const [activeTab, setActiveTab] = useState(0);

	const [panes, setPanes] = useState<[PaneStatus, PaneStatus]>([
		{ page: 0, pageCount: 0, scale: 1 },
		{ page: 0, pageCount: 0, scale: 1 },
	]);

	useEffect(() => {
		let cancelled = false;
		TABS.forEach((tab, index) => {
			downloadSamplePdf(tab.sample)
				.then(uri => {
					if (cancelled) return;
					setPanes(prev => {
						const next: [PaneStatus, PaneStatus] = [{ ...prev[0] }, { ...prev[1] }];
						next[index].source = uri;
						return next;
					});
				})
				.catch(e => {
					if (cancelled) return;
					setPanes(prev => {
						const next: [PaneStatus, PaneStatus] = [{ ...prev[0] }, { ...prev[1] }];
						next[index].error = e instanceof Error ? e.message : String(e);
						return next;
					});
				});
		});
		return () => {
			cancelled = true;
		};
	}, []);

	const updatePane = useCallback((index: 0 | 1, patch: Partial<PaneStatus>) => {
		setPanes(prev => {
			const next: [PaneStatus, PaneStatus] = [{ ...prev[0] }, { ...prev[1] }];
			next[index] = { ...next[index], ...patch };
			return next;
		});
	}, []);

	const selectTab = (index: number) => {
		setActiveTab(index);
		pagerRef.current?.setPage(index);
	};

	const activePane = panes[activeTab];

	return (
		<View testID="pdf-pager-root" style={styles.root}>
			<View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
				<Pressable
					testID="pdf-pager-back"
					onPress={() => navigator.pop()}
					style={({ pressed }) => [styles.circleBtn, pressed && styles.pressed]}>
					<DemoIcon name="chevron-left" size={20} color={demoTheme.colors.text} />
				</Pressable>
				<View style={styles.titleBlock}>
					<Text style={styles.title}>PagerView 双实例并列</Text>
					<Text style={styles.subtitle}>
						{activePane.pageCount > 0
							? `当前页签：第 ${activePane.page + 1}/${activePane.pageCount} 页 · ${activePane.scale.toFixed(2)}x`
							: '并行加载双实例中...'}
					</Text>
				</View>
			</View>

			<View style={styles.tabRow}>
				{TABS.map((tab, idx) => {
					const selected = activeTab === idx;
					const status = panes[idx];
					return (
						<Pressable
							key={tab.key}
							testID={`pdf-pager-tab-${idx}`}
							onPress={() => selectTab(idx)}
							style={[styles.tabItem, selected && styles.tabItemActive]}>
							<Text style={[styles.tabText, selected && styles.tabTextActive]}>
								{tab.label}
								{status.pageCount > 0 ? ` (${status.page + 1}/${status.pageCount})` : ''}
							</Text>
						</Pressable>
					);
				})}
			</View>

			<PagerView
				ref={pagerRef}
				style={styles.pager}
				initialPage={0}
				onPageSelected={(e: { nativeEvent: { position: number } }) =>
					setActiveTab(e.nativeEvent.position)
				}>
				{([0, 1] as const).map(idx => {
					const pane = panes[idx];
					return (
						<View key={TABS[idx].key} style={styles.pane}>
							{pane.source && !pane.error ? (
								<PdfViewer
									testID={`pdf-pager-viewer-${idx}`}
									style={styles.viewer}
									source={pane.source}
									pageSpacing={8}
									maxZoom={5}
									onLoadComplete={ev => updatePane(idx, { pageCount: ev.pageCount, error: undefined })}
									onPageChange={ev =>
										updatePane(idx, { page: ev.page, pageCount: ev.pageCount })
									}
									onScaleChange={ev => updatePane(idx, { scale: ev.scale })}
									onError={ev => updatePane(idx, { error: `${ev.code}: ${ev.message}` })}
								/>
							) : (
								<View style={styles.loadingBox}>
									{pane.error ? (
										<Text style={styles.errorText}>{pane.error}</Text>
									) : (
										<>
											<ActivityIndicator color={demoTheme.colors.brand} />
											<Text style={styles.loadingText}>正在下载 {TABS[idx].label}...</Text>
										</>
									)}
								</View>
							)}
						</View>
					);
				})}
			</PagerView>
		</View>
	);
}

export default withNavigationItem({
	statusBarStyle: 'dark-content',
})(PdfPagerScreen);

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#E9ECEF',
	},
	topBar: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 14,
		paddingBottom: 10,
		backgroundColor: demoTheme.colors.surface,
		gap: 10,
	},
	circleBtn: {
		width: 36,
		height: 36,
		borderRadius: 18,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	titleBlock: {
		flex: 1,
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '600',
	},
	subtitle: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
		fontVariant: ['tabular-nums'],
	},
	tabRow: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
		paddingHorizontal: 12,
		paddingBottom: 10,
		gap: 8,
	},
	tabItem: {
		flex: 1,
		height: 34,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 8,
	},
	tabItemActive: {
		backgroundColor: demoTheme.colors.text,
	},
	tabText: {
		color: demoTheme.colors.text,
		fontSize: 12.5,
		fontWeight: '600',
	},
	tabTextActive: {
		color: '#FFFFFF',
	},
	pager: {
		flex: 1,
	},
	pane: {
		flex: 1,
	},
	viewer: {
		flex: 1,
		backgroundColor: '#E9ECEF',
	},
	loadingBox: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 10,
	},
	loadingText: {
		color: demoTheme.colors.muted,
		fontSize: 13,
	},
	errorText: {
		color: demoTheme.colors.rose,
		fontSize: 13,
		paddingHorizontal: 24,
		textAlign: 'center',
	},
	pressed: {
		opacity: 0.72,
	},
});
