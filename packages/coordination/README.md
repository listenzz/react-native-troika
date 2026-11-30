# `@sdcx/coordination`

纯原生跨包协同契约与无状态原语包，为 `@sdcx/nested-scroll`、`@sdcx/pull-to-refresh`、`@sdcx/bottom-sheet` 与 `@sdcx/keyboard-insets` 提供编译期强类型接口和公共视图原语。

- **iOS**：`SDCXCoordination` Pod，公开 `<SDCXCoordination/SDCXCoordination.h>`、`<SDCXCoordination/SDCXScrollCoordination.h>`、`<SDCXCoordination/SDCXKeyboardCoordination.h>`。
- **Android**：`com.sdcx.coordination` Gradle 库（`:sdcx_coordination`），无 ViewManager/TurboModule 注册，仅提供接口与无状态工具类。

## 安装

```bash
yarn add @sdcx/coordination
# iOS
cd ios && pod install
```

> React Native autolinking 默认仅扫描宿主应用 `package.json` 的直接依赖，不会自动链接传递原生依赖。因此当项目安装 `@sdcx/nested-scroll`（`>= 1.1.0`）、`@sdcx/pull-to-refresh`（`>= 1.2.0`）、`@sdcx/bottom-sheet`（`>= 1.1.0`）或 `@sdcx/keyboard-insets`（`>= 1.1.0`）时，必须将 `@sdcx/coordination` 作为直接依赖一并安装，否则 Android 侧将找不到 `:sdcx_coordination`，iOS 侧 `pod install` 也会找不到 `SDCXCoordination`。

详见仓库文档：[scroll-coordination-protocol.md](../../docs/scroll-coordination-protocol.md) · [keyboard-coordination-protocol.md](../../docs/keyboard-coordination-protocol.md)。
