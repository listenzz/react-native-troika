import Navigation from 'hybrid-navigation';
import ShareDemo from './ShareDemo';

export function registerShareComponent() {
	Navigation.registerComponent('ShareDemo', () => ShareDemo);
}
