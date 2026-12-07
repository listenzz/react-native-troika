## 单元测试规则

- 不要写单元测试

## Metro 调试端口规则

- 本项目 Metro 固定使用端口 `8083`（不要使用默认 `8081`，避免与其他项目端口冲突）。
- 启动 Metro、检查在线状态或运行调试命令时统一使用 `8083`：`yarn start`（或显式带 `--port 8083`）、`yarn ios`、`yarn android`；服务健康检查地址为 `http://127.0.0.1:8083/status`。
- Android 调试端口转发使用 `adb -s <serial> reverse tcp:8083 tcp:8083`（`<serial>` 通过 `android emulator list --long` 按 `MyUiDemo_Pixel_3a_API_36` 解析）；Gradle / Android Studio 构建通过 `android/gradle.properties` 的 `reactNativeDevServerPort=8083` 写入 `react_native_dev_server_port`。
- iOS 调试因默认链接预编译 `React-Core-prebuilt`（其内部 `kRCTBundleURLProviderDefaultPort` 固定为 `8081`），Debug 构建由 Xcode `Bundle React Native code and images` 阶段写入 `ip.txt`（模拟器 `localhost:8083`，真机 `<本机IP>:8083`），并在 Scheme 与构建配置中设置 `RCT_METRO_PORT=8083`。

## 专属调试模拟器规则

为避免与本机其他并行项目（如 `hybrid-navigation`、`ldmower` 默认复用的 `iPhone 17 Pro` 与 AVD `ANTHBOT_Pixel_3a_API_36`）发生设备抢占，本项目固定使用以下专属模拟器：

- **iOS 专属模拟器**：`MyUiDemo iPhone 17 Pro`（UDID：`7508A1FE-51E0-4C5B-B494-D4624ED4176E`，iOS 27.2）。
  - 启动与调试：`xcrun simctl boot 7508A1FE-51E0-4C5B-B494-D4624ED4176E`、`yarn ios -- --udid 7508A1FE-51E0-4C5B-B494-D4624ED4176E`（或 `npx react-native run-ios --port 8083 --no-packager --udid 7508A1FE-51E0-4C5B-B494-D4624ED4176E`）。
  - UI 检查与交互统一显式传 `--udid 7508A1FE-51E0-4C5B-B494-D4624ED4176E`。
- **Android 专属模拟器**：AVD `MyUiDemo_Pixel_3a_API_36`（默认通过 `android emulator start --headless` 后台启动，使 **Android Device Hub** 面板正常识别为 `Online` 并提供 Mirror）。
  - 启动命令：`~/.local/bin/android emulator start --headless MyUiDemo_Pixel_3a_API_36`
  - 端口转发、安装与交互统一先通过 `android emulator list --long`（或 `adb -s <serial> shell getprop ro.boot.qemu.avd_name`）解析 `MyUiDemo_Pixel_3a_API_36` 的实际 `<serial>`，再显式指定 `-s <serial>` / `--device <serial>`（如 `adb -s <serial> reverse tcp:8083 tcp:8083`、`adb -s <serial> install -r android/app/build/outputs/apk/debug/app-debug.apk`、`android layout --device <serial>`），不要操作归属其他项目 AVD 的模拟器。
