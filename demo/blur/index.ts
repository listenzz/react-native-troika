import Navigation from 'hybrid-navigation';

import Home from './Home';
import BlurPlaygroundScreen from './BlurPlaygroundScreen';
import LiquidGlassScreen from './LiquidGlassScreen';
import BlurCoordinationScreen from './BlurCoordinationScreen';

export function registerBlurComponent() {
	Navigation.registerComponent('Blur', () => Home);
	Navigation.registerComponent('BlurPlayground', () => BlurPlaygroundScreen);
	Navigation.registerComponent('BlurLiquidGlass', () => LiquidGlassScreen);
	Navigation.registerComponent('BlurCoordination', () => BlurCoordinationScreen);
}
