import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Animated, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { demoTheme } from '../DemoKit';
import TabBarIndicator from './TabBarIndicator';
import TabBarItem from './TabBarItem';

export interface TabBarProps {
	tabs: string[];
	onTabPress: (index: number) => void;
	onTabsLayout?: (layouts: Layout[]) => void;
	position: Animated.Value;
	offset: Animated.Value;
	page: number;
	isIdle: boolean;
	spacing?: number;
	style?: StyleProp<ViewStyle>;
	tabStyle?: StyleProp<ViewStyle>;
	labelStyle?: StyleProp<TextStyle>;
	indicatorStyle?: StyleProp<ViewStyle>;
}

interface Layout {
	x: number;
	y: number;
	width: number;
	height: number;
}

export default function TabBar({
	tabs,
	onTabPress,
	onTabsLayout,
	position,
	offset,
	page,
	isIdle,
	spacing = 12,
	style,
	tabStyle,
	labelStyle,
	indicatorStyle,
}: TabBarProps) {
	const inputRange = useMemo(() => tabs.map((_, index) => index), [tabs]);
	const [outputRange, setOutputRange] = useState(inputRange.map(() => 0));
	const indicatorWidth = getIndicatorWidth(indicatorStyle);
	const layouts = useRef<Layout[]>([]).current;

	const handleTabLayout = useCallback(
		(index: number, layout: Layout) => {
			layouts[index] = layout;

			const length = layouts.filter(item => item.width > 0).length;
			if (length !== tabs.length) {
				return;
			}

			const range: number[] = [];
			for (let i = 0; i < length; i++) {
				const { x, width } = layouts[i];
				const tabCenterX = x + width / 2;
				const indicatorCenterX = indicatorWidth / 2;
				range.push(tabCenterX - indicatorCenterX);
			}

			setOutputRange(range);
			onTabsLayout?.(layouts);
		},
		[onTabsLayout, tabs, layouts, indicatorWidth],
	);

	const scrollX = useMemo(
		() =>
			Animated.add(offset, position).interpolate({
				inputRange,
				outputRange,
			}),
		[offset, position, inputRange, outputRange],
	);

	const handleTabPress = useCallback(
		(index: number) => {
			if (isIdle) {
				onTabPress?.(index);
			}
		},
		[onTabPress, isIdle],
	);

	return (
		<View style={[styles.tabbar, style]}>
			{tabs.map((tab: string, index: number) => {
				return (
					<TabBarItem
						key={tab}
						title={tab}
						active={index === page}
						onPress={() => handleTabPress(index)}
						onLayout={event => handleTabLayout(index, event.nativeEvent.layout)}
						style={[tabStyle, { marginLeft: index === 0 ? 0 : spacing }]}
						labelStyle={[labelStyle]}
					/>
				);
			})}
			<TabBarIndicator style={[styles.indicator, indicatorStyle]} scrollX={scrollX} />
		</View>
	);
}

function getIndicatorWidth(indicatorStyle: StyleProp<ViewStyle>) {
	const width = StyleSheet.flatten([styles.indicator, indicatorStyle])?.width;
	if (typeof width === 'number') {
		return width;
	}
	return styles.indicator.width;
}

const styles = StyleSheet.create({
	tabbar: {
		flexDirection: 'row',
		height: 48,
		paddingHorizontal: 16,
		alignItems: 'center',
		backgroundColor: demoTheme.colors.surface,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: demoTheme.colors.line,
	},
	indicator: {
		width: 24,
	},
});
