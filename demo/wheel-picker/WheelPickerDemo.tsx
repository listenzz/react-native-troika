import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import { DemoPanel, DemoPill, DemoScreen, demoTheme } from '../components/DemoKit';
import CityPicker, { formatCityName } from './CityPicker';
import TimePicker from './TimePicker';

export default withNavigationItem({})(WheelPicker);

function WheelPicker() {
	const [citycode, setCitycode] = useState('1501');
	const [time, setTime] = useState({ hour: 9, minute: 30 });
	const { width } = useWindowDimensions();
	const pickerWidth = Math.min(width - 68, 340);

	const cityLabel = useMemo(() => formatCityName(citycode), [citycode]);
	const timeLabel = `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;

	return (
		<DemoScreen
			title="WheelPicker"
			subtitle="多列省市联动与循环时间滚轮选择器"
			eyebrow="Picker"
			accentColor={demoTheme.colors.amber}
			contentContainerStyle={styles.content}
		>
			<DemoPanel style={styles.panel}>
				<View style={styles.panelHeader}>
					<View>
						<Text style={styles.panelTitle}>城市选择</Text>
						<Text style={styles.panelSub}>省份切换时自动联动城市列表</Text>
					</View>
					<DemoPill label={cityLabel} color={demoTheme.colors.amber} />
				</View>
				<View style={styles.pickerFrame}>
					<CityPicker
						citycode={citycode}
						onCitycodeChange={setCitycode}
						style={[styles.region, { width: pickerWidth }]}
					/>
				</View>
			</DemoPanel>

			<DemoPanel style={styles.panel}>
				<View style={styles.panelHeader}>
					<View>
						<Text style={styles.panelTitle}>时间选择</Text>
						<Text style={styles.panelSub}>24 小时制双向无限循环滚轮</Text>
					</View>
					<DemoPill label={timeLabel} color={demoTheme.colors.indigo} />
				</View>
				<View style={styles.pickerFrame}>
					<TimePicker
						hour={time.hour}
						minute={time.minute}
						onValueChanged={(hour, minute) => setTime({ hour, minute })}
						style={[styles.time, { width: Math.min(pickerWidth, 240) }]}
					/>
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

const styles = StyleSheet.create({
	content: {
		paddingBottom: 36,
	},
	panel: {
		alignItems: 'stretch',
	},
	panelHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 14,
		gap: 10,
	},
	panelTitle: {
		color: demoTheme.colors.text,
		fontSize: 16,
		lineHeight: 22,
		fontWeight: '700',
	},
	panelSub: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
	pickerFrame: {
		alignItems: 'center',
		backgroundColor: demoTheme.colors.background,
		borderRadius: 16,
		paddingVertical: 6,
	},
	region: {
		height: 224,
	},
	time: {
		height: 224,
	},
});
