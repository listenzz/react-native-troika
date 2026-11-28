import React, { useState } from 'react';
import { useNavigator, withNavigationItem } from 'hybrid-navigation';
import { StyleSheet, Text, View } from 'react-native';
import { KeyboardInsetsView } from '@sdcx/keyboard-insets';
import { Modal } from '../../components/Modal';
import CodeInput from '../../components/CondeInput';
import { ModalToolbar } from '../../components/ModalToolbar';
import { demoTheme } from '../../components/DemoKit';

function ModalTextInput() {
	const [text, setText] = useState('');
	const navigator = useNavigator();

	const onConfirm = () => {
		navigator.hideModal();
	};

	return (
		<KeyboardInsetsView style={styles.container} extraHeight={100}>
			<Modal style={styles.modal} cancelable={false}>
				<View style={styles.header}>
					<Text style={styles.title}>输入 4 位验证码</Text>
					<Text style={styles.subtitle}>验证码已发送至绑定设备</Text>
				</View>
				<View style={styles.content}>
					<CodeInput value={text} onValueChange={setText} />
				</View>
				<ModalToolbar onCancel={() => navigator.hideModal()} onConfirm={onConfirm} />
			</Modal>
		</KeyboardInsetsView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		justifyContent: 'center',
	},
	modal: {
		minHeight: 212,
	},
	header: {
		paddingTop: 22,
		paddingHorizontal: 24,
		alignItems: 'center',
	},
	title: {
		color: demoTheme.colors.text,
		fontSize: 17,
		fontWeight: '700',
		textAlign: 'center',
	},
	subtitle: {
		color: demoTheme.colors.muted,
		fontSize: 13,
		marginTop: 4,
		textAlign: 'center',
	},
	content: {
		justifyContent: 'center',
		flex: 1,
		paddingVertical: 18,
	},
});

export default withNavigationItem({})(ModalTextInput);
