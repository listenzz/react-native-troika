import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { demoTheme, demoTint } from '../DemoKit';
import Contact from './models/Contact';

const AVATAR_PALETTE = [
	demoTheme.colors.indigo,
	demoTheme.colors.cyan,
	demoTheme.colors.green,
	demoTheme.colors.violet,
	demoTheme.colors.orange,
	demoTheme.colors.rose,
	demoTheme.colors.blue,
];

interface ContactCellProps {
	contact: Contact;
}

const ContactCell = ({ contact }: ContactCellProps) => {
	const initials = `${contact.firstName?.[0] ?? ''}${contact.lastName?.[0] ?? ''}`.toUpperCase();
	const hash = (contact.firstName.charCodeAt(0) + contact.lastName.charCodeAt(0)) % AVATAR_PALETTE.length;
	const accent = AVATAR_PALETTE[hash];

	return (
		<View style={styles.rowContainer}>
			<View style={[styles.avatar, { backgroundColor: demoTint(accent, '18') }]}>
				<Text style={[styles.avatarText, { color: accent }]}>{initials}</Text>
			</View>
			<Text style={styles.name} numberOfLines={1}>
				<Text style={styles.firstName}>{contact.firstName} </Text>
				<Text style={styles.lastName}>{contact.lastName}</Text>
			</Text>
		</View>
	);
};

export default ContactCell;

const styles = StyleSheet.create({
	rowContainer: {
		backgroundColor: demoTheme.colors.surface,
		paddingHorizontal: 16,
		paddingVertical: 11,
		flexDirection: 'row',
		alignItems: 'center',
	},
	avatar: {
		width: 36,
		height: 36,
		borderRadius: 18,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	avatarText: {
		fontSize: 13,
		fontWeight: '700',
	},
	name: {
		flex: 1,
	},
	firstName: {
		fontSize: 15,
		color: demoTheme.colors.text,
		fontWeight: '500',
	},
	lastName: {
		fontSize: 15,
		color: demoTheme.colors.text,
		fontWeight: '700',
	},
});
