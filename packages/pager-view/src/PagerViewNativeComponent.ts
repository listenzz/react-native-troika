import type * as React from 'react';
import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';
import { codegenNativeCommands, codegenNativeComponent } from 'react-native';

export type PageScrollState = 'idle' | 'dragging' | 'settling';

export type OnPageScrollEventData = Readonly<{
	position: CodegenTypes.Double;
	offset: CodegenTypes.Double;
}>;

export type OnPageSelectedEventData = Readonly<{
	position: CodegenTypes.Double;
}>;

export type OnPageScrollStateChangedEventData = Readonly<{
	pageScrollState: 'idle' | 'dragging' | 'settling';
}>;

export interface NativeProps extends ViewProps {
	scrollEnabled?: CodegenTypes.WithDefault<boolean, true>;
	layoutDirection?: CodegenTypes.WithDefault<'ltr' | 'rtl', 'ltr'>;
	initialPage?: CodegenTypes.WithDefault<CodegenTypes.Int32, 0>;
	orientation?: CodegenTypes.WithDefault<'horizontal' | 'vertical', 'horizontal'>;
	pageMargin?: CodegenTypes.WithDefault<CodegenTypes.Float, 0>;
	overScrollMode?: CodegenTypes.WithDefault<'auto' | 'always' | 'never', 'auto'>;
	overdrag?: CodegenTypes.WithDefault<boolean, false>;
	keyboardDismissMode?: CodegenTypes.WithDefault<'none' | 'on-drag', 'none'>;
	onPageScroll?: CodegenTypes.DirectEventHandler<OnPageScrollEventData>;
	onPageSelected?: CodegenTypes.DirectEventHandler<OnPageSelectedEventData>;
	onPageScrollStateChanged?: CodegenTypes.DirectEventHandler<OnPageScrollStateChangedEventData>;
}

type PagerViewNativeType = HostComponent<NativeProps>;

export interface NativeCommands {
	setPage: (viewRef: React.ElementRef<PagerViewNativeType>, selectedPage: CodegenTypes.Int32) => void;
	setPageWithoutAnimation: (
		viewRef: React.ElementRef<PagerViewNativeType>,
		selectedPage: CodegenTypes.Int32,
	) => void;
	setScrollEnabledImperatively: (
		viewRef: React.ElementRef<PagerViewNativeType>,
		scrollEnabled: boolean,
	) => void;
}

export const Commands: NativeCommands = codegenNativeCommands<NativeCommands>({
	supportedCommands: ['setPage', 'setPageWithoutAnimation', 'setScrollEnabledImperatively'],
});

export default codegenNativeComponent<NativeProps>('PagerView') as HostComponent<NativeProps>;
