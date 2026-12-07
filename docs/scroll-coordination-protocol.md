# SDCX 跨包滚动协同架构（`@sdcx/coordination`）

本文档说明 `@sdcx/coordination` 为 `@sdcx/bottom-sheet`、`@sdcx/nested-scroll`、`@sdcx/pull-to-refresh`、`@sdcx/pager-view` 以及消费端 `@sdcx/keyboard-insets` 提供的强类型滚动协同契约与无状态原语。

## 架构分层

- **单一共享契约层（`@sdcx/coordination`）**：
  - **iOS**：`SDCXCoordination` Pod 暴露公开头文件 `<SDCXCoordination/SDCXScrollCoordination.h>`，定义细粒度 `@protocol` 与无状态辅助函数。
  - **Android**：`:sdcx_coordination`（包名 `com.sdcx.coordination`）提供编译期强类型 Java Interface 与工具类；60–120fps 滚动/惯性热路径继续直接复用 AndroidX `NestedScrollingParent3` / `NestedScrollingChild3`。
- **零业务状态**：`@sdcx/coordination` 不含任何组件 View、状态机、动画驱动或 Fabric ShadowNode。

## 细粒度契约接口

| 契约接口（iOS / Android） | 核心方法 | 实现方 | 消费方 |
| --- | --- | --- | --- |
| `SDCXScrollableComposite` / `ScrollableComposite` | `sdcx_activeScrollView` / `getActiveScrollableView()`<br>`sdcx_canScrollVertically:` / `canCompositeScrollVertically(int)`<br>`sdcx_isContentFillViewport` / `isCompositeContentFillViewport()`<br>`sdcx_scrollToTopAnimated:` / `scrollCompositeToTop(boolean)`<br>`sdcx_ensureViewVisible:extraBottom:animated:` / `ensureViewVisible(View, int)` | `NestedScrollView`、`PullToRefresh`、`BottomSheet`、`PagerView` | `PullToRefresh`、`BottomSheet`、`NestedScrollView`、`KeyboardInsets` |
| `SDCXOverscrollOwner` / `OverscrollOwner` | `sdcx_overscrollOwnership` / `getOverscrollOwnership()`（位掩码：`NONE = 0`、`TOP = 1`、`BOTTOM = 2`）<br>`sdcx_overscrollHandledExternally` / `isOverscrollHandledExternally()`（`true` 为外部容器平移模式；`false` 仅用于 iOS `<RefreshControl>` 的 `RNPullToRefreshScrollAdapter` 内部 `contentInset` 兼容模式） | `PullToRefresh`、iOS `RNPullToRefreshHeader`（standalone adapter 模式） | `NestedScrollView`、`BottomSheet` |
| `SDCXOverscrollObserver`（仅 iOS） | `sdcx_ancestorOverscrollOwnershipDidChange` | `RNNestedScrollView` | `RNPullToRefresh` |
| `SDCXDragPriorityContainer` / `DragPriorityContainer` | `sdcx_canContainerDragInDirection:` / `canContainerDragInDirection(int)`（`> 0` 优先消费上滑，`< 0` 中途态优先消费下滑） | `BottomSheet` | `PullToRefresh` |
| `SDCXGestureClaimParticipant` / `GestureClaimParticipant` | `sdcx_gestureClaimPolicy` / `getGestureClaimPolicy()`（`DEFAULT = 0`、`EXCLUSIVE_VERTICAL = 1`、`HORIZONTAL_PREFERRED = 2`） | `PagerView`（水平模式声明 `HORIZONTAL_PREFERRED`）、`WheelPicker` 及自定义排他/横向容器（iOS 额外内置 `UIPickerView` 兜底识别） | `NestedScrollView`、`PullToRefresh`、`BottomSheet`、`PagerView` |

## 共享无状态原语

- **`SDCXScrollableLookup` / `ScrollableLookup`**：视口可见性检查与可见纵向滚动视图探测。
- **`SDCXFocusVisibilityHelper` / `FocusVisibilityHelper`**：优先委托最外层 `ScrollableComposite`，未命中时统一回退标准 `UIScrollView` / `ScrollView` / `ScrollingView` 滚动入镜。
- **`SDCXReactTouchCanceller`（仅 iOS）**：查找 `RCTSurfaceView` 并取消 `RCTSurfaceTouchHandler` 触摸。
- **`HitTestHelper`（仅 Android）**：处理 `PointerEvents` 与子视图矩阵逆变换的坐标命中。

## 纵向手势与越界裁决优先级

1. **排他与横向声明优先**：触摸点命中 `EXCLUSIVE_VERTICAL`（如 `WheelPicker`）时，所有外层容器一律不拦截、不观察其滚动；命中 `HORIZONTAL_PREFERRED`（含 `BottomSheet` 兼容的 `sdcx-pan-axis:horizontal:`）时按横向协同仲裁。
2. **上滑顺序**：未达 `expanded` 的 `BottomSheet` → 未吸顶的 `NestedScrollView` Header → 活跃纵向滚动列表 → `PullToRefresh` Footer 加载。
3. **下滑顺序**：已拉开偏移的 `PullToRefresh` → 活跃纵向滚动列表 → `NestedScrollView` 展开 Header → 顶部越界裁决：
   - 若 `BottomSheet` 已 `expanded` 且触摸点位于声明了 `OVERSCROLL_TOP` 的 `PullToRefresh` 内，顶部越界优先交给 `PullToRefresh` 下拉刷新；
   - 若触摸点位于非刷新区（抓手/标题栏）或内部无 `OVERSCROLL_TOP`，顶部越界交给 `BottomSheet` 下拉收起。

## 演进规则

- 保持接口隔离：新增跨包能力优先抽象为独立小接口，或向已有接口提供安全默认实现（iOS `@optional` / Java `default`）。
- 仅收口跨 2 个及以上包复用的无状态原语到 `@sdcx/coordination`，不在其中引入业务状态或组件依赖。
