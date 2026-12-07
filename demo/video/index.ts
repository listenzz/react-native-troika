import Navigation from 'hybrid-navigation';

import VideoDemo from './VideoDemo';
import VideoPlayerScreen from './VideoPlayerScreen';
import VideoPagerScreen from './VideoPagerScreen';
import VideoOfflineScreen from './VideoOfflineScreen';
import VideoErrorScreen from './VideoErrorScreen';

export function registerVideoComponent() {
	Navigation.registerComponent('VideoDemo', () => VideoDemo);
	Navigation.registerComponent('VideoPlayerScreen', () => VideoPlayerScreen);
	Navigation.registerComponent('VideoPagerScreen', () => VideoPagerScreen);
	Navigation.registerComponent('VideoOfflineScreen', () => VideoOfflineScreen);
	Navigation.registerComponent('VideoErrorScreen', () => VideoErrorScreen);
}
