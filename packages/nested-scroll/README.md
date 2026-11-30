# NestedScrollView

`NestedScrollView` 是一个 React Native 原生 UI 组件。

主要用来实现如下结构的视图：

![README-2023-10-30-15-06-11](https://raw.githubusercontent.com/sdcxtech/react-native-troika/master/packages/nested-scroll/docs/assets/struct.png)

最外层是一个可纵向滚动的视图，也就是我们的 `NestedScrollView`，它的子组件由一个头部和一个内容视图组成。

只有一个列表时，内容视图可以直接使用 `FlatList`、`FlashList` 或 `ScrollView`；需要切换多个列表时，再使用 `PagerView` 或设置了 `horizontal` 属性的 `ScrollView`。

内容视图也可以是 `WebView` 等其它可纵向滚动的视图。

`NestedScrollView` 的作用是协调最里层和最外层可滚动视图之间的（纵向）滚动，使得滚动体验更加流畅。

|                                                                                                                                             |                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://raw.githubusercontent.com/sdcxtech/react-native-troika/master/packages/nested-scroll/docs/assets/sticky.gif" width="320"> | <img src="https://raw.githubusercontent.com/sdcxtech/react-native-troika/master/packages/nested-scroll/docs/assets/parallax.gif" width="320"> |

## 版本兼容

| 版本 | RN 版本 | RN 架构 |
| ---- | ------- | ------- |
| 0.x  | < 0.82  | 旧架构  |
| 1.x  | >= 0.82 | 新架构  |

## Installation

```sh
yarn add @sdcx/nested-scroll @sdcx/coordination
# &
cd ios && pod install
```

> 注意：`1.1.0` 起本包依赖原生协同包 `@sdcx/coordination`。由于 React Native autolinking 默认仅扫描宿主工程 `package.json` 的直接依赖，请务必将 `@sdcx/coordination` 一并安装，否则 Android 将找不到 `:sdcx_coordination`、iOS `pod install` 将找不到 `SDCXCoordination`。

## Usage

`NestedScrollView` 在使用上比较简单

```tsx
import { NestedScrollView, NestedScrollViewHeader } from '@sdcx/nested-scroll';

const App = () => {
  return (
    <NestedScrollView>
      <NestedScrollViewHeader stickyHeaderBeginIndex={1}>
        <Image />
        <TabBar />
      </NestedScrollViewHeader>
      <FlatList nestedScrollEnabled />
    </NestedScrollView>
  );
};
```

需要在多个列表之间切换时，再将它们放入 `PagerView` 或横向 `ScrollView`：

```tsx
<NestedScrollView>
  <NestedScrollViewHeader>...</NestedScrollViewHeader>
  <PagerView>
    <FlatList nestedScrollEnabled />
    <ScrollView nestedScrollEnabled />
  </PagerView>
</NestedScrollView>
```

> :exclamation: :exclamation: :exclamation:
> Android 是基于 [NestedScrolling API](https://developer.android.com/reference/androidx/core/view/NestedScrollingChild) 实现的。
>
> <h3>请记得为你的列表开启 `nestedScrollEnabled` 属性。</h3>
>
> :exclamation: :exclamation: :exclamation:

## 问题记录

- [iOS：与 PagerView 组合首次打开内容空白（2026-10-04）](./docs/issues/2026-10-04-pager-initial-blank.md)：已修复 iOS Fabric 内容高度回填后的布局失效传播，已合入 `1.0.9` 及以上版本。

## 跨包协同

`1.1.0` 起已接入 `@sdcx/coordination`，双端实现 `SDCXScrollableComposite` / `ScrollableComposite`（iOS 额外实现 `SDCXOverscrollObserver`），可与 `@sdcx/pull-to-refresh`、`@sdcx/bottom-sheet` 及 `@sdcx/keyboard-insets` 统一协调滚动、越界与焦点入镜。详见 [滚动协同协议](../../docs/scroll-coordination-protocol.md)。

## API

### NestedScrollView

`NestedScrollView` 只有两个属于自己的属性

- `bounces`：仅限于 iOS 平台，用于设置 `NestedScrollView` 是否有弹性，默认为 `false`。一旦设置为 `true`，最内层可滚动视图将失去弹性。

- `contentContainerStyle`：仅限于 Android 平台，用于设置 `NestedScrollView` 的 contentView 的样式。

#### Ref 方法（`NestedScrollViewRef`）

- `scrollToTop(options?: { animated?: boolean })`：将外层 `NestedScrollView` 及当前活跃的内层可滚动视图一并滚动回顶部，`animated` 默认为 `true`。

  ```tsx
  import React, { useRef } from 'react';
  import { NestedScrollView, type NestedScrollViewRef } from '@sdcx/nested-scroll';

  const scrollRef = useRef<NestedScrollViewRef>(null);
  // 滚动回顶部
  scrollRef.current?.scrollToTop({ animated: true });
  ```

### NestedScrollViewHeader

- `stickyHeaderBeginIndex`，它表示从第几个子组件开始，子组件将会被固定在顶部。

- `stickyHeaderHeight`，它表示 header 多高的区域将会被固定在顶部，优先级高于 `stickyHeaderBeginIndex`。

- `onScroll`， 是一个回调函数，可用于实现头部视图的视差效果。

  ```ts
  type OnScroll = (event: {
    nativeEvent: {
      contentOffset: {
        x: number;
        y: number;
      };
    };
  }) => void;
  ```
