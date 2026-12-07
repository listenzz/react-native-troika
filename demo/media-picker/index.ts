import Navigation from 'hybrid-navigation';
import MediaPickerDemo from './MediaPickerDemo';

export function registerMediaPickerComponent() {
	Navigation.registerComponent('MediaPickerDemo', () => MediaPickerDemo);
}
