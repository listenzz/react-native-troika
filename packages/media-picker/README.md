# `@sdcx/media-picker`

基于 React Native 新架构（TurboModule，`RN >= 0.82`）的零第三方原生依赖媒体选择、系统拍摄与相册回存模块，覆盖 iOS 与 Android。

## 特性

- **零第三方原生依赖 & 零 `.so` 增量**：
  - **iOS**：仅使用系统框架 `UIKit`、`Photos`、`PhotosUI`（`PHPickerViewController`）、`AVFoundation`、`CoreMedia`、`ImageIO` 与 `UniformTypeIdentifiers`，隐私清单零 Required Reason API 声明。
  - **Android**：仅复用 RN 内置的 Jetpack `PickVisualMedia` / `PickMultipleVisualMedia`、`FileProvider` 与系统 `android.media.ExifInterface` / `MediaStore`，无需添加任何额外第三方库，天然满足 16KB 内存页对齐。
- **隐私合规（免 `READ_MEDIA_*` 存储权限）**：
  - 选图与选视频在 iOS 使用 `PHPickerViewController`、在 Android 使用系统 Photo Picker（`PickVisualMedia`），**无需申请任何相册读取权限**，完全符合 Google Play 照片与视频权限政策及 Android 15/16 Edge-to-Edge。
  - 保存到默认相册在 Android 10+ 零存储权限（`MediaStore` `IS_PENDING` 原子写入），在 iOS 仅请求最小化的 `PHAccessLevelAddOnly` 权限。
- **统一沙盒输出与防 OOM 管线**：
  - 所有选中与拍摄结果均安全暂存至隔离会话缓存目录，同时返回 `uri`（`file://`）与 `path`（裸路径），彻底消除 Android `content://` 授权过期问题，直接对接 `<Image>`、`@sdcx/image-crop`、`@sdcx/video`、`@sdcx/file-system` 与 `@sdcx/share`。
  - 缩放、EXIF 朝向校正与 HEIC→JPEG 兼容转码均在后台线程走零 OOM 管线（iOS `ImageIO` / Android `inSampleSize` + `ExifInterface`），自动保护 PNG 透明通道与 GIF 动图，并统一返回**视觉正向** `width` / `height`。
- **多选保序与并发保护**：
  - 支持 iOS 15+ 与 Android 15+ 系统原生有序编号多选（`orderedSelection`），后台按原索引槽位回填确保多选顺序严格一致。
  - 内置并发锁（`EBUSY`）、iOS 下拉手势关闭幂等收口、iOS `Info.plist` 权限键预检防 TCC `SIGABRT` 闪退，以及按 24 小时 TTL + 最近 10 个会话自动清扫缓存。

## 安装

```bash
yarn add @sdcx/media-picker
```

iOS 执行：

```bash
bundle exec pod install --project-directory=ios
```

### 原生权限配置说明

- **仅使用 `pickMedia`（选图 / 选视频）**：iOS 与 Android **均无需任何额外权限配置**。
- **使用 `captureMedia`（拍照 / 录像）**：
  - **iOS**：拍照需在 `Info.plist` 中添加 `NSCameraUsageDescription`；录像需同时添加 `NSMicrophoneUsageDescription`（原生预检防 TCC `SIGABRT`）。若开启 `saveToAlbum`，还需对应相册权限说明键。
  - **Android**：无需强制声明权限；若宿主 `AndroidManifest.xml` 中声明了 `android.permission.CAMERA`，本模块会自动在运行时请求该权限。库内已自带独占 `MediaPickerFileProvider` 与相机 `<queries>`，无需手动配置。
- **使用 `saveToLibrary` / `saveToAlbum`（回存系统相册）**：
  - **iOS**：存入默认相册需 `NSPhotoLibraryAddUsageDescription`；指定自定义 `album` 需 `NSPhotoLibraryUsageDescription`。
  - **Android**：API 29+（Android 10+）零权限；API 24–28 需宿主声明 `WRITE_EXTERNAL_STORAGE`（模块会自动请求）。

## 基本用法

```ts
import MediaPicker, { isMediaPickerError } from '@sdcx/media-picker';

// 1. 系统相册单选 / 有序多选（零读权限）
const picked = await MediaPicker.pickMedia({
	mediaType: 'mixed',
	selectionLimit: 4,
	orderedSelection: true,
	maxWidth: 1920,
	quality: 0.85,
	includeVideoThumbnail: true,
});
if (!picked.canceled) {
	console.log(picked.assets);
}

// 2. 系统相机拍照并自动回存相册
if (await MediaPicker.isCameraAvailable()) {
	try {
		const shot = await MediaPicker.captureMedia({
			mediaType: 'photo',
			cameraDevice: 'back',
			normalizeOrientation: true,
			saveToAlbum: true,
		});
		console.log(shot.assets[0]?.uri);
	} catch (error) {
		if (
			isMediaPickerError(error, 'EPERMISSION') ||
			isMediaPickerError(error, 'ECAMERA_UNAVAILABLE')
		) {
			console.warn(error);
		}
	}
}

// 3. 保存任意本地图片或视频到系统相册
const saved = await MediaPicker.saveToLibrary(filePath, {
	album: 'MyApp',
});
console.log(saved.assetId, saved.uri);
```

## 错误码（`MediaPickerErrorCode`）

| 错误码 | 含义 |
| --- | --- |
| `EINVAL` | 入参非法 |
| `ENOENT` | `saveToLibrary` 源文件不存在或不可读 |
| `EPERMISSION` | 相机或相册权限被拒绝或受限 |
| `ECAMERA_UNAVAILABLE` | 设备无相机（如 iOS 模拟器）或无可用相机应用 |
| `ECONFIGURATION` | iOS 缺失必需的 `Info.plist` 权限描述键（原生拦截防止 TCC 闪退） |
| `EUNSUPPORTED` | 不支持的媒体类型或无法识别的文件格式 |
| `EBUSY` | 当前已有进行中的选择或拍摄会话 |
| `ENOACTIVITY` | 当前无可用前台 `Activity` / `UIViewController` |
| `ECANCELLED` | 会话因模块重载或宿主销毁被中断 |
| `EFAILED` | iCloud 下载失败、编解码或底层系统 I/O 错误 |
