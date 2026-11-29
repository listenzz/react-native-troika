import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import React, { useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../overlay/Toast';
import { DemoIcon } from '../../components/DemoIcons';
import { demoTheme } from '../../components/DemoKit';
import { BottomModal } from '../BottomModal';

const TITLE = '重命名设备';
const SAVE = '保存修改';
const NAME_EMPTY = '设备名称不能为空';
const NAME_TOO_LONG = '设备名称最多60个字符';

function TextInputBottomSheet() {
	const navigator = useNavigator();
	const [name, setName] = useState('');
	const [visible, setVisible] = useState(true);
	const [actionsHeight, setActionsHeight] = useState(0);
	const toast = useToast();

	const closeModal = () => {
		setVisible(false);
	};

	const onClose = () => {
		navigator.hideModal();
	};

	const save = async () => {
		if (!name.trim()) {
			toast.text(NAME_EMPTY);
			return;
		}
		try {
			toast.loading();
			await new Promise<void>(resolve => setTimeout(resolve, 300));
			toast.hide();
			setVisible(false);
			onClose();
		} catch (error) {
			toast.text(error instanceof Error ? error.message : String(error));
		}
	};

	const onChangeText = useCallback(
		(text: string) => {
			if (text.length > 60) {
				toast.text(NAME_TOO_LONG);
				setName(text.trim().substring(0, 60));
				return;
			}
			setName(text);
		},
		[toast],
	);

	const insets = useSafeAreaInsets();

	return (
		<KeyboardInsetsView
			testID="text-input-bottom-sheet-keyboard-host"
			style={styles.container}
			extraHeight={actionsHeight + 16}
		>
			<BottomModal fitToContents visible={visible} onClose={onClose}>
				<View style={styles.content}>
					<View style={styles.grabber} />
					<View style={styles.header}>
						<Text style={styles.title}>{TITLE}</Text>
						<Pressable
							testID="text-input-bottom-sheet-close-button"
							style={({ pressed }) => [styles.close, pressed && styles.pressed]}
							onPress={closeModal}
						>
							<DemoIcon name="close" size={16} color={demoTheme.colors.muted} strokeWidth={2.2} />
						</Pressable>
					</View>
					<Text style={styles.hint}>输入新名称后点击下方按钮，键盘弹起时整层将自动避让。</Text>
					<TextInput
						testID="text-input-bottom-sheet-input"
						autoFocus
						textAlignVertical="center"
						style={styles.input}
						value={name}
						onChangeText={onChangeText}
						placeholder="请输入名称"
						placeholderTextColor={demoTheme.colors.subtle}
					/>
					<View
						testID="text-input-bottom-sheet-actions"
						style={styles.actions}
						onLayout={event => setActionsHeight(event.nativeEvent.layout.height)}
					>
						<Pressable
							testID="text-input-bottom-sheet-button"
							style={({ pressed }) => [
								styles.button,
								{ marginBottom: insets.bottom || 16 },
								pressed && styles.pressed,
							]}
							onPress={save}
						>
							<Text style={styles.buttonText}>{SAVE}</Text>
						</Pressable>
					</View>
				</View>
			</BottomModal>
		</KeyboardInsetsView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		backgroundColor: demoTheme.colors.surface,
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingTop: 10,
	},
	grabber: {
		alignSelf: 'center',
		width: 40,
		height: 4,
		borderRadius: 2,
		backgroundColor: demoTheme.colors.line,
	},
	actions: {
		paddingBottom: 12,
	},
	header: {
		flexDirection: 'row',
		height: 54,
		alignItems: 'center',
		justifyContent: 'center',
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
		paddingHorizontal: 16,
	},
	close: {
		position: 'absolute',
		right: 16,
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
	},
	hint: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		lineHeight: 19,
		marginHorizontal: 20,
		marginBottom: 12,
	},
	input: {
		backgroundColor: demoTheme.colors.surfaceMuted,
		marginHorizontal: 20,
		paddingHorizontal: 16,
		paddingVertical: Platform.OS === 'ios' ? 15 : 12,
		borderRadius: 14,
		color: demoTheme.colors.text,
		textAlignVertical: 'center',
		fontSize: 15,
	},
	button: {
		marginTop: 20,
		marginHorizontal: 20,
		backgroundColor: demoTheme.colors.accent,
		height: 46,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	buttonText: {
		color: '#FFFFFF',
		fontSize: 15,
		fontWeight: '700',
	},
	pressed: {
		opacity: 0.8,
	},
});

export default withNavigationItem({
	navigationBarColorAndroid: '#FFFFFF',
})(TextInputBottomSheet);
