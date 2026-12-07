import 'react-native-gesture-handler';

// 设置全局下拉刷新样式
import './demo/pull-to-refresh/PullToRefresh';

import App from './App';
import Navigation from 'hybrid-navigation';

import SafeAreaContextHOC from './demo/SafeAreaContextHOC';
import ActivityIndicator from './demo/activity-indicator/ActivityIndicatorScreen';
import SwipePagerDemo from './demo/swipe-pager';
import { registerNestedScrollComponent } from './demo/nested-scroll';
import { registerPagerViewComponent } from './demo/pager-view';
import { registerPullToRefreshComponent } from './demo/pull-to-refresh';
import { registerBottomSheetComponent } from './demo/bottom-sheet';
import { registerKeyboardComponent } from './demo/keyboard-insets';
import { registerImageCropComponent } from './demo/image-crop';
import { registerMediaPickerComponent } from './demo/media-picker';
import { registerOverlayComponent } from './demo/overlay';
import { registerBlurComponent } from './demo/blur';
import { registerFileSystemComponent } from './demo/file-system';
import { registerArchiveComponent } from './demo/archive';
import { registerAudioComponent } from './demo/audio';
import { registerPdfViewerComponent } from './demo/pdf-viewer';
import { registerShareComponent } from './demo/share';
import { registerVideoComponent } from './demo/video';
import { registerWheelPickerComponent } from './demo/wheel-picker';

// 配置全局样式
Navigation.setDefaultOptions({
	statusBarStyle: 'dark-content',
	screenBackgroundColor: '#F7F7F5',
	navigationBarColorAndroid: '#F7F7F5',
});

// 重要必须
Navigation.startRegisterComponent(SafeAreaContextHOC);

// 注意，你的每一个页面都需要注册
Navigation.registerComponent('App', () => App);

registerNestedScrollComponent();
registerPagerViewComponent();
registerPullToRefreshComponent();
registerBottomSheetComponent();
registerKeyboardComponent();
registerImageCropComponent();
registerMediaPickerComponent();
registerOverlayComponent();
registerBlurComponent();
registerFileSystemComponent();
registerArchiveComponent();
registerAudioComponent();
registerPdfViewerComponent();
registerShareComponent();
registerVideoComponent();
registerWheelPickerComponent();

Navigation.registerComponent('ActivityIndicator', () => ActivityIndicator);
Navigation.registerComponent('SwipePager', () => SwipePagerDemo);

// 重要必须
Navigation.endRegisterComponent();

Navigation.setRoot({
	stack: {
		children: [{ screen: { moduleName: 'App' } }],
	},
});
