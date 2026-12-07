# `@sdcx/audio`

基于 React Native 新架构（TurboModule，`RN >= 0.82`）的零第三方原生依赖跨端音频模块，覆盖音轨播放、低延迟短音效池、M4A/WAV 语音录音与实时分贝电平、音频会话/听筒路由治理及锁屏播控。

## 特性

- **零第三方原生依赖 & 零 `.so` 增量**：
  - **iOS**：仅链接系统框架 `AVFoundation`、`MediaPlayer`、`CoreMedia`、`ImageIO`。
  - **Android**：仅使用 Android Framework 原生 `MediaPlayer`、`SoundPool`、`MediaRecorder`、`AudioRecord`、`AudioManager`、`MediaSession` 与 `Notification.MediaStyle`（天然 100% 满足 Google Play 16KB 内存页对齐，不额外引入 `media3` / ExoPlayer）。
- **多实例音轨播放器（`createAudioPlayer` / `useAudioPlayer`）**：支持 Metro `require(...)`、本地路径 / `file://` / `content://` / `asset://`、远程 HTTP(S) 与 HLS `.m3u8`（含自定义请求头）、热切换 `replace()`、精准 `seekTo()`、倍速（`0.25x`–`4.0x` + 变调/保调切换）与无缝循环。
- **低延迟多音叠加短音效池（`createSoundEffect`）**：同步 `play()` 零 Promise 微任务开销，支持 `maxStreams` 多音叠加与变调倍速，**永不抢占音频焦点、不打断背景音乐**。
- **跨端一致的语音录音与实时电平（`createAudioRecorder` / `useAudioRecorder`）**：双端统一支持 `m4a`（AAC）与 `wav`（16-bit PCM，Android 原生 `AudioRecord` 写入 44 字节 RIFF/WAVE 头），支持暂停/恢复/取消、`maxDuration` 自动收口与实时 dBFS / 感知归一化电平（可直接驱动 60fps Reanimated 波形柱）。
- **生产级会话与路由治理（`Audio.configureSession` / `useAudioRoute`）**：引用计数 `AVAudioSession` 与 `AudioFocusRequest` 仲裁、支持微信式**听筒 / 扬声器热切换**（`playThroughEarpiece`，无外接耳机/蓝牙时生效）、耳机拔出自动暂停、来电中断通知与 `disableAudioSessionManagement` 逃生舱。
- **锁屏与控制中心播控（`player.setNowPlaying` / `player.clearNowPlaying`）**：iOS 基于 `MPNowPlayingInfoCenter` + `MPRemoteCommandCenter`（仅移除自身注册的命令目标，不干扰宿主或其他库）；Android 基于平台 `MediaSession` + `Notification.MediaStyle` + 可选 `AudioPlaybackService`（宿主未声明前台服务权限时自动降级为仅 `MediaSession` 而不崩溃）。

## 安装

```bash
yarn add @sdcx/audio
```

iOS 执行：

```bash
bundle exec pod install --project-directory=ios
```

### 按需权限与后台配置（库内不强行注入敏感权限）

- **语音录音**：
  - iOS 在宿主 `Info.plist` 添加 `NSMicrophoneUsageDescription`。
  - Android 在宿主 `AndroidManifest.xml` 添加 `<uses-permission android:name="android.permission.RECORD_AUDIO" />`。
- **后台播放与锁屏通知**：
  - iOS 在宿主 `Info.plist` 的 `UIBackgroundModes` 中添加 `audio`。
  - Android 在宿主 `AndroidManifest.xml` 按需添加 `FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK` 与 `POST_NOTIFICATIONS`。

## 快速上手

### 1. 音轨播放与锁屏控制

```tsx
import { useAudioPlayer } from '@sdcx/audio';

const { player, status } = useAudioPlayer(require('./assets/melody.m4a'), {
	loop: true,
	progressIntervalMs: 200,
});

await player.play();
await player.setRate(1.25, true); // 1.25x 且保持原音高
await player.setNowPlaying(
	{ title: '清晨旋律', artist: '@sdcx/audio' },
	{ capabilities: ['play', 'pause', 'togglePlayPause', 'next', 'previous', 'seek'] },
);
```

### 2. 低延迟短音效（不打断背景音乐）

```ts
import { createSoundEffect } from '@sdcx/audio';

const beep = await createSoundEffect(require('./assets/chime.wav'), { maxStreams: 4 });
const streamId = beep.play({ volume: 0.9, rate: 1.0 }); // 同步触发
beep.stop(streamId);
await beep.unload();
```

### 3. 语音录音与实时分贝波形

```tsx
import Audio, { RecordingPresets, useAudioRecorder } from '@sdcx/audio';

const { recorder, status } = useAudioRecorder(RecordingPresets.VOICE_MESSAGE);

const perm = await Audio.requestRecordingPermission();
if (perm === 'granted') {
	await recorder.start({ maxDuration: 60 });
	// status.normalizedLevel (0..1) 实时驱动波形柱
	await recorder.pause();
	await recorder.resume();
	const result = await recorder.stop(); // { uri, duration, fileSize, format, ... }
}
```

### 4. 听筒/扬声器切换与会话策略

```ts
import Audio, { isAudioError } from '@sdcx/audio';

try {
	await Audio.configureSession({
		playThroughEarpiece: true,
		interruptionMode: 'duckOthers',
		playsInSilentMode: true,
	});
} catch (error) {
	if (isAudioError(error, 'ESESSION')) {
		console.warn(error.code, error.message);
	}
}
```

## 错误码（`AudioErrorCode`）

使用 `isAudioError(error)` 或 `isAudioError(error, code)` 守卫并收窄为 `AudioError` 类型：

| 错误码 | 含义 |
| --- | --- |
| `EINVAL` | 参数非法（空 URI、非法路径 scheme、向 `SoundEffect` 传入远程 URL、非法状态调用等） |
| `ENOENT` | 音频文件、资源或实例句柄不存在 |
| `EPERMISSION` | 未授予麦克风录音权限，或无权限读取本地 / `content://` 音频资源 |
| `EBUSY` | 已有活跃录音会话占用麦克风 |
| `ESESSION` | 原生音频会话配置/激活或音频焦点申请失败 |
| `ENETWORK` | 远程音频流或开发服务器资产网络请求失败 |
| `EDECODER` | 音频编码/解码格式不受支持或文件损坏 |
| `EIO` | 文件读写或过短录音写入失败 |
| `EUNSUPPORTED` | 设备不支持当前采样率或格式参数 |
| `ECANCELLED` | 实例已释放、加载已取消或模块重载销毁 |
| `EFAILED` | 其他原生系统错误 |
