# `@sdcx/video`

React Native 新架构（Fabric）原生视频播放组件：

- **纯 RN 新架构实现**：基于 `codegenNativeComponent` + `codegenNativeCommands`（iOS 纯 Objective-C++、Android 纯 Java），不依赖 `react-native-nitro-modules` 或 `expo-modules-core`。
- **iOS**：基于系统 `AVFoundation`（`AVPlayer` + `AVPlayerLayer`），零第三方 Pod 依赖，内置引用计数 `AVAudioSession` 协同管理器与耳机拔出/来电中断处理。
- **Android**：基于官方 Jetpack AndroidX `Media3`（`media3-exoplayer` + `media3-exoplayer-hls` + `media3-datasource-okhttp`，复用 RN 内置 OkHttp3），**零 `.so` 增量（天然 100% 满足 Google Play 16KB 页对齐）**，默认采用 `TextureView`（天然兼容圆角裁剪、`PagerView`、列表滚动与动画，按需可切 `SurfaceView`）。
- **克制边界**：原生专注解码、渲染、音画同步与音频焦点治理；播放控制条、进度拖拽、封面淡出与全屏 UI 由 JS / Reanimated 自由组合，明确不捆绑原生皮肤、DRM 或广告 SDK。

## 安装

```sh
yarn add @sdcx/video
```

iOS 执行：

```sh
bundle exec pod install --project-directory=ios
```

Android 如需自定义 Media3 版本，可在宿主 `android/build.gradle` 的 `ext` 中设置 `media3Version`（默认 `1.8.0`）。

## 用法

```tsx
import React, { useRef, useState } from 'react';
import { Video, type VideoRef } from '@sdcx/video';

export function GuideClip() {
	const videoRef = useRef<VideoRef>(null);
	const [paused, setPaused] = useState(false);

	return (
		<Video
			ref={videoRef}
			style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 16, overflow: 'hidden' }}
			source={require('./assets/guide.mov')}
			paused={paused}
			muted
			repeat
			resizeMode="contain"
			onLoad={({ duration, naturalWidth, naturalHeight }) =>
				console.log('loaded', duration, naturalWidth, naturalHeight)
			}
			onReadyForDisplay={() => console.log('first frame rendered')}
			onProgress={({ currentTime, playableDuration }) =>
				console.log('progress', currentTime, playableDuration)
			}
			onError={({ code, message }) => console.warn(code, message)}
		/>
	);
}
```

也支持远程 MP4 / HLS（含自定义请求头）以及 `@sdcx/file-system` 下载后的本地路径：

```tsx
<Video
	source={{
		uri: 'https://example.com/live/master.m3u8',
		headers: { Authorization: 'Bearer <token>' },
		type: 'hls',
	}}
	resizeMode="cover"
	rate={1.25}
/>
```

## 属性（Props）

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `source` | `number \| string \| { uri, headers?, type? }` | — | 支持 Metro `require(...)`、本地路径 / `file://` / `content://`、远程 HTTP(S) 与 HLS `.m3u8` |
| `paused` | `boolean` | `false` | 是否暂停播放 |
| `muted` | `boolean` | `false` | 是否静音（静音播放默认绝不抢占其他 App 的背景音乐） |
| `volume` | `number` | `1` | 音量倍率（`0` ~ `1`） |
| `rate` | `number` | `1` | 播放倍速（`0.25` ~ `4.0`） |
| `repeat` | `boolean` | `false` | 播完自动无缝循环 |
| `resizeMode` | `'contain' \| 'cover' \| 'stretch'` | `'contain'` | 画面填充方式 |
| `surfaceType` | `'texture' \| 'surface'` | `'texture'` | Android 渲染载体；默认 `TextureView` 兼容圆角/分页/动画，大屏高码率可切 `SurfaceView` |
| `progressUpdateInterval` | `number` | `250` | `onProgress` 回调间隔（ms，`50` ~ `60000`） |
| `playInBackground` | `boolean` | `false` | App 退后台是否继续播放（默认自动暂停、回前台恢复） |
| `ignoreSilentSwitch` | `'ignore' \| 'obey'` | `'ignore'` | iOS 硬件静音开关策略（注：`mixWithOthers="duck"` 时 iOS 需 `Playback` 类别，不遵循静音键） |
| `mixWithOthers` | `'exclusive' \| 'mix' \| 'duck'` | `'exclusive'` | 与其他 App 背景音频的共存策略 |
| `disableAudioSessionManagement` | `boolean` | `false` | 完全关闭原生音频会话/焦点管理（与 Agora / WebRTC 等实时音视频共存时使用） |
| `allowsExternalPlayback` | `boolean` | `false` | iOS AirPlay 投屏开关 |
| `onLoadStart` | `({ uri }) => void` | — | 开始加载新片源回调 |
| `onLoad` | `({ duration, currentTime, naturalWidth, naturalHeight, orientation }) => void` | — | 元信息与正向画面尺寸就绪回调 |
| `onReadyForDisplay` | `() => void` | — | 首帧实际渲染上屏回调（适合驱动 JS 封面淡出） |
| `onProgress` | `({ currentTime, playableDuration, seekableDuration }) => void` | — | 播放与跳转进度回调（单位：秒） |
| `onBuffer` | `({ isBuffering }) => void` | — | 缓冲状态变化回调 |
| `onPlaybackStateChange` | `({ isPlaying, isSeeking }) => void` | — | 播放中 / 跳转中状态变化回调 |
| `onEnd` | `() => void` | — | 到达片尾回调（`repeat` 循环时每轮结束触发） |
| `onError` | `({ code, message }) => void` | — | 错误回调，`code` 为 `VideoErrorCode`（`'INVALID_SOURCE' \| 'IO_ERROR' \| 'NETWORK_ERROR' \| 'DECODER_ERROR' \| 'PLAYBACK_ERROR'`） |

## 实例方法（Ref）

- `seek(seconds: number, tolerance?: number)`：跳转到指定秒数；`tolerance` 默认为 `0`（精确帧定位），拖动进度条时可传 `0.25` 提升跟手流畅度。片源尚未就绪时会自动排队生效；播放与暂停统一由 `paused` 属性声明式控制。
