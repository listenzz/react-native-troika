import React, { useCallback, useRef, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { withNavigationItem } from 'hybrid-navigation';

import { DemoTopBar, demoTheme } from '../../components/DemoKit';
import Message from './Message';
import { history } from './Message/data';
import styles from './styles';
import { ViewDriver } from './driver/ViewDriver';
import { Driver } from './driver/Driver';
import { KeyboardDriver } from './driver/KeyboardDriver';

function KeyboardChat() {
	const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
	const senderRef = useRef<React.ComponentRef<typeof View>>(null);

	const bottom = useSafeAreaInsets().bottom;

	const emoji = useRef(new ViewDriver('emoji')).current;
	const toolbox = useRef(new ViewDriver('toolbox')).current;
	const keyboard = useRef(new KeyboardDriver(inputRef)).current;

	const [driver, setDriver] = useState<Driver>();
	// Keep the native animated node mounted from the first render.
	const translateY = useRef(new Animated.Value(0)).current;
	const setTranslateY = useCallback(
		(value: Animated.Value) => {
			// Tracking lets the mounted transform follow the keyboard interpolation natively.
			Animated.timing(translateY, {
				toValue: value,
				duration: 0,
				useNativeDriver: true,
			}).start();
		},
		[translateY],
	);
	const driverState = { bottom, driver, setDriver, setTranslateY };

	const mainStyle = {
		transform: [
			{
				translateY: translateY,
			},
		],
	};

	return (
		<SafeAreaProvider style={styles.provider}>
			<SafeAreaView edges={['top']} />
			<DemoTopBar title="聊天键盘处理" subtitle="KeyboardInsetsView" />
			<KeyboardInsetsView
				onKeyboard={keyboard.createCallback(driverState)}
				style={[styles.fill, mainStyle]}
			>
				<ScrollView
					showsVerticalScrollIndicator={false}
					style={styles.inverted}
					contentContainerStyle={styles.chatContent}
				>
					<View style={styles.inverted}>
						{history.map((message, index) => (
							<Message key={index} {...message} />
						))}
					</View>
				</ScrollView>
				<View style={styles.sender} ref={senderRef}>
					<TextInput
						ref={inputRef}
						style={styles.input}
						multiline
						placeholder="输入消息..."
						placeholderTextColor={demoTheme.colors.subtle}
						textAlignVertical="center"
					/>
					<Pressable
						style={styles.button}
						onPress={() => (emoji.shown ? keyboard.show() : emoji.show(driverState))}
					>
						<Image
							source={
								emoji.shown
									? require('./icon/keyboard.png')
									: require('./icon/emoji.png')
							}
						/>
					</Pressable>
					<Pressable style={styles.button} onPress={() => toolbox.toggle(driverState)}>
						<Image source={require('./icon/plus.png')} />
					</Pressable>
				</View>
			</KeyboardInsetsView>
			<SafeAreaView edges={['bottom']} style={styles.bottomSafeArea} />

			<Animated.View
				style={[styles.absolute, styles.red, emoji.style]}
				onLayout={emoji.onLayout}
			>
				<View style={styles.emoji}>
					<Text style={styles.text}>表情面板</Text>
					<Text style={styles.panelHint}>与系统键盘等高切换</Text>
				</View>
				<SafeAreaView edges={['bottom']} />
			</Animated.View>
			<Animated.View
				style={[styles.absolute, styles.blue, toolbox.style]}
				onLayout={toolbox.onLayout}
			>
				<View style={styles.toolbox}>
					<Text style={styles.text}>更多功能</Text>
					<Text style={styles.panelHint}>相册 · 拍摄 · 文件</Text>
				</View>
				<SafeAreaView edges={['bottom']} />
			</Animated.View>
		</SafeAreaProvider>
	);
}

export default withNavigationItem({})(KeyboardChat);
