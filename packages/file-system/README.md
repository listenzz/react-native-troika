# `@sdcx/file-system`

基于 React Native 新架构（TurboModule，RN >= 0.82）的零第三方原生依赖文件系统与传输模块，覆盖 iOS 与 Android。

## 特性

- **原生 UTF-8 / Base64 读写**：在原生后台 I/O 线程直接完成编解码，避免大文件在 JS 线程逐字符解码阻塞启动与首屏。
- **一致的跨平台语义**：`mkdir` 默认递归且幂等；`unlink` 默认递归删除且支持 `ignoreNotFound`；`copyFile` / `moveFile` / `writeFile` 原生支持覆盖与原子替换；`stat` / `readDir` 统一返回数字类型 `size` 与毫秒时间戳 `mtime`。
- **原生大文件拼接与流式哈希**：`concatFiles` 与 `hash`（`md5` / `sha1` / `sha256` / `sha512`）均以 64 KB 分块在原生流式处理，不经过 JS 堆。
- **有界、原子、带错误体的下载器**：支持 `AbortSignal` 取消、连接/读写/总超时、同目录临时文件原子落盘；非 2xx 响应不污染目标文件，直接捕获限长 `errorBody` 与小写响应头。
- **原生流式上传**：支持 `binary`（如 S3 预签名 `PUT` 原始文件流）与 `multipart` 模式，直接从磁盘流式发送并完整返回响应状态、响应头与响应体。
- **持久化后台传输与断点续传**：
  - iOS 基于系统后台 `NSURLSession`（`nsurlsessiond` 守护进程），支持标准与 `discretionary` 会话、`cancelByProducingResumeData:` 暂停/续传与进程唤醒恢复。
  - Android 基于零第三方依赖 `ForegroundService`（`foregroundServiceType="dataSync"`）+ 本地原子持久化存储 + HTTP `Range` / `If-Range` 断点续传，并兼容 Android 15 `onTimeout` 优雅收口。
  - 支持切后台/锁屏/JS Reload 持续运行、冷启动 `getBackgroundTasks()` 接管任务状态与已完成结果，以及 `downloadFile` / `uploadFile` 一键 `background: true` 开关。
- **Android `content://` 与内置资源支持**：支持读取系统相册等 `content://` URI，以及跨平台 `readAsset` 读取 Android `assets` / iOS `MainBundle` 资源。

## 基本用法

```ts
import FileSystem, { Dirs, joinPath } from '@sdcx/file-system';

const file = joinPath(Dirs.cache, 'demo', 'hello.txt');
await FileSystem.writeFile(file, 'hello world');
const text = await FileSystem.readFile(file, 'utf8');
const sha256 = await FileSystem.hash(file, 'sha256');

const controller = new AbortController();
const res = await FileSystem.downloadFile({
	url: 'https://example.com/archive.tar.gz',
	destination: joinPath(Dirs.document, 'archive.tar.gz'),
	timeoutMs: 30_000,
	signal: controller.signal,
	onProgress: e => console.log(e.progress),
});
```

## 后台传输用法

### 1. 单次切后台保活（`background: true`）

适合常规 `await` 调用，在用户切后台或锁屏期间保持传输不中断；此类一次性后台传输不会写入持久化任务列表，也不会触发全局 `addBackgroundTransferListener`：

```ts
const result = await FileSystem.downloadFile({
	url: 'https://example.com/firmware.bin',
	destination: joinPath(Dirs.cache, 'firmware.bin'),
	background: true,
	allowsCellular: true,
	notification: {
		title: '正在下载固件',
		text: 'firmware.bin',
	},
	onProgress: e => console.log(Math.round(e.progress * 100)),
});
```

### 2. 持久化后台任务（暂停 / 续传 / 冷启动接管）

```ts
// 启动后台下载（支持自定义稳定 id 与持久化 metadata）
const task = await FileSystem.startBackgroundDownload({
	id: 'firmware-3.2.0',
	url: 'https://example.com/firmware-3.2.0.bin',
	destination: joinPath(Dirs.document, 'firmware-3.2.0.bin'),
	metadata: { version: '3.2.0' },
	notification: { title: '固件下载中' },
});

// 监听全局后台传输进度与状态变化
const sub = FileSystem.addBackgroundTransferListener(event => {
	console.log(event.type, event.task.id, event.task.state, event.task.progress);
});

// 暂停与断点续传（仅下载任务支持，canPause / canResume 指示当前状态）
await FileSystem.pauseBackgroundTask(task.id);
await FileSystem.resumeBackgroundTask(task.id);

// 冷启动或 JS 重载后恢复任务列表并等待完成
const tasks = await FileSystem.getBackgroundTasks();
const finished = await FileSystem.waitForBackgroundTask(task.id);
await FileSystem.clearFinishedBackgroundTasks();
sub.remove();
```

## 原生集成说明

### iOS（可选：支持 App 被系统终止后静默唤醒落盘）

App 仅切后台（挂起未终止）时无需任何宿主配置。若希望 App 被系统终止后后台传输完成时立即静默唤醒并完成文件原子落盘，在 `AppDelegate.mm` 中转发系统回调：

```objc
#import <RNFileSystem/RNFileSystemBackgroundTransfer.h>

- (void)application:(UIApplication *)application
handleEventsForBackgroundURLSession:(NSString *)identifier
  completionHandler:(void (^)(void))completionHandler {
	[RNFileSystemBackgroundTransfer handleEventsForBackgroundURLSession:identifier
													  completionHandler:completionHandler];
}
```

### Android

库的 `AndroidManifest.xml` 已内置声明 `FileSystemTransferService`（`foregroundServiceType="dataSync"`）及 `ACCESS_NETWORK_STATE` / `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_DATA_SYNC` 权限，开箱即用。

- 若希望在 Android 13+ 通知栏展示实时传输进度条，宿主 `AndroidManifest.xml` 可声明并请求 `android.permission.POST_NOTIFICATIONS`（未授权时前台服务仍可正常运行不崩溃）。
- 若宿主应用完全不使用后台传输且不希望引入 `FOREGROUND_SERVICE_DATA_SYNC` 权限，可在宿主 `AndroidManifest.xml` 使用 `tools:node="remove"` 移除对应权限与服务声明。
