# `@sdcx/coordination`

纯原生跨包协同契约与无状态原语包，为 `@sdcx/nested-scroll`、`@sdcx/pull-to-refresh`、`@sdcx/bottom-sheet` 与 `@sdcx/keyboard-insets` 提供编译期强类型接口和公共视图原语。

- **iOS**：`SDCXCoordination` Pod，公开 `<SDCXCoordination/SDCXCoordination.h>`、`<SDCXCoordination/SDCXScrollCoordination.h>`、`<SDCXCoordination/SDCXKeyboardCoordination.h>`。
- **Android**：`com.sdcx.coordination` Gradle 库（`:sdcx_coordination`），无 ViewManager/TurboModule 注册，仅提供接口与无状态工具类。

详见仓库文档：[scroll-coordination-protocol.md](../../docs/scroll-coordination-protocol.md) · [keyboard-coordination-protocol.md](../../docs/keyboard-coordination-protocol.md)。
