import Navigation from 'hybrid-navigation';
import ArchiveDemo from './ArchiveDemo';

export function registerArchiveComponent() {
	Navigation.registerComponent('ArchiveDemo', () => ArchiveDemo);
}
