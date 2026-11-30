# @sdcx/overlay

`@sdcx/overlay` 是一个 React Native 新架构原生顶层浮层基础设施，用于承载跨页面存活、无导航上下文、且需要稳定浮于页面与 `hybrid-navigation.showModal` 之上的全局浮层（Toast、全局阻断 Loading、Alert、动态提示条、悬浮球等）。

## 核心架构

- **原生单一顶层容器 + 单一常驻 Fabric Surface**：
  - **iOS**：按需显隐单一非-key 透明 `RNOverlayWindow`（`UIWindowLevelNormal + 0.5`），始终浮于主窗口及其 `presentViewController` / `showModal` 之上、低于启动页（`+1`）与系统键盘/弹窗，不抢占 `keyWindow` 焦点。
  - **Android**：在 `DecorView` 顶层维护单一 `OverlayHostContainer`，无活跃浮层时置为 `GONE`，展示时置顶 `VISIBLE`；仅在 Activity 销毁或模块释放时才停止唯一 Surface，避免频繁启停 Surface 带来的异步竞态与冷启动延迟。
- **JS 侧统一编排与显式层级（`zIndex`）**：所有浮层的增删改、`(zIndex, sequence)` 排序和状态更新全部在单个 React 根树内完成，无需为每个浮层注册 `AppRegistry` 模块或手写跨 Surface 同步状态机。
- **标准 `pointerEvents` 触摸穿透**：遵循 React Native 原生 `pointerEvents`（`box-none` / `none` / `auto`）语义；当存在任一 `passThroughTouches: false` 的阻断浮层时，原生容器首帧即拦截触摸，防止穿透到底层页面。
- **实时窗口指标（`useOverlayMetrics`）**：浮层容器实时上报 `{ frame, insets }`，**无需在 Overlay 内套 `SafeAreaProvider`**。
- **Android 硬件返回键按层级仲裁**：JS 侧按 `(zIndex, sequence)` 将 `BackHandler` 事件精准派发给最高层级的 `interceptBack: true` 浮层。

## 版本兼容

| 版本 | RN 版本 | RN 架构 |
| ---- | ------- | ------- |
| 0.x  | < 0.82  | 旧架构（多 Surface / `AppRegistry` 注册） |
| 1.x  | >= 0.82 | 新架构（多 Surface / `AppRegistry` 注册） |
| 2.x  | >= 0.82 | 新架构（单常驻宿主 Surface + JS 统一编排，破坏性升级） |

## 安装

```bash
yarn add @sdcx/overlay
# iOS
cd ios && pod install
```

### Android

支持零配置 Autolinking：`OverlayPackage()` 会自动从 `ReactApplication.getReactHost()` 获取 `ReactHost`。

### iOS

在 `AppDelegate.mm` 的 `RCTDefaultReactNativeFactoryDelegate` 子类中为 `OverlayHost` 注入 `RCTHost`：

```objc
#import <RNOverlay/RNOverlayModule.h>

- (Class)getModuleClassFromName:(const char *)name {
	NSString *moduleName = [NSString stringWithUTF8String:name];
	if ([moduleName isEqualToString:@"OverlayHost"]) {
		return [RNOverlayModule class];
	}
	return nil;
}

- (id<RCTTurboModule>)getModuleInstanceFromClass:(Class)moduleClass {
	if ([moduleClass instancesRespondToSelector:@selector(initWithHost:)]) {
		return [[moduleClass alloc] initWithHost:self.rootViewFactory.reactHost];
	}
	return nil;
}
```

## 用法

### 直接展示 React 元素（`Overlay.show`）

```tsx
import React from 'react';
import { Overlay, OverlayZIndex } from '@sdcx/overlay';

const id = Overlay.show(<AlertDialog title="确认发布？" onClose={() => Overlay.hide(id)} />, {
	passThroughTouches: false,
	zIndex: OverlayZIndex.BLOCKING,
	interceptBack: true,
	onHardwareBackPress: () => Overlay.hide(id),
});

// 指定 key 时作为单例浮层复用并原地更新
Overlay.show(<Hoverball />, {
	key: 'hoverball',
	passThroughTouches: true,
	zIndex: OverlayZIndex.SYSTEM,
});
Overlay.hide('hoverball');
```

### 单例状态通道（`createOverlayChannel`）

适用于需要对外暴露 `getState()` / `subscribe()` 的全局通道（如 Toast、Loading、常驻提示条）：

```tsx
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import {
	createOverlayChannel,
	OverlayZIndex,
	type OverlayChannelComponentProps,
} from '@sdcx/overlay';

interface NoticeState {
	text: string;
	onClose: () => void;
}

function NoticeHost({ state, metrics }: OverlayChannelComponentProps<NoticeState>) {
	return (
		<View style={{ flex: 1 }} pointerEvents="box-none" collapsable={false}>
			<View
				style={{ marginTop: metrics.insets.top + 56 }}
				pointerEvents="box-none"
				collapsable={false}
			>
				{/* Android Text 默认 pointerEvents="auto"，需透传时由 pointerEvents="none" 的 View 包裹 */}
				<View pointerEvents="none" collapsable={false}>
					<Text>{state.text}</Text>
				</View>
				<Pressable onPress={state.onClose}>
					<Text>关闭</Text>
				</Pressable>
			</View>
		</View>
	);
}

export const noticeChannel = createOverlayChannel<NoticeState>({
	key: '__overlay_notice__',
	component: NoticeHost,
	passThroughTouches: true,
	zIndex: OverlayZIndex.NOTICE,
});
```

## 关键约束与最佳实践

- **不要在 Overlay 内包 `SafeAreaProvider`**：Fabric 下 `SafeAreaProvider` 会丢失 `pointerEvents` 导致整屏吞触摸；请直接使用 `useOverlayMetrics()` 或 `createOverlayChannel` 传入的 `metrics`。
- **不要在 Overlay 根层套全屏 `GestureHandlerRootView`**：普通点击直接使用 RN 原生 `Pressable` / Responder；仅在局部拖拽组件（如悬浮球本体）上就近包裹 `GestureHandlerRootView`。
- **退场动画推荐使用 Reanimated**，并在卸载时 `cancelAnimation`，等待退场动画完成后再调用 `hide()`。

详细架构与业务迁移说明见 [docs/overlay-architecture.md](../../docs/overlay-architecture.md)。
