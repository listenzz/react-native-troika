# SDCX 跨包键盘协同架构（`@sdcx/coordination`）

本文档说明 `@sdcx/coordination` 为 `@sdcx/keyboard-insets` 与可承载输入表单的原生容器（当前为 `@sdcx/bottom-sheet`）提供的强类型键盘避让委派契约。

## 设计约束

- **与滚动协同正交**：滚动/手势仲裁走 `ScrollCoordination`，键盘几何避让走本契约，两者仅通过 `FocusVisibilityHelper` / `ensureViewVisible` 单向协作。
- **编译期强类型共享契约**：
  - **iOS**：由 `SDCXCoordination` Pod 暴露 `<SDCXCoordination/SDCXKeyboardCoordination.h>`，定义 `SDCXKeyboardInsetHost` 协议与 `SDCXKeyboardCoordinationDidChangeNotification`。
  - **Android**：由 `:sdcx_coordination`（`com.sdcx.coordination`）提供 `KeyboardInsetHost` 接口、不可变值对象 `KeyboardInsetPayload` 以及 `KeyboardCoordination` 查询与派发工具。

## 契约定义（`SDCXKeyboardInsetHost` / `KeyboardInsetHost`）

| 能力 | iOS Selector | Android 接口方法 | 语义 |
| --- | --- | --- | --- |
| 是否承接键盘避让 | `sdcx_acceptsKeyboardInset` | `acceptsKeyboardInset()` | `true` 表示由该容器原生承接底部键盘避让（如 `BottomSheet` 开启 `keyboardBehavior="lift"`）；外层 `KeyboardInsetsView` 自动跳过自身 `translationY`，杜绝双重避让 |
| 终态纵向位移差 | `sdcx_settledVerticalOffsetDelta` | `getSettledVerticalOffsetDelta()` | 返回容器动画停稳后 `targetTop - currentTop`（iOS 单位 pt，Android 单位 px；向上运动为负）。供 `KeyboardInsetsView` 在 `BottomSheet` 打开动画期间发生 `autoFocus` 时按终态几何计算 `edgeBottom` |
| 应用键盘避让 | `sdcx_applyKeyboardInset:keyboardHeight:extraHeight:focusView:transitioning:` | `applyKeyboardInset(KeyboardInsetPayload)` | 将键盘高度合入可用底部区；展开态下若内容超高则由容器的 `BottomSheetKeyboardInsetManager` 补偿子滚动视图底部内边距，并调用 `ensureViewVisible` 将焦点滚入可视区 |
| 避让策略变更通知 | `SDCXKeyboardCoordinationDidChangeNotification` | `ViewCompat.requestApplyInsets(this)` | 容器在键盘已展开时动态切换 `acceptsKeyboardInset` 时触发外层 `KeyboardInsetsView` 重新确定避让宿主 |

## 协同规则

1. **避让委派与防双重偏移**：`KeyboardInsetsView` 处于 `auto` 模式时，沿 `focusView -> self` 向上查找最近的 `acceptsKeyboardInset == true` 宿主。命中时仅委派该宿主并将自身 `translationY` 保持为 `0`；未命中时退回经典 `translationY` 避让模式。
2. **终态补偿**：在经典 `translationY` 模式（含 `BottomSheet` 默认 `keyboardBehavior="none"`）下，`KeyboardInsetsView` 累加 `focusView -> self` 链路上的 `settledVerticalOffsetDelta`，按停稳位置扣减 `edgeBottom`，消除弹层展开动画与 `autoFocus` 的竞态偏移。
3. **复合滚动入镜**：需要滚动暴露焦点输入框时，统一调用 `SDCXEnsureViewVisibleInContainer` / `FocusVisibilityHelper.ensureViewVisibleInContainer`（优先委托 `NestedScrollView`、`PullToRefresh`、`BottomSheet`，未命中再降级到标准滚动视图）。
