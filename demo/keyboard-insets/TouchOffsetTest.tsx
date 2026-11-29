/**
 * 用于验证 KeyboardInsetsView 的 getContentOriginOffset 是否生效：
 * 键盘弹起后，点击是否落在正确的视觉位置。
 */
import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { withNavigationItem } from 'hybrid-navigation';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../overlay/Toast';
import { DemoPanel, DemoPill, DemoTopBar, demoTheme } from '../components/DemoKit';

function TouchOffsetTest() {
	const [log, setLog] = useState<string[]>([]);
	const insets = useSafeAreaInsets();
	const toast = useToast();

	const onButtonPress = () => {
		const msg = '点击有效，offset 生效';
		setLog(prev => [...prev, msg]);
		toast.text(msg);
	};

	const onTouchMove = () => {
		console.log('touch move');
		toast.text('touch move');
	};

	return (
		<View style={[styles.screen, { paddingTop: insets.top }]}>
			<DemoTopBar
				title="触摸偏移验证"
				subtitle="getContentOriginOffset"
				right={<DemoPill label={`触发 ${log.length} 次`} color={demoTheme.colors.text} />}
			/>
			<View style={styles.body}>
				<KeyboardInsetsView style={styles.container} extraHeight={140}>
					<View
						style={[styles.content, { paddingBottom: insets.bottom + 24 }]}
						onTouchMove={onTouchMove}
					>
						<DemoPanel>
							<Text style={styles.cardTitle}>验证步骤</Text>
							<Text style={styles.hint}>
								1. 先聚焦下方输入框，让键盘弹起并上移内容{'\n'}
								2. 直接点击「点我测试」按钮视觉位置，可轻微滑动手指{'\n'}
								3. 若 offset 生效，将立即命中按钮并弹出提示
							</Text>
							<TextInput
								style={styles.input}
								placeholder="点击聚焦以弹起键盘"
								placeholderTextColor={demoTheme.colors.subtle}
							/>
							<Pressable
								style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
								onPress={onButtonPress}
							>
								<Text style={styles.buttonText}>点我测试</Text>
							</Pressable>
						</DemoPanel>
					</View>
				</KeyboardInsetsView>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	screen: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	body: {
		flex: 1,
		overflow: 'hidden',
	},
	container: {
		flex: 1,
	},
	content: {
		flex: 1,
		paddingHorizontal: 16,
		justifyContent: 'center',
	},
	cardTitle: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
		marginBottom: 8,
	},
	hint: {
		fontSize: 13,
		color: demoTheme.colors.muted,
		marginBottom: 18,
		lineHeight: 21,
	},
	input: {
		height: 50,
		borderRadius: 14,
		paddingHorizontal: 16,
		marginBottom: 18,
		fontSize: 15,
		color: demoTheme.colors.text,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	button: {
		height: 48,
		borderRadius: 12,
		backgroundColor: demoTheme.colors.accent,
		justifyContent: 'center',
		alignItems: 'center',
	},
	buttonPressed: {
		opacity: 0.85,
		transform: [{ scale: 0.985 }],
	},
	buttonText: {
		color: '#FFFFFF',
		fontSize: 16,
		fontWeight: '700',
	},
});

export default withNavigationItem({})(TouchOffsetTest);
