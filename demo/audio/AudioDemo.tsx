import React, { useCallback } from 'react';
import { type NavigationProps, withNavigationItem } from 'hybrid-navigation';
import Audio from '@sdcx/audio';
import { type DemoItem, DemoList } from '../components/DemoKit';
import { useToast } from '../overlay/Toast';

interface Item extends DemoItem {
	id: 'player' | 'recorder' | 'sfx' | 'session' | 'clearCache';
	title: string;
}

const data: Array<Item> = [
	{
		id: 'player',
		title: '音轨播放器与锁屏播控',
		subtitle: '本地 M4A / 在线流热切换、Reanimated 跟手进度条、倍速保调与 Now Playing 远程指令',
		badge: '播放',
	},
	{
		id: 'recorder',
		title: '语音消息录音与实时波形',
		subtitle: 'M4A (AAC) / WAV (16kHz PCM)、60fps 分贝波形柱、暂停恢复、听筒切换与系统分享',
		badge: '录音',
	},
	{
		id: 'sfx',
		title: '低延迟短音效池（SoundEffect）',
		subtitle: '同步触发零 Promise 延迟、多音叠加与倍速变调，验证与背景音轨并行不打断音乐',
		badge: '音效',
	},
	{
		id: 'session',
		title: '会话治理、路由监测与错误码自检',
		subtitle: '实时输出路由、doNotMix/duck/mix 策略、听筒切换、双实例并发与异常边界测试',
		badge: '治理',
	},
	{
		id: 'clearCache',
		title: '清空临时录音缓存',
		subtitle: '清理缓存目录 sdcx_audio 下的历史临时录音文件',
		badge: '清理',
	},
];

function AudioDemo({ navigator }: NavigationProps) {
	const toast = useToast();

	const handlePress = useCallback(
		async (item: Item) => {
			if (item.id === 'clearCache') {
				await Audio.clearTempRecordings();
				toast.text('已清空临时录音缓存');
				return;
			}
			if (item.id === 'player') {
				await navigator.push('AudioPlayerScreen');
				return;
			}
			if (item.id === 'recorder') {
				await navigator.push('AudioRecorderScreen');
				return;
			}
			if (item.id === 'sfx') {
				await navigator.push('SoundEffectScreen');
				return;
			}
			if (item.id === 'session') {
				await navigator.push('AudioSessionScreen');
			}
		},
		[navigator, toast],
	);

	return (
		<DemoList
			title="Audio"
			subtitle="零第三方原生依赖新架构音频引擎：播放、短音效、M4A/WAV 录音与锁屏播控"
			eyebrow="Media"
			sectionLabel="音频场景"
			data={data}
			onItemPress={handlePress}
		/>
	);
}

export default withNavigationItem({})(AudioDemo);
