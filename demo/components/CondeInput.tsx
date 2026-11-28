import { useLayout } from '@react-native-community/hooks';
import React from 'react';
import { ViewStyle, StyleProp, StyleSheet, Text, View, TextInput } from 'react-native';
import { demoTheme, demoTint } from './DemoKit';

interface CodeInputProps {
	value: string;
	onValueChange: (value: string) => void;
	style?: StyleProp<ViewStyle>;
	length?: number;
	spacing?: number;
}

export default function CodeInput({
	value,
	onValueChange,
	style,
	length = 4,
	spacing = 10,
}: CodeInputProps) {
	const { onLayout, height } = useLayout();
	const size = height || 52;

	const cells = value.split('').concat(Array(length - value.length).fill(''));
	const activeIndex = Math.min(value.length, length - 1);

	return (
		<View style={[styles.container, style]} onLayout={onLayout}>
			<TextInput
				style={styles.input}
				autoFocus={true}
				keyboardType="number-pad"
				maxLength={length}
				value={value}
				clearButtonMode="never"
				onChangeText={onValueChange}
			/>
			<View style={[styles.cover, StyleSheet.absoluteFill]} pointerEvents="none">
				{cells.map((text: string, index: number) => {
					const isActive = index === activeIndex;
					const isFilled = Boolean(text);
					return (
						<View
							style={[
								styles.cell,
								{ width: size, height: size, marginLeft: index === 0 ? 0 : spacing },
								isFilled && styles.cellFilled,
								isActive && styles.cellActive,
							]}
							key={index}
						>
							<Text style={styles.text}>{text}</Text>
						</View>
					);
				})}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		height: 52,
	},
	input: {
		flex: 1,
		padding: 0,
		margin: 0,
		opacity: 0,
	},
	cover: {
		flex: 1,
		flexDirection: 'row',
		justifyContent: 'center',
	},
	cell: {
		borderRadius: 14,
		backgroundColor: demoTheme.colors.surfaceMuted,
		borderWidth: 1.5,
		borderColor: 'transparent',
		justifyContent: 'center',
		alignItems: 'center',
	},
	cellFilled: {
		backgroundColor: demoTheme.colors.surface,
		borderColor: demoTheme.colors.line,
	},
	cellActive: {
		backgroundColor: demoTint(demoTheme.colors.indigo, '08'),
		borderColor: demoTheme.colors.indigo,
	},
	text: {
		color: demoTheme.colors.text,
		fontSize: 20,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
});
