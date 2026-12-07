import Navigation from 'hybrid-navigation';

import Home from './Home';
import NestedScrollFlatList from './NestedScrollFlatList';
import NestedScrollParallaxHeader from './NestedScrollParallaxHeader';
import NestedScrollDynamicHeader from './NestedScrollDynamicHeader';
import NestedScrollPagerViewStickyHeader from './NestedScrollPagerViewStickyHeader';

export function registerNestedScrollComponent() {
	Navigation.registerComponent('NestedScroll', () => Home);
	Navigation.registerComponent('NestedScrollFlatList', () => NestedScrollFlatList);
	Navigation.registerComponent('NestedScrollParallaxHeader', () => NestedScrollParallaxHeader);
	Navigation.registerComponent('NestedScrollDynamicHeader', () => NestedScrollDynamicHeader);
	Navigation.registerComponent(
		'NestedScrollPagerViewStickyHeader',
		() => NestedScrollPagerViewStickyHeader,
	);
}
