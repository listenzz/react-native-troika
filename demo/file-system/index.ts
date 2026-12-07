import Navigation from 'hybrid-navigation';
import FileSystemDemo from './FileSystemDemo';

export function registerFileSystemComponent() {
	Navigation.registerComponent('FileSystemDemo', () => FileSystemDemo);
}
