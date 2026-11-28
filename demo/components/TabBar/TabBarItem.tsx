import React from 'react';
import {
	Animated,
	Pressable,
	StyleProp,
	StyleSheet,
	TextStyle,
	ViewProps,
	ViewStyle,
} from 'react-native';
import { demoTheme } from '../DemoKit';

interface TabBarItemProps {
	title: string;
	active?: boolean;
	onPress?: () => void;
	onLayout: ViewProps['onLayout'];
	style?: StyleProp<ViewStyle>;
	labelStyle?:
		| Animated.WithAnimatedObject<TextStyle>
		| Animated.WithAnimatedArray<StyleProp<TextStyle>>;
}

export default function TabBarItem({
	title,
	active = false,
	style,
	labelStyle,
	onPress,
	onLayout,
}: TabBarItemProps) {
	return (
		<Pressable style={[styles.tab, style]} onPress={onPress} onLayout={onLayout}>
			<Animated.Text style={[styles.label, active && styles.activeLabel, labelStyle]}>
				{title}
			</Animated.Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	tab: {
		height: '100%',
		minWidth: 28,
		paddingHorizontal: 4,
		justifyContent: 'center',
		alignItems: 'center',
	},
	label: {
		color: demoTheme.colors.muted,
		fontSize: 15,
		fontWeight: '500',
	},
	activeLabel: {
		color: demoTheme.colors.text,
		fontWeight: '700',
	},
});
