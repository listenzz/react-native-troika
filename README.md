# React Native 原生 UI 组件

本仓库包含一系列原生组件：

## 版本兼容

| 版本 | RN 版本 | 新旧架构 |
| ---- | ------- | -------- |
| 0.x  | < 0.82  | 旧架构   |
| 1.x  | >= 0.82 | 新架构（`nested-scroll`、`pull-to-refresh`、`bottom-sheet`、`keyboard-insets`、`pager-view` 已接入 `@sdcx/coordination`） |
| 2.x  | >= 0.82 | 新架构（`@sdcx/overlay` 2.x 升级为单常驻宿主 Surface + JS 统一浮层管理） |

## 架构与协同文档

- [滚动协同协议（`@sdcx/coordination`）](./docs/scroll-coordination-protocol.md)：跨包滚动、手势优先级与越界裁决契约。
- [键盘协同协议（`@sdcx/coordination`）](./docs/keyboard-coordination-protocol.md)：`KeyboardInsetsView` 与 `BottomSheet` 的键盘避让委派契约。
- [`@sdcx/overlay` 顶层架构设计说明](./docs/overlay-architecture.md)：单常驻宿主 Surface、分层排序、窗口指标与返回键仲裁。

## 库

### [Coordination (`@sdcx/coordination`)](./packages/coordination/README.md)

纯原生跨包协同契约与无状态原语包，为 `@sdcx/nested-scroll`、`@sdcx/pull-to-refresh`、`@sdcx/bottom-sheet`、`@sdcx/pager-view` 与 `@sdcx/keyboard-insets` 提供编译期强类型接口和公共视图原语。

> 注意：React Native autolinking 默认仅扫描宿主工程 `package.json` 的直接依赖。安装上述任一组件（`1.1+` / `1.2+`）时，请将 `@sdcx/coordination` 一并作为直接依赖安装并重新执行 `pod install` / 构建 Android。

### [NestedScrollView](./packages/nested-scroll/README.md)

用于实现嵌套滚动，使用简单。可以和 PagerView，TabView 等组合使用。

<img src="./packages/nested-scroll/docs/assets/struct.png">

### [PullToRefresh](./packages/pull-to-refresh/README.md)

提供了在 React 层自定义下拉刷新的能力。

<img src="./packages/pull-to-refresh/docs/assets/separated.gif" width="320">

### [BottomSheet](./packages/bottom-sheet/README.md)

将 Android 的 [BottomSheetBehavior](https://developer.android.com/reference/com/google/android/material/bottomsheet/BottomSheetBehavior) 迁移到了 React Native 中，在 API 设计上也尽量和 Android 保持一致，同时支持 iOS。主要组件已支持新架构，支持 RN 0.82 及以上，已发布 1.x 版本。

<img src="./packages/bottom-sheet/docs/assets/pagerview.gif" width="320">

### BottomSheet 顶层协同演示

进入 **BottomSheet → BottomSheet 顶层协同演示**，体验 `BottomSheet`、`NestedScrollView`、`PullToRefresh`、`WheelPicker` 与 `KeyboardInsetsView`（`keyboardBehavior="lift"`）的跨包原生协同，源码见 [BottomSheetCoordination](./demo/bottom-sheet/BottomSheetCoordination/index.tsx)。

### BottomSheet 高度过渡演示

进入 **BottomSheet → BottomSheet + Animated Height**，切换长短内容、比较动画开关、验证固定底栏与限高滚动。演示用 `BottomModal` 通过 `animateContentHeight`、`footer`、`background` 组合共享内容高度组件；详见 [组件用法与原生重建说明](./packages/bottom-sheet/README.md#内容高度过渡)。

### [PagerView (`@sdcx/pager-view`)](./packages/pager-view/README.md)

基于 React Native 新架构（Fabric）的零第三方原生依赖无重壳分页容器：iOS 使用纯 UIKit `UIScrollView`（无 `UIViewController` / SwiftUI 壳层），Android 使用纯 Java 自定义 `ViewGroup`（无 `Fragment` / `ViewPager2` 适配器），并原生实现 `@sdcx/coordination` 的 `ScrollableComposite`（活跃页精准定位）与 `GestureClaimParticipant`（`HORIZONTAL_PREFERRED`），原生支持全宽 `pageMargin`、Fabric 渐进挂载 `initialPage` 兑现、`Animated.event(useNativeDriver: true)` 与 Reanimated `useEvent`。

进入 **PagerView**，可体验基础分页与 `Animated` 联动、非零 `initialPage` 与动态增删页、Reanimated Worklet 实时驱动，以及嵌套横滑仲裁与垂直分页，源码见 [demo/pager-view](./demo/pager-view/Home.tsx)。

### SwipePager 演示

首页 **SwipePager** 展示相邻卡片、整页图片、跟手分页点及按钮切换。整页图片在离场时缩小至 94%，入场时恢复至原尺寸。进入 **BottomSheet → BottomSheet + SwipePager**，可从图片区域左右翻页、上下拖动面板，并与同屏普通纵向滑块比对；滑块无需弹层专用包装。

通用组件位于 [demo/components/SwipePager](./demo/components/SwipePager/index.tsx)，示例位于 [demo/swipe-pager](./demo/swipe-pager/index.tsx)。它使用 Gesture Handler Pan + Reanimated，与演示项目已有的 PagerView 示例并存，不是新增的 npm 包。运行方式仍是 `yarn start` 后启动 iOS / Android 调试应用；Bottom Sheet 的手势修正涉及原生代码，已有应用需要重新构建。

### [ActivityIndicator](./packages/activity-indicator/README.md)

在 Android 上实现了和 iOS 类似的菊花组件。

<img src="./packages/activity-indicator/docs/assets/activity.png" width="320">

### [ImageCropView (`@sdcx/image-crop`)](./packages/image-crop/README.md)

基于 React Native 新架构的轻量级图片裁剪组件（`2.x` 彻底移除 `TOCropViewController` 与 `uCrop` 第三方原生依赖）：原生侧收敛为零依赖 TurboModule（iOS `ImageIO`/`CoreGraphics`、Android `BitmapRegionDecoder` + `ExifInterface`，支持全后台 EXIF 校正、预览降采样与原图区域裁剪），交互层由 Reanimated + Gesture Handler 驱动，支持圆形头像、自由/定比矩形、主体检测初始框、90° 旋转动画与独立无 UI 裁剪 API。

### [KeyboardInsetsView](./packages/keyboard-insets/README.md)

KeyboardInsetsView 是一个 React Native 原生 UI 组件，用于处理软键盘遮挡输入框的问题。自动模式下使用非常简单，不需要额外代码来处理键盘。

含输入框的 BottomSheet 由 `KeyboardInsetsView` 包住完整弹层，示例入口为 **BottomSheet / Keyboard Insets → BottomSheet + KeyboardInsetsView**。详见 [嵌套与额外避让规则](./packages/keyboard-insets/README.md#与-bottomsheet-组合)。

如果想要实现类似聊天界面那样的效果，也不在话下。

<img src="./packages/keyboard-insets/docs/assets/chat.gif" width="320">

### [Overlay](./packages/overlay/README.md)

`@sdcx/overlay` 是一个 React Native 新架构原生顶层浮层基础设施（`2.x` 起采用单一常驻宿主 Surface + JS 单树分层编排），支持 `zIndex` 排序、实时窗口指标（`useOverlayMetrics`）与 Android 返回键按层级仲裁，可用于实现 Alert、Toast、全局 Loading、动态提示条与 Hoverball 等顶层 UI。

进入 **Overlay → Overlay 协同与分层**，可验证多浮层 `zIndex` 排序、局部穿透、实时安全区与快速启停压测，源码见 [CoordinationScreen](./demo/overlay/CoordinationScreen.tsx)。

### [Blur (`@sdcx/blur`)](./packages/blur/README.md)

基于 React Native 新架构（Fabric + TurboModule）的零第三方原生依赖实时背景模糊与 iOS 26+ 液态玻璃组件：iOS 基于系统 `UIVisualEffectView` / `UIBlurEffect` / `UIGlassEffect` / `UIGlassContainerEffect`（支持 `UICornerConfiguration` 单侧圆角与 `pointerEvents="box-none"` 穿透），Android API 31+ 基于原生 `RenderNode` + `RenderEffect` GPU 管线（零 `.so` 增量、API 24–30 平滑半透明降级）。

进入 **Blur**，可体验实时材质与强度画廊、iOS 26+ 液态玻璃与多胶囊融合动画，以及吸顶导航栏、毛玻璃 `BottomSheet` 与 `@sdcx/overlay` 浮层协同，源码见 [demo/blur](./demo/blur/Home.tsx)。

### [Video (`@sdcx/video`)](./packages/video/README.md)

基于 React Native 新架构（Fabric）的原生视频播放组件：iOS 使用系统 `AVFoundation`（`AVPlayer` + `AVPlayerLayer`，零第三方 Pod），Android 使用官方 Jetpack AndroidX `Media3`（纯 Java 零 `.so`，天然满足 16KB 页对齐，复用 RN 内置 OkHttp3，默认 `TextureView` 兼容圆角/`PagerView`/动画），不依赖 Nitro 或 `expo-modules-core`，支持本地 `require()` 资产、离线 `file://`、在线 MP4 / HLS（`.m3u8` + 自定义 Headers）、精确 Seek 与不误伤背景音乐的音频焦点治理。

进入 **Video**，可体验内置 MP4/MOV 与在线流切换、Reanimated 跟手控制条与无缝全屏、引导页 `PagerView` 圆角静音循环、`@sdcx/file-system` 离线缓存协同播放以及异常片源容错恢复，源码见 [demo/video](./demo/video/VideoDemo.tsx)。

### [Audio (`@sdcx/audio`)](./packages/audio/README.md)

基于 React Native 新架构（TurboModule）的零第三方原生依赖跨端音频模块：iOS 仅链接系统 `AVFoundation` / `AudioToolbox` / `MediaPlayer` / `CoreMedia`，Android 仅使用系统 `MediaPlayer` / `SoundPool` / `MediaRecorder` / `AudioRecord` / 平台 `MediaSession` 与 `Notification.MediaStyle`（零 `.so` 增量，天然满足 16KB 页对齐，不引入 `media3`）。覆盖多实例音轨播放（本地/打包资产/HTTP/HLS、倍速保调与热切换）、同步触发低延迟短音效池（不打断背景音乐）、跨端 `M4A (AAC)` / `WAV (16-bit PCM)` 录音与实时分贝电平、微信式听筒路由切换及锁屏播控。

进入 **Audio**，可体验音轨播放与 Now Playing 锁屏播控、M4A/WAV 实时波形录音与听筒回放、多音叠加短音效池，以及音频路由监测、双实例混播与错误码边界自检，源码见 [demo/audio](./demo/audio/AudioDemo.tsx)。

### [PdfViewer (`@sdcx/pdf-viewer`)](./packages/pdf-viewer/README.md)

基于 React Native 新架构（Fabric）的零第三方原生依赖 PDF 阅读组件：iOS 使用系统 `PDFKit`，Android 使用系统 `PdfRenderer` 搭配自研单画布双层瓦片渲染引擎（天然满足 16KB 页对齐，零 `.so` 增量），支持双指焦点缩放、惯性拖拽、双击动画缩放、横竖屏旋转保持阅读位置与 `PagerView` 多实例手势仲裁。

进入 **PdfViewer**，可体验在线 PDF 缓存下载、14 页技术文档旋转保位、宽幅横向速查表 6x 瓦片缩放、混合尺寸/旋转页面、`PagerView` 双实例并列与异常文件容错恢复，源码见 [demo/pdf-viewer](./demo/pdf-viewer/PdfViewerDemo.tsx)。

### [FileSystem (`@sdcx/file-system`)](./packages/file-system/README.md)

基于 React Native 新架构（TurboModule）的零第三方原生依赖文件系统与前后台传输模块：iOS 使用 `NSFileManager` + `NSURLSession`（含系统后台会话 `nsurlsessiond` 与断点续传）+ `CommonCrypto`，Android 使用原生 I/O + 复用 RN 内置 OkHttp3 + 零依赖 `ForegroundService`（`dataSync`）与 HTTP `Range` 断点续传，支持后台线程原生 UTF-8/Base64 读写、覆盖式拷贝/移动、原生流式拼接与哈希、带 `AbortSignal` 与非 2xx 错误体捕获的原子下载、原始二进制流 `PUT` / `multipart` 上传，以及持久化后台任务管理与冷启动接管。

进入 **FileSystem**，可体验目录与存储空间查询、原子读写与 1.5 MB UTF-8 读耗时测速、原生 `concatFiles` + MD5/SHA-256、可取消下载、404 错误体与超时边界、Binary PUT / Multipart POST 流式上传，以及后台大文件下载暂停/续传、后台上传与单次 `background: true` 传输，源码见 [demo/file-system](./demo/file-system/FileSystemDemo.tsx)。

### [Archive (`@sdcx/archive`)](./packages/archive/README.md)

基于 React Native 新架构（TurboModule）的零第三方原生依赖流式归档与压缩模块：iOS 仅链接系统 `libz` 与 `Foundation`，Android 仅使用 JDK `java.util.zip` / `java.io`（零 `.so` 增量，天然满足 16KB 页对齐），支持 `zip`（含 ZIP64）、`gzip`（含多成员）、`tar`（POSIX ustar / GNU LongName / PAX）与单遍流式 `tar.gz`、魔数自动识别、免落盘 `listEntries`、`AbortSignal` 取消、进度回调以及 Zip/Tar Slip 与解压炸弹防护。

进入 **Archive**，可体验 ZIP/GZIP/TAR/TAR.GZ 往返与 SHA-256 校验、伪装 `.txt.zip` 后缀魔数识别、大文件进度与中途取消，以及路径穿越、解压炸弹、CRC 损坏与加密 ZIP 一键安全自检，源码见 [demo/archive](./demo/archive/ArchiveDemo.tsx)。

### [Share (`@sdcx/share`)](./packages/share/README.md)

基于 React Native 新架构（TurboModule）的零第三方原生依赖系统分享与文档快速预览模块：iOS 使用 `UIActivityViewController`（`LPLinkMetadata` 预览与 iPad Popover 安全锚点）+ `QLPreviewController` + `UIDocumentInteractionController`，Android 使用独占 `ShareFileProvider` + 显式 `ShareChooserReceiver` + `ACTION_SEND` / `ACTION_SEND_MULTIPLE` / `ACTION_VIEW`，零宿主配置与零 `.so` 增量。

进入 **Share**，可体验文本与链接分享、`.log` 改名暂存与 PDF 零拷贝分享、多文件混合分享、QuickLook / `ACTION_VIEW` 文档预览、带锚点的 `openWith` 外部打开以及错误码边界验证，源码见 [demo/share](./demo/share/ShareDemo.tsx)。

### [MediaPicker (`@sdcx/media-picker`)](./packages/media-picker/README.md)

基于 React Native 新架构（TurboModule）的零第三方原生依赖媒体选择、系统拍摄与相册回存模块：iOS 使用 `PHPickerViewController` + `UIImagePickerController` + `PHPhotoLibrary`（`ImageIO` 零 OOM 缩放/朝向校正与 `AVFoundation` 视频解析），Android 复用 RN 内置 Jetpack `PickVisualMedia` / `PickMultipleVisualMedia`（零 `READ_MEDIA_*` 存储权限）+ 独占 `MediaPickerFileProvider` 相机拍摄 + `MediaStore` 零权限回存，天然满足 Google Play 合规与 16KB 页对齐。

进入 **MediaPicker**，可体验零读权限单选/有序多选与混选封面、系统拍照录像、大图限幅与 HEIC/EXIF 规范化、联动 `@sdcx/image-crop` 裁剪、`@sdcx/video` 播放与 `@sdcx/share` 分享、以及 `saveToLibrary` 回存相册与错误边界自检，源码见 [demo/media-picker](./demo/media-picker/MediaPickerDemo.tsx)。

### [WheelPicker](./packages/wheel-picker/README.md)

一个非常简单的 WheelPicker

一个非常帅的 WheelPicker

<img src="./packages/wheel-picker/docs/assets/wheelpicker.png" width="320">
