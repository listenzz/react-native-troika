import type { AudioSource, SoundEffectSource } from '@sdcx/audio';

export interface DemoAudioTrack {
	id: string;
	title: string;
	artist: string;
	album: string;
	badge: string;
	description: string;
	source: AudioSource;
}

export interface DemoSfxItem {
	id: string;
	label: string;
	subtitle: string;
	accent: string;
	source: SoundEffectSource;
}

export const DEMO_TRACKS: DemoAudioTrack[] = [
	{
		id: 'morning',
		title: '晨间和弦（内置 M4A）',
		artist: '@sdcx/audio Synth',
		album: 'Troika Demo Collection',
		badge: '本地 M4A',
		description: '12s 内置 AAC 音轨，零网络延迟验证加载、跳转、倍速与循环',
		source: require('./assets/morning_chords.m4a'),
	},
	{
		id: 'night',
		title: '夜色脉冲（内置 M4A）',
		artist: '@sdcx/audio Synth',
		album: 'Troika Demo Collection',
		badge: '热切换',
		description: '10s 爵士七和弦律动，用于验证 replace() 热切歌与多实例并行',
		source: require('./assets/night_pulse.m4a'),
	},
	{
		id: 'remote',
		title: '在线流媒体（HTTP MP3）',
		artist: 'SoundHelix Demo',
		album: 'Remote Progressive Audio',
		badge: '在线流',
		description: '远程 HTTP 渐进音频流，验证网络缓冲进度、Seek 与锁屏元信息',
		source: {
			uri: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
		},
	},
];

export const DEMO_SFX_ITEMS: DemoSfxItem[] = [
	{
		id: 'tap',
		label: '轻击 Tap',
		subtitle: '0.09s · 按钮刻度',
		accent: '#18181B',
		source: require('./assets/sfx_tap.wav'),
	},
	{
		id: 'success',
		label: '成功 Chime',
		subtitle: '0.38s · 上行三音',
		accent: '#059669',
		source: require('./assets/sfx_success.wav'),
	},
	{
		id: 'alert',
		label: '提醒 Alert',
		subtitle: '0.30s · 双脉冲提示',
		accent: '#D97706',
		source: require('./assets/sfx_alert.wav'),
	},
	{
		id: 'bell',
		label: '钟声 Bell',
		subtitle: '0.55s · 泛音共鸣',
		accent: '#2563EB',
		source: require('./assets/sfx_bell.wav'),
	},
];

export function formatAudioTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) {
		return '00:00';
	}
	const total = Math.floor(seconds);
	const mins = Math.floor(total / 60);
	const secs = total % 60;
	return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatByteSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) {
		return '0 B';
	}
	if (bytes < 1024) {
		return `${Math.round(bytes)} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
