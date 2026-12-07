import React, { useCallback } from 'react';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { DemoItem, DemoList } from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { clearSamplePdfCache } from './pdfSamples';
import type { PdfReaderScreenProps } from './PdfReaderScreen';

interface Item extends DemoItem {
	id: 'manual' | 'landscapeSheet' | 'mixedSizes' | 'pagerDual' | 'errorRecovery' | 'clearCache';
	title: string;
}

const data: Array<Item> = [
	{
		id: 'manual',
		title: '多页技术文档（完整阅读器）',
		subtitle: '在线下载缓存、页码跳转、双指缩放与横竖屏旋转保持阅读位置',
		badge: '14P',
	},
	{
		id: 'landscapeSheet',
		title: '宽幅横向折页（6x 瓦片缩放）',
		subtitle: '1100×850 密集矢量速查表，支持单页居中与深倍率清晰缩放',
		badge: '横幅',
	},
	{
		id: 'mixedSizes',
		title: '混合尺寸与 90° 旋转页',
		subtitle: '竖版、超宽横幅与旋转页面混排，零白边与零占位抖动',
		badge: '混排',
	},
	{
		id: 'pagerDual',
		title: 'PagerView 双实例并列',
		subtitle: '多实例独立事件上报，验证放大态拖拽与横向翻页手势仲裁',
		badge: '双实例',
	},
	{
		id: 'errorRecovery',
		title: '异常路径与容错恢复',
		subtitle: '缺失路径与损坏 PDF 触发 onError 回调并安全恢复加载',
		badge: '容错',
	},
	{
		id: 'clearCache',
		title: '清空在线 PDF 本地缓存',
		subtitle: '删除缓存目录，下次进入重新演示网络下载进度',
		badge: '缓存',
	},
];

function PdfViewerDemo({ navigator }: NavigationProps) {
	const toast = useToast();

	const handlePress = useCallback(
		async (item: Item) => {
			if (item.id === 'clearCache') {
				await clearSamplePdfCache();
				toast.text('已清空在线 PDF 本地缓存');
				return;
			}
			if (item.id === 'pagerDual') {
				await navigator.push('PdfPagerScreen');
				return;
			}
			let props: PdfReaderScreenProps;
			if (item.id === 'manual') {
				props = {
					sampleId: 'tracemonkey',
					alternateSampleId: 'usConstitution',
					maxZoom: 5,
					pageSpacing: 8,
				};
			} else if (item.id === 'landscapeSheet') {
				props = {
					sampleId: 'ggplot2',
					alternateSampleId: 'tidyr',
					initialSinglePage: true,
					maxZoom: 6,
					pageSpacing: 0,
				};
			} else if (item.id === 'mixedSizes') {
				props = {
					sampleId: 'mixedSizes',
					alternateSampleId: 'rotation',
					maxZoom: 5,
					pageSpacing: 10,
				};
			} else {
				props = {
					sampleId: 'usConstitution',
					errorDemo: true,
				};
			}
			await navigator.push('PdfReaderScreen', props as Record<string, unknown>);
		},
		[navigator, toast],
	);

	return (
		<DemoList
			title="PdfViewer"
			subtitle="iOS PDFKit + Android 瓦片 PdfRenderer 新架构原生阅读器"
			eyebrow="Media"
			sectionLabel="阅读场景"
			data={data}
			onItemPress={handlePress}
		/>
	);
}

export default withNavigationItem({})(PdfViewerDemo);
