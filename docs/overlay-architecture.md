# `@sdcx/overlay` 顶层架构设计说明

本文档记录 `@sdcx/overlay` 的**单常驻宿主 Surface + JS 统一浮层管理**架构、双端原生契约与业务迁移要点。

## 1. 职责边界

- **`hybrid-navigation.showModal`**：承载需要独立导航会话、返回结果、键盘避让与复杂表单交互的弹层。
- **`@sdcx/overlay`**：承载跨页面存活、无导航上下文、且需稳定浮于页面与 `showModal` 之上的全局浮层（Toast、全局阻断 Loading、Alert、常驻提示条、悬浮入口等）。

## 2. 架构设计：原生单宿主 + JS 单树编排

原生层不再为每个浮层实例反复创建和销毁独立的 Fabric `ReactSurface`，而是收敛为极简的单一顶层宿主：

| 维度 | iOS | Android |
| --- | --- | --- |
| 宿主容器 | 单一按需显隐的非-key `RNOverlayWindow`（`UIWindowLevelNormal + 0.5`） | `DecorView` 顶层的单一 `OverlayHostContainer` |
| 宿主 Surface | 单一懒加载常驻 `RNOverlayHostingView`（继承 `RCTSurfaceHostingView`），承载 `__sdcx_overlay_root__` | 单一懒加载常驻 `OverlayRootView` + `ReactSurface`，承载 `__sdcx_overlay_root__` |
| 显隐控制 | 无活跃浮层时 `window.hidden = YES`，不销毁 Surface | 无活跃浮层时 `hostContainer.setVisibility(View.GONE)`，不触发 detach/stop |
| 销毁时机 | 仅在 `RNOverlayModule.invalidate`（RN 重载/释放）时停止唯一 Surface | 仅在 `onHostDestroy` / Activity 切换 / `invalidate` 时安全停止并重建唯一 Surface |
| 多浮层与层级 | 全部由 JS `OverlayRoot` 在单棵 React 树中按 `(zIndex, sequence)` 排序渲染 | 同左 |

原生 TurboModule 契约仅保留 3 项：

- `setHost(moduleName, visible, passThroughTouches)`：控制顶层容器显隐与阻断态（首次 `visible = true` 时懒创建唯一 Surface）。
- `getMetrics()`：同步读取当前窗口 `{ frame, insets }` 快照。
- `onMetricsChange`：宿主容器布局或安全区变化时推送最新指标。

推荐语义层级常量 `OverlayZIndex`：

- `NOTICE = 100`：常驻动态提示条
- `BLOCKING = 200`：全局阻断等待、顶层 Alert
- `TOAST = 300`：短时结果提示（始终浮于 Loading 与提示条之上）
- `SYSTEM = 400`：悬浮球、调试入口等系统级浮层

## 3. 触摸穿透与窗口指标

- **触摸穿透契约**：
  - 只要当前活跃浮层中存在任一 `passThroughTouches: false` 的条目，原生宿主层即进入阻断态（`passThroughTouches = false`），即使首帧尚未提交也不会穿透到底层页面。
  - 当所有活跃浮层均允许穿透时，原生宿主层进入透传态（`passThroughTouches = true`），双端按标准 RN `pointerEvents` 语义将未命中交互子视图的触摸透传给底层页面或 `showModal`。
  - 禁止在 Overlay 根部包裹 `SafeAreaProvider` 或全屏 `GestureHandlerRootView`；Android `<Text>` 如需透传需由 `pointerEvents="none"` 的 `<View>` 包裹。
- **窗口指标**：
  - iOS 由 `RNOverlayRootViewController` 监听 `viewSafeAreaInsetsDidChange` / `viewDidLayoutSubviews`（首帧回退主窗口安全区避免闪跳为 0）。
  - Android 由 `OverlayHostContainer` 监听非消费型 `OnApplyWindowInsetsListener`（合并 `statusBars | navigationBars | displayCutout | captionBar`）与 `OnLayoutChangeListener`。
  - JS 侧 `useOverlayMetrics()` 基于 `useSyncExternalStore` 直接订阅，零原生包装视图。

## 4. Android 返回键仲裁

React Native 与 `hybrid-navigation` 的 `ReactAppCompatActivity`（包括 Android 13+ / targetSdk 36+ 预测性返回）都会将系统返回事件统一路由到 JS `BackHandler`。JS 浮层存储层仅在存在 `interceptBack: true` 浮层时将单个 `BackHandler` 监听器置于栈顶，按 `(zIndex, sequence)` 精准派发给最高层级的阻断浮层，原生侧无需劫持 `Window.Callback` 或维护额外分发器。

## 5. 业务迁移要点（以 `ldmower` 为例）

1. **直接展示组件或使用 `createOverlayChannel`**：不再需要为每个浮层注册 `AppRegistry.registerComponent`、维护 `propsMap` 或自建 `ready` 延迟释放状态机。
2. **直接使用 `useOverlayMetrics()`**：移除依赖 `SafeAreaContextHOC` 的跨 Surface 指标旁路。
3. **显式拆分通道层级**：提示条使用 `OverlayZIndex.NOTICE`（100），Loading 使用 `OverlayZIndex.BLOCKING`（200）+ `interceptBack: true`，Toast 使用 `OverlayZIndex.TOAST`（300）。
4. **移除手动 Android 覆盖**：删除 `react-native.config.js` 中对 `@sdcx/overlay` 的 `packageInstance` 覆盖配置。
