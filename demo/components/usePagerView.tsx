import { useCallback, useMemo, useRef, useState } from 'react';
import { Animated } from 'react-native';
import type {
	default as PagerView,
	PagerViewOnPageScrollEventData,
	PagerViewOnPageSelectedEvent,
	PageScrollStateChangedNativeEvent,
} from '@sdcx/pager-view';

export default function usePagerView(initialPage = 0) {
	const pagerRef = useRef<PagerView>(null);

	const [activePage, setActivePage] = useState(initialPage);
	const [isIdle, setIdle] = useState(true);

	const setPage = useCallback((page: number, animated = true) => {
		if (animated) {
			pagerRef.current?.setPage(page);
		} else {
			pagerRef.current?.setPageWithoutAnimation(page);
		}
		console.log(time() + ' setPage', page);
		setActivePage(page);
	}, []);

	const offset = useRef(new Animated.Value(0)).current;
	const position = useRef(new Animated.Value(initialPage)).current;

	const onPageScroll = useMemo(
		() =>
			Animated.event<PagerViewOnPageScrollEventData>(
				[
					{
						nativeEvent: {
							offset: offset,
							position: position,
						},
					},
				],
				{
					useNativeDriver: true,
				},
			),
		[offset, position],
	);

	const onPageSelected = useCallback((e: PagerViewOnPageSelectedEvent) => {
		console.log(time() + ' onPageSelected', e.nativeEvent.position);
		setActivePage(e.nativeEvent.position);
	}, []);

	const onPageScrollStateChanged = useCallback(
		({ nativeEvent: { pageScrollState } }: PageScrollStateChangedNativeEvent) => {
			console.log(time() + ' onPageScrollStateChanged', pageScrollState);
			setIdle(pageScrollState === 'idle');
		},
		[],
	);

	return {
		pagerRef,
		setPage,
		page: activePage,
		isIdle,
		position,
		offset,
		onPageScroll,
		onPageSelected,
		onPageScrollStateChanged,
	};
}

function time() {
	const date = new Date();
	return (
		date.getHours() +
		'时' +
		date.getMinutes() +
		'分' +
		date.getSeconds() +
		'秒:' +
		date.getMilliseconds()
	);
}
