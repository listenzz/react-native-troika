import React, { useCallback } from 'react';
import { type NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { type DemoItem, DemoList } from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { clearSampleVideoCache } from './videoSamples';
import type { VideoPlayerScreenProps } from './VideoPlayerScreen';

interface Item extends DemoItem {
	id: 'player' | 'hls' | 'pagerGuide' | 'offlineCache' | 'errorRecovery' | 'clearCache';
	title: string;
}

const data: Array<Item> = [
	{
		id: 'player',
		title: '点播播放器与 Reanimated 控制条',
		subtitle: '本地 MP4/MOV 与在线流切换、跟手进度拖拽、双击 ±5s、倍速、缩放与无缝全屏',
		badge: '全功能',
	},
	{
		id: 'hls',
		title: 'HLS (.m3u8) 在线流直播',
		subtitle: '验证 iOS AVPlayer 与 Android Media3 HLS 播放、缓冲进度及实时遥测',
		badge: 'HLS',
	},
	{
		id: 'pagerGuide',
		title: '静音引导页（PagerView + 圆角 .mov）',
		subtitle: '验证 Android TextureView 圆角裁切、横滑无黑边、切页自动暂停与同屏双实例',
		badge: '引导',
	},
	{
		id: 'offlineCache',
		title: '离线下载缓存播（@sdcx/file-system 协同）',
		subtitle: '原生原子下载（支持 AbortSignal 取消）后交由 @sdcx/video 本地 file:// 零缓冲播放',
		badge: '协同',
	},
	{
		id: 'errorRecovery',
		title: '异常片源与容错恢复',
		subtitle: '缺失文件、损坏 MP4 与断网地址的标准错误码上报与原位恢复',
		badge: '容错',
	},
	{
		id: 'clearCache',
		title: '清空离线视频本地缓存',
		subtitle: '删除 sdcx-video-demo 缓存目录',
		badge: '缓存',
	},
];

function VideoDemo({ navigator }: NavigationProps) {
	const toast = useToast();

	const handlePress = useCallback(
		async (item: Item) => {
			if (item.id === 'clearCache') {
				await clearSampleVideoCache();
				toast.text('已清空离线视频缓存');
				return;
			}
			if (item.id === 'pagerGuide') {
				await navigator.push('VideoPagerScreen');
				return;
			}
			if (item.id === 'offlineCache') {
				await navigator.push('VideoOfflineScreen');
				return;
			}
			if (item.id === 'errorRecovery') {
				await navigator.push('VideoErrorScreen');
				return;
			}
			const props: VideoPlayerScreenProps = {
				initialSampleId: item.id === 'hls' ? 'remoteHls' : 'localMp4',
			};
			await navigator.push('VideoPlayerScreen', props as Record<string, unknown>);
		},
		[navigator, toast],
	);

	return (
		<DemoList
			title="Video"
			subtitle="iOS AVFoundation + Android Media3 新架构原生视频组件"
			eyebrow="Media"
			sectionLabel="播放场景"
			data={data}
			onItemPress={handlePress}
		/>
	);
}

export default withNavigationItem({})(VideoDemo);
