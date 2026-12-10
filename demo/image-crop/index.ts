import Navigation from 'hybrid-navigation';

import ImageCropDemo from './ImageCropDemo';
import ImageCropPage from './ImageCropPage';

export function registerImageCropComponent() {
	Navigation.registerComponent('ImageCropDemo', () => ImageCropDemo);
	Navigation.registerComponent('ImageCropPage', () => ImageCropPage, {
		options: {
			statusBarStyle: 'light-content',
		},
	});
}
