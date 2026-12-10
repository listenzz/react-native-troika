import Navigation from 'hybrid-navigation';

import Home from './Home';
import BottomSheetAnimatedHeight from './BottomSheetAnimatedHeight';
import BottomSheetWithoutScrollView from './BottomSheetWithoutScrollView';
import BottomSheetFlashList from './BottomSheetFlashList';
import BottomSheetPagerView from './BottomSheetPagerView';
import BottomSheetBackdropShadow from './BottomSheetBackdropShadow';
import TextInputBottomSheet from './TextInputBottomSheet';
import BottomSheetSwipePager from './BottomSheetSwipePager';
import BottomSheetCoordination from './BottomSheetCoordination';

export function registerBottomSheetComponent() {
	Navigation.registerComponent('BottomSheet', () => Home);
	Navigation.registerComponent('BottomSheetAnimatedHeight', () => BottomSheetAnimatedHeight);
	Navigation.registerComponent(
		'BottomSheetWithoutScrollView',
		() => BottomSheetWithoutScrollView,
	);
	Navigation.registerComponent('BottomSheetFlashList', () => BottomSheetFlashList);
	Navigation.registerComponent('BottomSheetPagerView', () => BottomSheetPagerView);
	Navigation.registerComponent('BottomSheetSwipePager', () => BottomSheetSwipePager);
	Navigation.registerComponent('BottomSheetBackdropShadow', () => BottomSheetBackdropShadow);
	Navigation.registerComponent('TextInputBottomSheet', () => TextInputBottomSheet, {
		options: {
			navigationBarColorAndroid: '#FFFFFF',
		},
	});
	Navigation.registerComponent('BottomSheetCoordination', () => BottomSheetCoordination);
}
