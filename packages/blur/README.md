# `@sdcx/blur`

React Native 新架构（RN ≥ 0.82，Fabric + TurboModule）**零第三方原生依赖**实时背景模糊与 iOS 26+ 液态玻璃（Liquid Glass）组件包：

- **iOS**：基于系统 `UIKit`（`UIVisualEffectView`、`UIBlurEffect`、`UIGlassEffect`、`UIGlassContainerEffect`、`UICornerConfiguration`），零第三方 Pod；支持 0–100 连续强度控制（前后台切换与深浅色生命周期加固）、单侧/独立四角圆角（规避 `RCTViewComponentView` `layer.mask` 导致模糊失效的问题）以及 `pointerEvents="box-none"` 触摸穿透。
- **Android**：API 31+ 基于原生硬件加速 `RenderNode` + `RenderEffect`（含可选饱和度链式增强、重入防递归、视口剔除与 `blurMode="static"` 静态捕获），零 RenderScript、零 `.so`（天然满足 16KB 内存页对齐）；API 24–30 与软件画布平滑降级为深浅色自适应半透明材质色。
- **统一降级**：`<GlassView>` 与 `<GlassContainerView>` 在 iOS 26+ 渲染真实液态玻璃与多元素融合，在 iOS < 26、开启“降低透明度”或 Android 端自动平滑降级，业务侧无需编写平台分支。

## 安装

```sh
yarn add @sdcx/blur
```

iOS 执行：

```sh
bundle exec pod install --project-directory=ios
```

## 用法

### 经典毛玻璃（`<BlurView>`）

```tsx
import React, { useRef } from 'react';
import { Text } from 'react-native';
import { BlurView, type BlurViewRef } from '@sdcx/blur';

export function FrostedCard() {
	const blurRef = useRef<BlurViewRef>(null);

	return (
		<BlurView
			ref={blurRef}
			blurType="systemMaterial"
			intensity={85}
			style={{ borderRadius: 20, padding: 16 }}
		>
			<Text>Frosted Content</Text>
		</BlurView>
	);
}
```

### iOS 26+ 液态玻璃与融合（`<GlassView>` / `<GlassContainerView>`）

```tsx
import React from 'react';
import { Text } from 'react-native';
import { GlassContainerView, GlassView, isLiquidGlassSupported } from '@sdcx/blur';

export function GlassToolbar() {
	return (
		<GlassContainerView spacing={24} style={{ flexDirection: 'row', gap: 12 }}>
			<GlassView
				glassStyle="regular"
				interactive
				style={{ borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 }}
			>
				<Text>{isLiquidGlassSupported ? 'Liquid Glass' : 'Blur Fallback'}</Text>
			</GlassView>
		</GlassContainerView>
	);
}
```

## Props 与能力

### `BlurViewProps`

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `blurType` | `BlurType` | `'systemMaterial'` | 系统自适应或固定浅色/深色材质预设 |
| `intensity` | `number` | `100` | 模糊强度 `0`–`100`（`0` 全透明，`100` iOS 直通原生零 animator 开销） |
| `overlayColor` | `ColorValue` | — | 叠加在模糊材质层之上的自定义染色（避免对模糊容器设置不透明 `style.backgroundColor`） |
| `reducedTransparencyFallbackColor` | `ColorValue` | 材质兜底色 | iOS 降低透明度、Android API < 31 或软件画布时的显式兜底颜色（未设时使用材质兜底色并叠加 `overlayColor`） |
| `enabled` | `boolean` | `true` | 动态开关模糊而不卸载子视图 |
| `blurMode` | `'realtime' \| 'static'` | `'realtime'` | Android 实时更新或静态捕获模式（静态模式捕获后自动注销帧监听，配合 `ref.update()` 手动刷新） |
| `blurRadius` | `number` | `0` | Android 可选显式最大模糊半径（dp，范围 `0`–`100`，`> 0` 覆盖预设） |
| `downsampleFactor` | `number` | `4` | Android 离屏 `RenderNode` 降采样倍数（`1`–`16`） |
| `saturation` | `number` | `1.25` | Android API 31+ `RenderEffect` 色彩饱和度增强系数（`0`–`3`） |
| `blurTargetId` | `string` | — | Android 可选指定目标背景视图的 `nativeID` |

### `GlassViewProps` & `GlassContainerViewProps`

- `GlassView`：`glassStyle`（`'regular' | 'clear'`）、`interactive`、`tintColor`、`enabled`、`fallbackBlurType`、`fallbackIntensity`、`fallbackOverlayColor`、`reducedTransparencyFallbackColor`、`blurMode`、`downsampleFactor`、`blurTargetId`。
- `GlassContainerView`：`spacing`（映射 `UIGlassContainerEffect.spacing`），不支持液态玻璃的环境直通渲染为普通 `<View>`。

### 能力探测

- `isLiquidGlassSupported`：编译期与运行期同时满足 iOS 26+、`UIGlassEffect` 存在且未开启 `UIDesignRequiresCompatibility` 时为 `true`。
- `isNativeBlurSupported`：iOS 恒为 `true`，Android API 31+ 为 `true`。
- `getBlurCapabilities()` / `useReduceTransparency()`：同步读取与订阅能力及无障碍状态。
