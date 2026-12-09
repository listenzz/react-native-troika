# `@sdcx/file-system`

基于 React Native 新架构（TurboModule，RN >= 0.82）的零第三方原生依赖文件系统与传输模块，覆盖 iOS 与 Android。

## 特性

- **原生 UTF-8 / Base64 读写**：在原生后台 I/O 线程直接完成编解码，避免大文件在 JS 线程逐字符解码阻塞启动与首屏。
- **一致的跨平台语义**：`mkdir` 默认递归且幂等；`unlink` 默认递归删除且支持 `ignoreNotFound`；`copyFile` / `moveFile` / `writeFile` 原生支持覆盖与原子替换；`stat` / `readDir` 统一返回数字类型 `size` 与毫秒时间戳 `mtime`。
- **原生大文件拼接与流式哈希**：`concatFiles` 与 `hash`（`md5` / `sha1` / `sha256` / `sha512`）均以 64 KB 分块在原生流式处理，不经过 JS 堆。
- **有界、原子、带错误体的下载器**：支持 `AbortSignal` 取消、连接/读写/总超时、同目录临时文件原子落盘；非 2xx 响应不污染目标文件，直接捕获限长 `errorBody` 与小写响应头。
- **原生流式上传**：支持 `binary`（如 S3 预签名 `PUT` 原始文件流）与 `multipart` 模式，直接从磁盘流式发送并完整返回响应状态、响应头与响应体。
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
