# `@sdcx/share`

基于 React Native 新架构（TurboModule，`RN >= 0.82`）的零第三方原生依赖系统分享与文档快速预览模块，覆盖 iOS 与 Android。

## 特性

- **零第三方原生依赖**：
  - **iOS**：仅使用系统框架 `UIKit`（`UIActivityViewController` / `UIDocumentInteractionController`）、`QuickLook`（`QLPreviewController`）、`LinkPresentation`（`LPLinkMetadata`）与 `UniformTypeIdentifiers`，隐私清单零额外 Required Reason API 声明。
  - **Android**：仅使用系统 `Intent` 与 RN 内置的 `androidx.core.content.FileProvider`（独占 `ShareFileProvider` 子类与 `${applicationId}.sdcx.share.fileprovider` authority，零宿主配置、零 `.so` 增量）。
- **完整的系统分享能力（`share`）**：支持纯文本、网页链接、单文件与多文件本地路径（裸路径、`file://` 与 Android `content://`），自动推断 MIME 与多文件公共 MIME、装配 Android 10+ `ClipData` 缩略图与读权限、通过显式 `ShareChooserReceiver` 感知目标应用选择结果，并在 iPad 自动处理 Popover 锚点与安全居中兜底。
- **开箱即用的文档快速预览（`previewFile` / `canPreviewFile`）**：iOS 调起内置 `QLPreviewController`（支持自定义标题，并自动将 `.log` 等常见纯文本扩展名或显式 `mimeType` 经 APFS 写时复制桥接为 QuickLook 可识别格式）；Android 调起系统 `ACTION_VIEW` 并自动授予临时 URI 读权限。
- **显式其他应用打开（`openWith`）**：iOS 使用 `UIDocumentInteractionController.presentOpenInMenu`，Android 校验可用接收应用后使用 `Intent.createChooser(ACTION_VIEW)`，无可用应用时双端统一抛出 `ENOAPP`，其余场景返回一致结果。
- **安全文件暂存与并发保护**：常规应用内目录文件零拷贝直出；仅在自定义 `filename`、QuickLook 扩展名桥接或位于 Android Provider 路径外时后台暂存，按 24 小时 TTL 与最多保留 5 个历史会话自动清扫并始终保护当前活跃会话；并发调起自动返回 `EBUSY` 防止原生重复 `present` 崩溃。

## 安装

```bash
yarn add @sdcx/share
```

iOS 执行：

```bash
bundle exec pod install --project-directory=ios
```

Android 无需手动编辑 `AndroidManifest.xml` 或配置 `FileProvider`（库内已内置独占 `ShareFileProvider`、`ShareChooserReceiver` 与定向 `ACTION_VIEW` `<queries>`）。

## 基本用法

```ts
import Share, { IOSActivityType, isShareError } from '@sdcx/share';

// 1. 分享文本与链接
const res = await Share.share({
	title: '分享文档',
	subject: '设备诊断说明',
	message: '请查看最新版本说明',
	url: 'https://github.com/listenzz/react-native-troika',
	excludedActivityTypes: [IOSActivityType.assignToContact],
});
console.log(res.action, res.activityType);

// 2. 分享单个或多个本地文件（支持自定义展示文件名）
await Share.share({
	title: '导出诊断日志',
	files: [
		{ path: '/path/to/raw-1234.log', filename: 'mower-diagnostic.log', mimeType: 'text/plain' },
		'/path/to/report.pdf',
	],
});

// 3. 系统快速预览（iOS QuickLook / Android ACTION_VIEW）
if (await Share.canPreviewFile('/path/to/report.pdf', 'application/pdf')) {
	await Share.previewFile('/path/to/report.pdf', {
		title: '诊断报告.pdf',
		mimeType: 'application/pdf',
	});
}

// 4. 显式选择其他应用打开
try {
	const opened = await Share.openWith('/path/to/report.pdf', {
		title: '选择应用打开',
		mimeType: 'application/pdf',
	});
	console.log(opened.action, opened.activityType);
} catch (error) {
	if (isShareError(error, 'ENOAPP') || isShareError(error, 'ENOENT')) {
		console.warn(error.code, error.message);
	}
}
```

## API 参考

### `share(options: ShareOptions): Promise<ShareResult>`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `message` | `string` | 纯文本内容 |
| `url` | `string` | 网页或自定义协议链接（本地文件请使用 `file` / `files`，传 `file:` 或 `content:` 将抛出 `EINVAL`） |
| `file` | `string \| ShareFileItem` | 单文件快捷入口，与 `files` 同时传入时合并在其前 |
| `files` | `Array<string \| ShareFileItem>` | 多文件列表，`ShareFileItem` 支持 `{ path, mimeType?, filename? }` |
| `title` | `string` | 分享面板标题（iOS `LPLinkMetadata.title` / Android Chooser 标题） |
| `subject` | `string` | 邮件/备忘录等应用的主题行 |
| `mimeType` | `string` | 文件项未单独指定时的默认 MIME |
| `excludedActivityTypes` | `Array<IOSActivityTypeValue \| (string & {})>` | iOS 专属：从分享面板排除的 `UIActivityType`（可配合 `IOSActivityType`） |
| `anchor` | `{ x, y, width?, height? }` | iOS iPad 专属：窗口坐标锚点（如 `measureInWindow` 返回值），省略时自动居中兜底 |

返回值 `ShareResult`：
- `action`: `'shared' | 'dismissed'`（用户取消分享正常 resolve `'dismissed'`，不抛异常）
- `activityType?: string`（iOS 为 `UIActivityType`，Android 为选中组件的短名如 `com.pkg/.Activity`；Android 系统内置“复制”按钮不会触发 `EXTRA_CHOSEN_COMPONENT`）

### `previewFile(path: string, options?: PreviewFileOptions): Promise<void>`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | `string` | iOS QuickLook 标题 |
| `mimeType` | `string` | 显式 MIME 类型（辅助 Android `ACTION_VIEW` 与 iOS QuickLook 文本类型识别） |
| `filename` | `string` | 可选暂存文件名覆盖 |

如需在 Android 强制弹出应用选择器而非直接用默认应用打开，请使用 `openWith`。

### `openWith(path: string, options?: OpenWithOptions): Promise<OpenWithResult>`

弹出「用其他应用打开」菜单：iOS 使用 `UIDocumentInteractionController`（支持 `anchor`），Android 在确认存在可用应用后使用 `Intent.createChooser(ACTION_VIEW)`，无可用应用时双端均抛出 `ENOAPP`，否则返回 `{ action: 'opened' | 'dismissed', activityType?: string }`。

### `canPreviewFile(path: string, mimeType?: string): Promise<boolean>`

校验文件存在且系统存在预览/查看能力（不产生磁盘拷贝）。

### `clearCache(): Promise<void>`

手动清空分享/预览产生的历史临时暂存目录（保留当前活跃会话文件；正常使用时也会按 24 小时 TTL 与最多保留 5 个历史会话自动清扫）。

### 错误处理（`ShareErrorCode` / `isShareError`）

使用 `isShareError(error)` 或 `isShareError(error, code)` 进行类型收窄。

| 错误码 | 含义 |
| --- | --- |
| `EINVAL` | 入参非法（空内容、目录路径、将本地文件传入 `url` 或向本地路径传入不支持的 URI scheme 等） |
| `ENOENT` | 本地文件不存在或 `content://` 不可读 |
| `EUNSUPPORTED` | iOS QuickLook 不支持预览该文件类型 |
| `ENOAPP` | 无已安装应用可打开该类型文件 |
| `EBUSY` | 当前已有进行中的分享或预览会话 |
| `ENOACTIVITY` | 当前无可用前台 `Activity` / `UIViewController` |
| `ECANCELLED` | 会话因模块重载或宿主销毁被中断 |
| `EFAILED` | 其他原生系统错误 |
