import React, { useEffect, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Picker, { PickerItem } from '@sdcx/wheel-picker';
import { demoTheme } from '../components/DemoKit';

interface Province {
	code: string;
	name: string;
	children: City[];
}

interface City {
	code: string;
	name: string;
}

const data: Province[] = require('./pc-code.json');
const provinces = genItems(data);

function genItems(list: Province[] | City[]): PickerItem<string>[] {
	return list.map(p => ({ label: p.name, value: p.code }));
}

function genCitiesItem(pcode: string) {
	for (let i = 0; i < data.length; i++) {
		const p = data[i];
		if (p.code === pcode) {
			return genItems(p.children);
		}
	}
	return [];
}

export function formatCityName(citycode: string) {
	const pcode = citycode.substring(0, 2);
	const province = data.find(p => p.code === pcode);
	if (!province) {
		return citycode;
	}
	const city = province.children.find(c => c.code === citycode) ?? province.children[0];
	return city ? `${province.name} · ${city.name}` : province.name;
}

interface CityPickerProps {
	citycode?: string;
	onCitycodeChange?: (citycode: string) => void;
	style?: StyleProp<ViewStyle>;
}

export default function CityPicker({ citycode = '11', onCitycodeChange, style }: CityPickerProps) {
	const pcode = citycode.substring(0, 2);
	const [cities, setCities] = useState(genCitiesItem(pcode));

	useEffect(() => {
		setCities(genCitiesItem(pcode));
	}, [pcode]);

	const _onProvinceChange = (code: string) => {
		const nextCities = genCitiesItem(code);
		setCities(nextCities);
		if (nextCities.length > 0) {
			onCitycodeChange?.(nextCities[0].value);
		}
	};

	const _onCityChange = (code: string) => {
		onCitycodeChange?.(code);
	};

	return (
		<View style={[styles.compose, style]}>
			<View style={styles.curtain} pointerEvents="none" />
			<Picker
				selectedValue={pcode}
				onValueChange={_onProvinceChange}
				style={styles.picker}
				itemStyle={styles.itemStyle}
				items={provinces}
			/>
			<Picker
				selectedValue={citycode}
				onValueChange={_onCityChange}
				style={styles.picker}
				itemStyle={styles.itemStyle}
				items={cities}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	compose: {
		height: 224,
		paddingHorizontal: 12,
		flexDirection: 'row',
		alignItems: 'center',
	},
	curtain: {
		position: 'absolute',
		left: 12,
		right: 12,
		height: 40,
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 12,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
	},
	picker: {
		flex: 1,
	},
	itemStyle: {
		color: demoTheme.colors.text,
		fontSize: 15,
	},
});
