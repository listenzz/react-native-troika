import { StyleSheet } from 'react-native';
import { demoTheme } from '../../../components/demoTheme';

const container = {
	maxWidth: '78%' as const,
	borderRadius: 16,
	paddingHorizontal: 14,
	paddingVertical: 10,
	marginHorizontal: 14,
	marginVertical: 4,
};

export default StyleSheet.create({
	senderContainer: {
		alignSelf: 'flex-end',
		backgroundColor: demoTheme.colors.accent,
		borderBottomRightRadius: 4,
		...container,
	},
	recipientContainer: {
		alignSelf: 'flex-start',
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		borderBottomLeftRadius: 4,
		...container,
	},
	message: {
		color: demoTheme.colors.text,
		fontSize: 15,
		lineHeight: 21,
	},
	senderMessage: {
		color: '#FFFFFF',
	},
});
