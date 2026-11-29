import { StyleSheet } from 'react-native';
import { demoTheme } from '../../components/demoTheme';

export default StyleSheet.create({
	provider: {
		backgroundColor: demoTheme.colors.background,
	},
	fill: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	header: {
		marginRight: 12,
	},
	inverted: {
		transform: [
			{
				scaleY: -1,
			},
		],
	},
	chatContent: {
		paddingVertical: 12,
	},
	sender: {
		flexDirection: 'row',
		backgroundColor: demoTheme.colors.surface,
		alignItems: 'center',
		borderTopColor: demoTheme.colors.line,
		borderTopWidth: StyleSheet.hairlineWidth,
		paddingHorizontal: 10,
		paddingVertical: 8,
		gap: 6,
	},
	input: {
		backgroundColor: demoTheme.colors.background,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		borderRadius: 20,
		flex: 1,
		minHeight: 38,
		maxHeight: 88,
		fontSize: 15,
		color: demoTheme.colors.text,
		paddingTop: 9,
		paddingBottom: 9,
		paddingHorizontal: 14,
	},
	button: {
		width: 36,
		height: 36,
		borderRadius: 18,
		justifyContent: 'center',
		alignItems: 'center',
	},
	bottomSafeArea: {
		backgroundColor: demoTheme.colors.surface,
	},
	absolute: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	red: {
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	emoji: {
		height: 300,
		justifyContent: 'center',
		alignItems: 'center',
	},
	blue: {
		backgroundColor: demoTheme.colors.surfacePressed,
	},
	toolbox: {
		height: 200,
		justifyContent: 'center',
		alignItems: 'center',
	},
	text: {
		fontSize: 16,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	panelHint: {
		fontSize: 12,
		color: demoTheme.colors.subtle,
		marginTop: 6,
	},
});
