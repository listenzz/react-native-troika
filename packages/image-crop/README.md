# @sdcx/image-crop

轻量级 React Native 新架构图片裁剪组件与无 UI 裁剪引擎：

- **零第三方原生依赖**：彻底移除旧版 `TOCropViewController`（iOS）与 `uCrop`（Android），原生侧收敛为极简 TurboModule（`RNImageCrop`）。
- **高性能原图裁剪**：iOS 基于 `ImageIO` / `CoreGraphics`，Android 基于 `BitmapRegionDecoder` + `ExifInterface`，全后台线程处理、自动校正 EXIF 1–8 朝向、预览图按需降采样防 OOM、裁剪时按原图区域精准输出。
- **双端一致的 60/120fps 交互**：交互层由 `react-native-reanimated` + `react-native-gesture-handler` 驱动，支持圆形头像、自由矩形、锁定比例、主体检测 `objectRect` 初始聚焦、焦点双指缩放、双击缩放、8 手柄拖框自动 Zoom-to-Fit 与 90° 旋转动画（零 SVG 依赖）。

## 版本兼容

| 版本 | RN 版本 | 架构与实现 |
| ---- | ------- | ---------- |
| 0.x  | < 0.82  | 旧架构原生视图（TOCropViewController + uCrop） |
| 1.x  | >= 0.82 | 新架构 Fabric 原生视图（TOCropViewController + uCrop） |
| 2.x  | >= 0.82 | 新架构零三方原生依赖 TurboModule + Reanimated / Gesture Handler |

## 安装

确保宿主工程已安装 `react-native-reanimated` 与 `react-native-gesture-handler`：

```bash
yarn add @sdcx/image-crop
cd ios && bundle exec pod install
```

## 组件用法

```tsx
import React, { useRef } from 'react';
import ImageCropView, { type ImageCropViewInstance } from '@sdcx/image-crop';

function CropScreen({ fileUri }: { fileUri: string }) {
	const cropRef = useRef<ImageCropViewInstance>(null);

	const handleCrop = async () => {
		const result = await cropRef.current?.crop();
		if (result) {
			console.log(result.uri, result.width, result.height);
		}
	};

	return (
		<ImageCropView
			ref={cropRef}
			style={{ flex: 1 }}
			fileUri={fileUri}
			cropStyle="default"
		/>
	);
}
```

### Props

| 属性 | 类型 | 默认值 | 说明 |
| ---- | ---- | ------ | ---- |
| `fileUri` | `string` | — | 待裁剪图片 URI（支持 `file://`、`content://` 与裸路径） |
| `cropStyle` | `'default' \| 'circular'` | `'default'` | 矩形裁剪或圆形头像裁剪 |
| `aspectRatio` | `number` | — | 锁定宽高比（`width / height`），`circular` 默认锁定 `1` |
| `objectRect` | `ObjectRect` | — | 初始主体裁剪区域（视觉正向原图像素坐标），`default` 模式生效 |
| `outputFormat` | `'jpeg' \| 'png'` | `'jpeg'` | 输出格式；开启 `circularClip` 时强制输出 `'png'` |
| `outputQuality` | `number` | `0.9` | JPEG 输出质量（`0` ~ `1`） |
| `maxOutputSize` | `number` | `0` | 输出图片长边最大像素，`0` 表示按原图比例不额外缩小 |
| `circularClip` | `boolean` | `false` | `circular` 模式下是否输出透明背景圆形 PNG |
| `previewMaxSize` | `number` | `2048` | 预览图降采样长边上限（像素） |
| `showGrid` | `boolean` | 矩形 `true` / 圆形拖动时显示 | 是否常显三分线网格 |
| `overlayColor` | `string` | `'rgba(0, 0, 0, 0.62)'` | 外部暗色遮罩颜色 |
| `cropFrameColor` | `string` | `'#FFFFFF'` | 裁剪框与手柄颜色 |
| `minCropSize` | `number` | `64` | 最小裁剪框边长（pt） |
| `maxZoom` | `number` | `6` | 最大缩放倍率 |
| `padding` | `number` | `24` | 工作区四周留白（pt） |
| `onError` | `(error: Error) => void` | — | 图片加载失败回调 |
| `onReady` | `(info: ImageInfo) => void` | — | 图片元信息解析完成回调 |

### Ref 方法

- `crop(): Promise<CropResult | null>`：执行原图裁剪并返回结果；未就绪、防重入或中途切图/卸载时返回 `null`，裁剪失败则 reject `Error`。
- `rotate(delta?: 90 | -90): void`：顺时针或逆时针旋转 90°。
- `reset(): void`：平滑重置缩放、位移、旋转与裁剪框到初始状态。

## 独立无 UI 函数 API

原生裁剪引擎也可脱离 `<ImageCropView>` 单独调用（例如拍照后静默裁切主体区域）：

```ts
import { getImageInfo, cropImage, cleanupTempFile } from '@sdcx/image-crop';

const info = await getImageInfo(fileUri, { previewMaxSize: 1600 });
const cropped = await cropImage(fileUri, {
	rect: { left: 100, top: 100, width: 800, height: 800 },
	rotation: 90,
	format: 'jpeg',
	quality: 0.9,
	maxOutputSize: 1080,
});
if (info.isTempPreview) {
	await cleanupTempFile(info.previewUri);
}
```
