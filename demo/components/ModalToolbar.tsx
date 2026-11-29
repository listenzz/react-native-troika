import React from 'react';
import { StyleSheet, View } from 'react-native';
import { demoTheme } from './demoTheme';
import ModalButton from './ModalButton';

interface ModalToolbarProps {
	onCancel?: () => void;
	onConfirm?: () => void;
}

export function ModalToolbar(props: ModalToolbarProps) {
	const { onCancel, onConfirm } = props;
	return (
		<View style={styles.buttons}>
			<ModalButton
				key="cancel"
				text="取消"
				textStyle={styles.textCancel}
				onPress={onCancel}
			/>
			<ModalButton
				key="confirm"
				text="确认"
				onPress={onConfirm}
				textStyle={styles.textConfirm}
				buttonStyle={styles.divider}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	divider: {
		borderLeftColor: demoTheme.colors.line,
		borderLeftWidth: StyleSheet.hairlineWidth,
	},
	textCancel: {
		color: demoTheme.colors.muted,
		fontWeight: '600',
	},
	textConfirm: {
		color: demoTheme.colors.accent,
		fontWeight: '700',
	},
	buttons: {
		borderTopColor: demoTheme.colors.line,
		borderTopWidth: StyleSheet.hairlineWidth,
		flexDirection: 'row',
		height: 52,
	},
});
