import React from 'react';
import { I18nManager, StyleSheet, View } from 'react-native';
import type { NativeSyntheticEvent } from 'react-native';
import PagerViewNativeComponent, { Commands } from './PagerViewNativeComponent';
import type {
	NativeProps,
	OnPageScrollEventData,
	OnPageScrollStateChangedEventData,
	OnPageSelectedEventData,
	PageScrollState,
} from './PagerViewNativeComponent';

export type {
	OnPageScrollEventData as PagerViewOnPageScrollEventData,
	OnPageSelectedEventData as PagerViewOnPageSelectedEventData,
	OnPageScrollStateChangedEventData as PageScrollStateChangedNativeEventData,
	PageScrollState,
};

export type PagerViewOnPageScrollEvent = NativeSyntheticEvent<OnPageScrollEventData>;
export type PagerViewOnPageSelectedEvent = NativeSyntheticEvent<OnPageSelectedEventData>;
export type PageScrollStateChangedNativeEvent =
	NativeSyntheticEvent<OnPageScrollStateChangedEventData>;

export type PagerViewOrientation = 'horizontal' | 'vertical';
export type PagerViewLayoutDirection = 'ltr' | 'rtl' | 'locale';
export type PagerViewOverScrollMode = 'auto' | 'always' | 'never';
export type PagerViewKeyboardDismissMode = 'none' | 'on-drag';

export interface PagerViewProps extends Omit<NativeProps, 'layoutDirection'> {
	/**
	 * Layout direction of pages. Defaults to `'locale'` (`I18nManager.isRTL ? 'rtl' : 'ltr'`).
	 */
	layoutDirection?: PagerViewLayoutDirection;
}

function wrapPageChildren(children: React.ReactNode): React.ReactNode {
	return React.Children.map(children, child => {
		if (!React.isValidElement(child)) {
			return null;
		}
		return (
			<View key={child.key ?? undefined} style={StyleSheet.absoluteFill} collapsable={false}>
				{child}
			</View>
		);
	});
}

export class PagerView extends React.Component<PagerViewProps> {
	private nativeRef: React.ElementRef<typeof PagerViewNativeComponent> | null = null;

	/**
	 * Scroll smoothly to the specified 0-based page index.
	 */
	public setPage = (selectedPage: number): void => {
		if (this.nativeRef && Number.isFinite(selectedPage)) {
			Commands.setPage(this.nativeRef, Math.trunc(selectedPage));
		}
	};

	/**
	 * Jump immediately to the specified 0-based page index without animation.
	 */
	public setPageWithoutAnimation = (selectedPage: number): void => {
		if (this.nativeRef && Number.isFinite(selectedPage)) {
			Commands.setPageWithoutAnimation(this.nativeRef, Math.trunc(selectedPage));
		}
	};

	/**
	 * Imperatively enable or disable gesture scrolling without triggering a React re-render.
	 */
	public setScrollEnabled = (scrollEnabled: boolean): void => {
		if (this.nativeRef) {
			Commands.setScrollEnabledImperatively(this.nativeRef, scrollEnabled);
		}
	};

	private handleNativeRef = (ref: React.ElementRef<typeof PagerViewNativeComponent> | null) => {
		this.nativeRef = ref;
	};

	render() {
		const { children, layoutDirection, ...rest } = this.props;
		const resolvedLayoutDirection: 'ltr' | 'rtl' =
			!layoutDirection || layoutDirection === 'locale'
				? I18nManager.isRTL
					? 'rtl'
					: 'ltr'
				: layoutDirection;

		return (
			<PagerViewNativeComponent
				{...rest}
				ref={this.handleNativeRef}
				layoutDirection={resolvedLayoutDirection}
			>
				{wrapPageChildren(children)}
			</PagerViewNativeComponent>
		);
	}
}

export default PagerView;
