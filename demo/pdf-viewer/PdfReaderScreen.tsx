import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	ActivityIndicator,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { type NavigationItem, useNavigator, withNavigationItem } from 'hybrid-navigation';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
	PdfViewer,
	type PdfErrorEvent,
	type PdfLoadCompleteEvent,
	type PdfPageChangeEvent,
	type PdfScaleChangeEvent,
	type PdfViewerRef,
} from '@sdcx/pdf-viewer';
import { DemoIcon } from '../components/DemoIcons';
import { demoTheme } from '../components/demoTheme';
import {
	ONLINE_PDF_SAMPLES,
	createCorruptPdfFile,
	downloadSamplePdf,
	findCachedSamplePdf,
	type SampleId,
} from './pdfSamples';

export interface PdfReaderScreenProps {
	sampleId?: SampleId;
	alternateSampleId?: SampleId;
	initialSinglePage?: boolean;
	maxZoom?: number;
	pageSpacing?: number;
	errorDemo?: boolean;
}

function PdfReaderScreen({
	sampleId = 'tracemonkey',
	alternateSampleId,
	initialSinglePage = false,
	maxZoom = 5,
	pageSpacing = 8,
	errorDemo = false,
}: PdfReaderScreenProps) {
	const navigator = useNavigator();
	const insets = useSafeAreaInsets();
	const frame = useSafeAreaFrame();
	const viewerRef = useRef<PdfViewerRef>(null);
	const loadSeqRef = useRef(0);
	const mountedRef = useRef(true);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			loadSeqRef.current += 1;
		};
	}, []);

	const [activeSampleId, setActiveSampleId] = useState<SampleId>(sampleId);
	const [singlePage, setSinglePage] = useState(initialSinglePage);
	const [landscape, setLandscape] = useState(false);

	const [localSource, setLocalSource] = useState<string | undefined>(undefined);
	const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
	const [downloading, setDownloading] = useState(false);
	const [errorState, setErrorState] = useState<{ code: string; message: string } | null>(null);

	const [currentPage, setCurrentPage] = useState(0);
	const [pageCount, setPageCount] = useState(0);
	const [firstPageSize, setFirstPageSize] = useState<{ width: number; height: number } | null>(null);
	const [scale, setScale] = useState(1);

	const activeSample = ONLINE_PDF_SAMPLES[activeSampleId];
	const isViewportLandscape = frame.width > frame.height;
	const showLandscapeChrome = landscape || isViewportLandscape;

	const loadOnlineSample = useCallback(async (id: SampleId) => {
		const seq = ++loadSeqRef.current;
		const target = ONLINE_PDF_SAMPLES[id];
		setErrorState(null);
		setPageCount(0);
		setCurrentPage(0);
		setScale(1);
		setFirstPageSize(null);

		const cached = await findCachedSamplePdf(target);
		if (!mountedRef.current || seq !== loadSeqRef.current) return;
		if (cached) {
			setDownloading(false);
			setDownloadProgress(1);
			setLocalSource(cached);
			return;
		}

		setDownloading(true);
		setDownloadProgress(null);
		try {
			const uri = await downloadSamplePdf(target, p => {
				if (mountedRef.current && seq === loadSeqRef.current) {
					setDownloadProgress(p);
				}
			});
			if (!mountedRef.current || seq !== loadSeqRef.current) return;
			setLocalSource(uri);
		} catch (e: unknown) {
			if (!mountedRef.current || seq !== loadSeqRef.current) return;
			const msg = e instanceof Error ? e.message : String(e);
			setErrorState({ code: 'DOWNLOAD_FAILED', message: msg });
			setLocalSource(undefined);
		} finally {
			if (mountedRef.current && seq === loadSeqRef.current) {
				setDownloading(false);
			}
		}
	}, []);

	useEffect(() => {
		if (errorDemo) {
			loadSeqRef.current += 1;
			setDownloading(false);
			setLocalSource('file:///non-existent/sdcx-missing-file.pdf');
			return;
		}
		loadOnlineSample(activeSampleId);
	}, [activeSampleId, errorDemo, loadOnlineSample]);

	const handleBack = useCallback(() => {
		if (Platform.OS === 'android' && showLandscapeChrome) {
			const options: NavigationItem = {
				orientation: 'portrait',
				statusBarHidden: false,
				animatedTransition: false,
			};
			navigator.updateOptions(options);
		}
		navigator.pop();
	}, [navigator, showLandscapeChrome]);

	// Restore portrait orientation on Android if popped via system back gesture.
	// On iOS, HBDViewController.viewWillAppear on the previous screen automatically
	// restores orientation/statusBar; calling updateOptions concurrently with pop()
	// collides with UIWindowScene geometry update and clips the transitioning view.
	useEffect(() => {
		if (Platform.OS !== 'android') {
			return;
		}
		return () => {
			navigator.updateOptions({
				orientation: 'portrait',
				statusBarHidden: false,
			});
		};
	}, [navigator]);

	const toggleOrientation = useCallback(() => {
		const nextLandscape = !showLandscapeChrome;
		setLandscape(nextLandscape);
		navigator.updateOptions({
			orientation: nextLandscape ? 'landscape' : 'portrait',
			statusBarHidden: nextLandscape,
		});
	}, [navigator, showLandscapeChrome]);

	const handleLoadComplete = useCallback((event: PdfLoadCompleteEvent) => {
		setErrorState(null);
		setPageCount(event.pageCount);
		setFirstPageSize({
			width: Math.round(event.pageWidth),
			height: Math.round(event.pageHeight),
		});
	}, []);

	const handlePageChange = useCallback((event: PdfPageChangeEvent) => {
		setCurrentPage(event.page);
		setPageCount(event.pageCount);
	}, []);

	const handleScaleChange = useCallback((event: PdfScaleChangeEvent) => {
		setScale(event.scale);
	}, []);

	const handleError = useCallback((event: PdfErrorEvent) => {
		setErrorState(event);
	}, []);

	const handleTriggerCorruptFile = useCallback(async () => {
		const seq = ++loadSeqRef.current;
		setDownloading(false);
		const uri = await createCorruptPdfFile();
		if (!mountedRef.current || seq !== loadSeqRef.current) return;
		if (uri !== localSource) {
			setErrorState(null);
			setLocalSource(uri);
		}
	}, [localSource]);

	const handleTriggerMissingFile = useCallback(() => {
		loadSeqRef.current += 1;
		setDownloading(false);
		const missingUri = 'file:///non-existent/sdcx-missing-file.pdf';
		if (missingUri !== localSource) {
			setErrorState(null);
			setLocalSource(missingUri);
		}
	}, [localSource]);

	const handleRecoverValidPdf = useCallback(() => {
		loadOnlineSample(activeSampleId);
	}, [activeSampleId, loadOnlineSample]);

	const horizontalSafeInset = useMemo(
		() => (showLandscapeChrome ? Math.max(insets.left, insets.right) : 0),
		[insets.left, insets.right, showLandscapeChrome],
	);

	const progressFillStyle = useMemo(
		() => ({
			width: (downloadProgress !== null
				? `${Math.max(6, Math.round(downloadProgress * 100))}%`
				: '35%') as `${number}%`,
		}),
		[downloadProgress],
	);

	const progressPercent =
		downloadProgress !== null ? `${Math.round(downloadProgress * 100)}%` : '连接中...';

	return (
		<View
			testID="pdf-reader-root"
			style={[
				styles.root,
				showLandscapeChrome && { paddingHorizontal: horizontalSafeInset },
			]}>
			{!showLandscapeChrome && (
				<View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
					<Pressable
						testID="pdf-reader-back"
						onPress={handleBack}
						style={({ pressed }) => [styles.circleBtn, pressed && styles.pressed]}>
						<DemoIcon name="chevron-left" size={20} color={demoTheme.colors.text} />
					</Pressable>
					<View style={styles.titleBlock}>
						<Text numberOfLines={1} style={styles.title}>
							{errorDemo ? '异常路径与容错恢复' : activeSample.title}
						</Text>
						<Text numberOfLines={1} style={styles.subtitle}>
							{pageCount > 0
								? `第 ${currentPage + 1} / ${pageCount} 页 · ${scale.toFixed(2)}x${
										firstPageSize ? ` · ${firstPageSize.width}×${firstPageSize.height}pt` : ''
								  }`
								: downloading
								? `正在下载在线 PDF（${progressPercent}）`
								: errorState
								? `错误：${errorState.code}`
								: '准备加载...'}
						</Text>
					</View>
					<Pressable
						testID="pdf-reader-rotate"
						onPress={toggleOrientation}
						style={({ pressed }) => [styles.pillBtn, pressed && styles.pressed]}>
						<Text style={styles.pillBtnText}>横屏</Text>
					</Pressable>
				</View>
			)}

			<View style={styles.viewerHost}>
				{localSource && (
					<PdfViewer
						ref={viewerRef}
						testID="pdf-viewer-native"
						style={styles.viewer}
						source={localSource}
						pageSpacing={pageSpacing}
						minZoom={1}
						maxZoom={maxZoom}
						singlePage={singlePage}
						showsVerticalScrollIndicator
						onLoadComplete={handleLoadComplete}
						onPageChange={handlePageChange}
						onScaleChange={handleScaleChange}
						onError={handleError}
					/>
				)}

				{downloading && (
					<View style={styles.overlayState}>
						<ActivityIndicator size="large" color={demoTheme.colors.brand} />
						<Text style={styles.overlayTitle}>正在从网络获取 PDF</Text>
						<Text style={styles.overlayDesc}>{progressPercent}</Text>
						<View style={styles.progressTrack}>
							<View style={[styles.progressFill, progressFillStyle]} />
						</View>
					</View>
				)}

				{!downloading && errorState && (
					<View testID="pdf-error-overlay" style={styles.overlayState}>
						<Text style={styles.errorBadge}>{errorState.code}</Text>
						<Text style={styles.overlayTitle}>PDF 加载失败</Text>
						<Text style={styles.overlayDesc}>{errorState.message}</Text>
						<Pressable
							testID="pdf-error-recover"
							onPress={handleRecoverValidPdf}
							style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
							<Text style={styles.primaryBtnText}>加载有效在线 PDF</Text>
						</Pressable>
					</View>
				)}
			</View>

			{showLandscapeChrome && (
				<View
					pointerEvents="box-none"
					style={[
						styles.landscapeOverlay,
						{
							top: Math.max(16, insets.top + 8),
							left: Math.max(20, horizontalSafeInset + 12),
							right: Math.max(20, horizontalSafeInset + 12),
						},
					]}>
					<Pressable
						testID="pdf-landscape-back"
						onPress={handleBack}
						style={({ pressed }) => [styles.darkPillBtn, pressed && styles.pressed]}>
						<DemoIcon name="chevron-left" size={18} color="#FFFFFF" />
					</Pressable>
					<View style={styles.landscapeStatusPill}>
						<Text style={styles.landscapeStatusText}>
							{pageCount > 0 ? `${currentPage + 1} / ${pageCount} · ${scale.toFixed(2)}x` : '...'}
						</Text>
					</View>
					<Pressable
						testID="pdf-landscape-rotate"
						onPress={toggleOrientation}
						style={({ pressed }) => [styles.darkPillBtn, pressed && styles.pressed]}>
						<Text style={styles.darkPillBtnText}>竖屏</Text>
					</Pressable>
				</View>
			)}

			{!showLandscapeChrome && (
				<View style={[styles.toolbar, { paddingBottom: Math.max(12, insets.bottom + 8) }]}>
					{errorDemo ? (
						<View style={styles.toolbarRow}>
							<Pressable
								testID="pdf-test-missing"
								onPress={handleTriggerMissingFile}
								style={({ pressed }) => [styles.actionChip, pressed && styles.pressed]}>
								<Text style={styles.actionChipText}>缺失路径</Text>
							</Pressable>
							<Pressable
								testID="pdf-test-corrupt"
								onPress={handleTriggerCorruptFile}
								style={({ pressed }) => [styles.actionChip, pressed && styles.pressed]}>
								<Text style={styles.actionChipText}>损坏文件</Text>
							</Pressable>
							<Pressable
								testID="pdf-test-valid"
								onPress={handleRecoverValidPdf}
								style={({ pressed }) => [styles.actionChipActive, pressed && styles.pressed]}>
								<Text style={styles.actionChipActiveText}>恢复有效 PDF</Text>
							</Pressable>
						</View>
					) : (
						<>
							<View style={styles.toolbarRow}>
								<Pressable
									testID="pdf-btn-first"
									disabled={pageCount <= 1}
									onPress={() => viewerRef.current?.scrollToPage(0, true)}
									style={({ pressed }) => [
										styles.actionChip,
										pageCount <= 1 && styles.disabled,
										pressed && styles.pressed,
									]}>
									<Text style={styles.actionChipText}>首页</Text>
								</Pressable>
								<Pressable
									testID="pdf-btn-prev"
									disabled={currentPage <= 0}
									onPress={() => viewerRef.current?.scrollToPage(Math.max(0, currentPage - 1), true)}
									style={({ pressed }) => [
										styles.actionChip,
										currentPage <= 0 && styles.disabled,
										pressed && styles.pressed,
									]}>
									<Text style={styles.actionChipText}>上一页</Text>
								</Pressable>
								<Pressable
									testID="pdf-btn-next"
									disabled={pageCount <= 0 || currentPage >= pageCount - 1}
									onPress={() =>
										viewerRef.current?.scrollToPage(
											Math.min(pageCount - 1, currentPage + 1),
											true,
										)
									}
									style={({ pressed }) => [
										styles.actionChip,
										(pageCount <= 0 || currentPage >= pageCount - 1) && styles.disabled,
										pressed && styles.pressed,
									]}>
									<Text style={styles.actionChipText}>下一页</Text>
								</Pressable>
								<Pressable
									testID="pdf-btn-last"
									disabled={pageCount <= 1}
									onPress={() => viewerRef.current?.scrollToPage(pageCount - 1, true)}
									style={({ pressed }) => [
										styles.actionChip,
										pageCount <= 1 && styles.disabled,
										pressed && styles.pressed,
									]}>
									<Text style={styles.actionChipText}>尾页</Text>
								</Pressable>
							</View>
							<View style={styles.toolbarRow}>
								<Pressable
									testID="pdf-btn-zoom-2x"
									onPress={() => viewerRef.current?.setZoom(2.5, true)}
									style={({ pressed }) => [styles.actionChip, pressed && styles.pressed]}>
									<Text style={styles.actionChipText}>2.5x</Text>
								</Pressable>
								<Pressable
									testID="pdf-btn-zoom-reset"
									onPress={() => viewerRef.current?.resetZoom(true)}
									style={({ pressed }) => [styles.actionChip, pressed && styles.pressed]}>
									<Text style={styles.actionChipText}>复位缩放</Text>
								</Pressable>
								<Pressable
									testID="pdf-btn-toggle-mode"
									onPress={() => setSinglePage(v => !v)}
									style={({ pressed }) => [
										singlePage ? styles.actionChipActive : styles.actionChip,
										pressed && styles.pressed,
									]}>
									<Text style={singlePage ? styles.actionChipActiveText : styles.actionChipText}>
										{singlePage ? '单页模式' : '连续模式'}
									</Text>
								</Pressable>
								{alternateSampleId && (
									<Pressable
										testID="pdf-btn-switch-doc"
										onPress={() =>
											setActiveSampleId(curr =>
												curr === sampleId ? alternateSampleId : sampleId,
											)
										}
										style={({ pressed }) => [styles.actionChip, pressed && styles.pressed]}>
										<Text style={styles.actionChipText}>切换样本</Text>
									</Pressable>
								)}
							</View>
						</>
					)}
				</View>
			)}
		</View>
	);
}

export default withNavigationItem({
	statusBarStyle: 'dark-content',
})(PdfReaderScreen);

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
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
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
		minWidth: 0,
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
	pillBtn: {
		height: 34,
		paddingHorizontal: 12,
		borderRadius: 17,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pillBtnText: {
		color: demoTheme.colors.brand,
		fontSize: 13,
		fontWeight: '600',
	},
	viewerHost: {
		flex: 1,
		position: 'relative',
		overflow: 'hidden',
	},
	viewer: {
		flex: 1,
		backgroundColor: '#E9ECEF',
	},
	overlayState: {
		...StyleSheet.absoluteFill,
		backgroundColor: '#F7F7F5EE',
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 28,
		gap: 10,
	},
	overlayTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		fontWeight: '600',
		marginTop: 4,
	},
	overlayDesc: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		textAlign: 'center',
		lineHeight: 19,
	},
	progressTrack: {
		width: 210,
		height: 5,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.line,
		overflow: 'hidden',
		marginTop: 4,
	},
	progressFill: {
		height: '100%',
		borderRadius: 999,
		backgroundColor: demoTheme.colors.brand,
	},
	errorBadge: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: '#FEE2E2',
		color: demoTheme.colors.rose,
		fontSize: 12,
		fontWeight: '700',
		overflow: 'hidden',
	},
	primaryBtn: {
		marginTop: 8,
		paddingHorizontal: 18,
		paddingVertical: 10,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.text,
	},
	primaryBtnText: {
		color: '#FFFFFF',
		fontSize: 14,
		fontWeight: '600',
	},
	landscapeOverlay: {
		position: 'absolute',
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	darkPillBtn: {
		minWidth: 44,
		height: 34,
		paddingHorizontal: 12,
		borderRadius: 17,
		backgroundColor: 'rgba(24, 24, 27, 0.78)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	darkPillBtnText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	landscapeStatusPill: {
		paddingHorizontal: 12,
		height: 30,
		borderRadius: 15,
		backgroundColor: 'rgba(24, 24, 27, 0.65)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	landscapeStatusText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	toolbar: {
		paddingHorizontal: 12,
		paddingTop: 10,
		backgroundColor: demoTheme.colors.surface,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
		gap: 8,
	},
	toolbarRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	actionChip: {
		flex: 1,
		height: 34,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 6,
	},
	actionChipText: {
		color: demoTheme.colors.text,
		fontSize: 12.5,
		fontWeight: '600',
	},
	actionChipActive: {
		flex: 1,
		height: 34,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.text,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 6,
	},
	actionChipActiveText: {
		color: '#FFFFFF',
		fontSize: 12.5,
		fontWeight: '600',
	},
	disabled: {
		opacity: 0.4,
	},
	pressed: {
		opacity: 0.72,
	},
});
