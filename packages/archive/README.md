# `@sdcx/archive`

基于 React Native 新架构（TurboModule，RN >= 0.82）的零第三方原生依赖流式归档与压缩模块，覆盖 iOS 与 Android。

## 特性

- **零第三方原生依赖**：iOS 仅链接系统 `libz` 与 `Foundation`，Android 仅使用 JDK `java.util.zip` / `java.io`，零 `.so` 增量（天然满足 Google Play 16KB 页对齐）、零外部 Pod/Maven 冲突。
- **完整格式覆盖**：支持 `zip`（含 ZIP64 与 UTF-8）、`gzip`（含多成员 concatenated gzip 与严格尾部校验）、`tar`（POSIX ustar + GNU LongName + PAX 扩展头）与单遍流式 `tar.gz`（不产生中间 `.tar` 临时文件）。
- **魔数自动识别与无落盘列表**：`detectFormat` 读取文件魔数识别真实格式（不受错误后缀如 `.txt.zip` 干扰）；`listEntries` 支持免落盘枚举条目元信息；`extract` 自动识别并解压 `zip` / `tar` / `tar.gz`。
- **全后台流式 I/O 与取消/进度**：64 KB 分块后台线程执行，支持标准 `AbortSignal` 取消、节流进度事件与原子临时文件落盘。
- **默认开启安全与完整性防护**：强制拦截 Zip Slip / Tar Slip 路径穿越、NUL 字节截断与符号链接逃逸（`EPATH_TRAVERSAL`）、支持按真实解压字节限流的解压炸弹防护（`ELIMIT_EXCEEDED`）、全量 CRC-32 与校验和校验（`ECORRUPT`），并统一识别加密 ZIP（`EENCRYPTED`）。

## 安装

```sh
yarn add @sdcx/archive
```

iOS 执行：

```sh
bundle exec pod install --project-directory=ios
```

## 基本用法

```ts
import Archive, { isArchiveError } from '@sdcx/archive';
import { Dirs, joinPath } from '@sdcx/file-system';

const srcDir = joinPath(Dirs.cache, 'logs');
const zipPath = joinPath(Dirs.cache, 'logs.zip');
const outDir = joinPath(Dirs.cache, 'logs-out');

// 1. 流式压缩目录（支持 level 0-9、进度与 AbortSignal）
const controller = new AbortController();
try {
	await Archive.zip(srcDir, zipPath, {
		level: 6,
		signal: controller.signal,
		onProgress: e => console.log(e.currentEntry, e.progress),
	});
} catch (error) {
	if (isArchiveError(error, 'ECANCELLED')) {
		// 任务已取消
	}
}

// 2. 魔数检测与条目预览
const fmt = await Archive.detectFormat(zipPath); // 'zip'
const entries = await Archive.listEntries(zipPath);

// 3. 安全解压（默认带 Zip Slip 防护与 1 GiB 解压上限）
await Archive.extract(zipPath, outDir, {
	overwrite: true,
	maxTotalBytes: 256 * 1024 * 1024,
});

// 4. 单遍流式 tar.gz 与单文件 gzip
await Archive.tarGz(srcDir, joinPath(Dirs.cache, 'bundle.tar.gz'));
await Archive.untarGz(joinPath(Dirs.cache, 'bundle.tar.gz'), outDir);
await Archive.gzip(joinPath(srcDir, 'app.log'), joinPath(Dirs.cache, 'app.log.gz'));
await Archive.gunzip(joinPath(Dirs.cache, 'app.log.gz'), joinPath(Dirs.cache, 'app.log'));
```

## 路径约定

- `detectFormat`、`listEntries`、`unzip`、`untar`、`untarGz`、`extract`、`gzip`、`gunzip` 的**读取源路径**支持本地路径与 `file://` URI；Android 额外支持 `content://` URI（ZIP 自动走统一 Central Directory 随机读取或临时暂存，保留完整安全校验）。
- `zip`、`tar`、`tarGz` 的**打包源路径**以及所有方法的**输出目标路径**仅接受本地文件系统路径或 `file://` URI。
- 源与目标不可指向同一文件（抛出 `EINVAL`）。

## 错误处理（`isArchiveError` 与 `error.code`）

使用类型守卫 `isArchiveError(error)` 或 `isArchiveError(error, code)` 识别模块错误（取消统一判断 `isArchiveError(error, 'ECANCELLED')`）：

`ENOENT` · `EEXIST` · `EISDIR` · `ENOTDIR` · `EINVAL` · `ECANCELLED` · `ECORRUPT` · `EUNSUPPORTED` · `EENCRYPTED` · `EPATH_TRAVERSAL` · `ELIMIT_EXCEEDED` · `EIO`。
