import React from 'react';
import { StyleSheet, View } from 'react-native';
import { demoTheme } from '../DemoKit';
import Contact from './models/Contact';

interface ContactDividerProps {
	leadingItem: Contact | string;
	trailingItem: Contact | string;
}

const ContactDivider = ({ leadingItem, trailingItem }: ContactDividerProps) => {
	if (typeof leadingItem === 'string' || typeof trailingItem === 'string') {
		return null;
	}
	return (
		<View style={styles.dividerContainer}>
			<View style={styles.divider} />
		</View>
	);
};

export default ContactDivider;

const styles = StyleSheet.create({
	divider: {
		marginLeft: 64,
		marginRight: 16,
		height: StyleSheet.hairlineWidth,
		backgroundColor: demoTheme.colors.lineSoft,
	},
	dividerContainer: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: demoTheme.colors.surface,
	},
});
