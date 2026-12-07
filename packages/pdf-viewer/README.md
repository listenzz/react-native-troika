# `@sdcx/pdf-viewer`

React Native 新架构（Fabric）纯原生 PDF 阅读组件：

- **iOS**：基于系统 `PDFKit`（`PDFView` + `PDFDocument`），零增量包体，异步加载、多实例通知完全隔离、旋转与模式切换保持阅读位置。
- **Android**：基于系统 `android.graphics.pdf.PdfRenderer` 自研**单画布双层瓦片渲染引擎**（底图 LRU + 512px 矢量瓦片 LRU），零第三方 `.so` 依赖、天然满足 Google Play 16KB 页对齐要求、支持双指焦点缩放、`OverScroller` 惯性拖拽、双击动画缩放、`PagerView` 手势仲裁与旋转/模式切换阅读位置保持。

## 安装

```sh
yarn add @sdcx/pdf-viewer
```

iOS 执行：

```sh
bundle exec pod install --project-directory=ios
```

## 用法

```tsx
import React, { useRef } from 'react';
import { PdfViewer, type PdfViewerRef } from '@sdcx/pdf-viewer';

export function ManualReader({ localPath }: { localPath: string }) {
	const viewerRef = useRef<PdfViewerRef>(null);

	return (
		<PdfViewer
			ref={viewerRef}
			style={{ flex: 1, backgroundColor: '#F2F3F5' }}
			source={localPath}
			pageSpacing={8}
			minZoom={1}
			maxZoom={6}
			onLoadComplete={({ pageCount }) => console.log('loaded', pageCount)}
			onPageChange={({ page, pageCount }) => console.log(`${page + 1}/${pageCount}`)}
			onScaleChange={({ scale }) => console.log('scale', scale)}
			onError={({ code, message }) => console.warn(code, message)}
		/>
	);
}
```

## 属性（Props）

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `source` | `string` | — | 本地 PDF 路径或 `file://` URI（不支持远程 URL） |
| `pageSpacing` | `number` | `0` | 连续模式下页间距（dp/pt） |
| `minZoom` | `number` | `1` | 相对基准适配比例的最小缩放倍率（范围 `[0.5, 12]`） |
| `maxZoom` | `number` | `5` | 相对基准适配比例的最大缩放倍率（范围 `[minZoom, 12]`） |
| `singlePage` | `boolean` | `false` | 单页模式（单页完整适配并居中显示） |
| `initialPage` | `number` | `0` | 新文档加载时的初始页码（0-based）；运行时翻页请使用 `scrollToPage` |
| `showsVerticalScrollIndicator` | `boolean` | `true` | 是否显示纵向滚动指示条 |
| `onLoadComplete` | `({ pageCount, pageWidth, pageHeight }) => void` | — | 文档元信息解析完成回调（`pageWidth`/`pageHeight` 为初始页的 pt 尺寸） |
| `onPageChange` | `({ page, pageCount }) => void` | — | 当前页变化回调（`page` 为 0-based） |
| `onScaleChange` | `({ scale }) => void` | — | 归一化缩放倍率回调（连续模式 `1.0` 为适宽，单页模式 `1.0` 为整页适配） |
| `onError` | `({ code, message }) => void` | — | 加载或解析失败回调 |

## 错误码（`PdfErrorCode`）

| 错误码 | 含义 |
| --- | --- |
| `INVALID_URI` | 路径格式非法或传入非本地 `file://` 协议（如 `http://`、`content://`）；空字符串与 `undefined` 将清空当前文档 |
| `FILE_NOT_FOUND` | 目标文件不存在或为目录 |
| `IO_ERROR` | 文件不可读或打开文件描述符失败 |
| `PASSWORD_PROTECTED` | PDF 受密码保护，无法直接解锁 |
| `INVALID_PDF` | 空文件、非 PDF 格式或文件损坏 |
| `EMPTY_PDF` | PDF 文档页数为 0 |

## 实例方法（Ref）

- `scrollToPage(page: number, animated?: boolean)`：跳转到指定 0-based 页码（文档尚未就绪时会自动排队并在就绪后定位）。
- `setZoom(scale: number, animated?: boolean)`：缩放到指定归一化倍率。
- `resetZoom(animated?: boolean)`：复位到 `minZoom`（默认 `1.0`）。
