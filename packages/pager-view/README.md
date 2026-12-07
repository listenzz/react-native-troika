# `@sdcx/pager-view`

基于 React Native 新架构（Fabric，RN ≥ 0.82）的零第三方原生依赖分页容器，原生接入 [`@sdcx/coordination`](../coordination/README.md)。

- **iOS**：纯 UIKit `UIScrollView`（零 `UIViewController` / `UIPageViewController` / SwiftUI 壳层），支持全宽 `pageMargin`、原生 `pagingEnabled` 物理吸附、`hybrid-navigation` 边缘侧滑放行、Fabric 渐进挂载 `initialPage` 兑现，以及 `Animated.event(useNativeDriver: true)` + Reanimated `useEvent` 双路事件派发。
- **Android**：纯 Java 自定义 `ViewGroup`（零 `Fragment` / `ViewPager2` / `RecyclerView` 适配器），基于 `OverScroller` + `VelocityTracker` + `EdgeEffectCompat`，内置递归子视图滚动探测、`requestDisallowInterceptTouchEvent` 边缘无跳变交接与原生软键盘收起。
- **跨包协同**：双端实现 `ScrollableComposite`（活跃滚动探测严格限定在当前页）与 `GestureClaimParticipant`（水平模式声明 `HORIZONTAL_PREFERRED`），可与 `@sdcx/nested-scroll`、`@sdcx/pull-to-refresh`、`@sdcx/bottom-sheet`、`@sdcx/keyboard-insets` 及 `@sdcx/pdf-viewer` 无缝组合。

## 安装

```sh
yarn add @sdcx/pager-view @sdcx/coordination
# iOS
bundle exec pod install --project-directory=ios
```

> React Native autolinking 默认仅扫描宿主 `package.json` 的直接依赖，请将 `@sdcx/coordination` 一并作为直接依赖安装。

## 基本用法

```tsx
import React, { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PagerView from '@sdcx/pager-view';

export function Example() {
	const pagerRef = useRef<PagerView>(null);

	return (
		<PagerView
			ref={pagerRef}
			style={styles.pager}
			initialPage={0}
			pageMargin={12}
			overdrag
			keyboardDismissMode="on-drag"
			onPageSelected={e => console.log('selected:', e.nativeEvent.position)}
		>
			<View key="1" style={styles.page}>
				<Text>Page 1</Text>
			</View>
			<View key="2" style={styles.page}>
				<Text>Page 2</Text>
			</View>
		</PagerView>
	);
}

const styles = StyleSheet.create({
	pager: { flex: 1 },
	page: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
```

## Props

| 属性 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `initialPage` | `number` | `0` | 初始页码（0-based），支持 Fabric 分批挂载延迟兑现 |
| `scrollEnabled` | `boolean` | `true` | 是否允许手势翻页 |
| `pageMargin` | `number` | `0` | 相邻页间距（pt / dp），由原生 Slot 间距承接，不压缩页面宽度 |
| `orientation` | `'horizontal' \| 'vertical'` | `'horizontal'` | 分页方向 |
| `layoutDirection` | `'ltr' \| 'rtl' \| 'locale'` | `'locale'` | 布局方向，`'locale'` 自动跟随 `I18nManager.isRTL` |
| `overdrag` | `boolean` | `false` | 首尾边界弹性拖拽（iOS `bounces`；Android 阻尼回弹），受 `overScrollMode` 约束 |
| `overScrollMode` | `'auto' \| 'always' \| 'never'` | `'auto'` | 边界越界策略：`'auto'` 仅多页生效（Android `overdrag={false}` 时启用系统 `EdgeEffect`），`'always'` 单页也生效，`'never'` 禁用边界拉扯/拉伸（嵌套让位建议显式设 `'never'`） |
| `keyboardDismissMode` | `'none' \| 'on-drag'` | `'none'` | 拖动开始时双端原生自动收起软键盘 |
| `onPageScroll` | `(e: PagerViewOnPageScrollEvent) => void` | — | 连续滚动进度 `{ position, offset }`，`position + offset` 连续等于浮点页码 |
| `onPageSelected` | `(e: PagerViewOnPageSelectedEvent) => void` | — | 选中页变更 `{ position }`（停稳时在 `pageScrollState="idle"` 之后派发） |
| `onPageScrollStateChanged` | `(e: PageScrollStateChangedNativeEvent) => void` | — | 滚动状态流转：`'idle' \| 'dragging' \| 'settling'` |

## 实例方法（`ref`）

- `setPage(selectedPage: number)`：平滑动画切换到指定页。
- `setPageWithoutAnimation(selectedPage: number)`：无动画立即切换到指定页。
- `setScrollEnabled(scrollEnabled: boolean)`：命令式切换手势滚动开关（不触发 React 重渲染）。

## 动画驱动

- **RN `Animated`**：`Animated.createAnimatedComponent(PagerView)` + `Animated.event(..., { useNativeDriver: true })`。
- **Reanimated**：`Reanimated.createAnimatedComponent(PagerView)` + `useEvent(..., ['onPageScroll' | 'onPageSelected' | 'onPageScrollStateChanged'])`。
