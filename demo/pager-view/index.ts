import Navigation from 'hybrid-navigation';

import PagerViewDemo from './Home';
import BasicPagerScreen from './BasicPagerScreen';
import DynamicInitialPageScreen from './DynamicInitialPageScreen';
import ReanimatedPagerScreen from './ReanimatedPagerScreen';
import NestedAndVerticalScreen from './NestedAndVerticalScreen';

export function registerPagerViewComponent() {
	Navigation.registerComponent('PagerViewDemo', () => PagerViewDemo);
	Navigation.registerComponent('PagerViewBasic', () => BasicPagerScreen);
	Navigation.registerComponent('PagerViewDynamicInitial', () => DynamicInitialPageScreen);
	Navigation.registerComponent('PagerViewReanimated', () => ReanimatedPagerScreen);
	Navigation.registerComponent('PagerViewNestedVertical', () => NestedAndVerticalScreen);
}
