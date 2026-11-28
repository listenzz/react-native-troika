import React from 'react';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import FastImage from 'react-native-fast-image';
import { DemoButton, DemoTopBar, demoTheme } from '../components/DemoKit';

interface Props extends NavigationProps {
	fileUri: string;
}

function ImageCropResultPage({ fileUri, navigator }: Props) {
	return (
		<SafeAreaView edges={['top', 'bottom']} style={styles.container}>
			<DemoTopBar title="裁剪结果" subtitle="Image Crop Output" />
			<View style={styles.stage}>
				<View style={styles.frame}>
					<FastImage
						style={styles.image}
						source={{
							uri: fileUri,
							priority: FastImage.priority.normal,
						}}
						resizeMode={FastImage.resizeMode.contain}
					/>
				</View>
			</View>
			<View style={styles.footer}>
				<DemoButton
					title="完成返回"
					accentColor={demoTheme.colors.rose}
					onPress={() => navigator.pop()}
				/>
			</View>
		</SafeAreaView>
	);
}

export default withNavigationItem({})(ImageCropResultPage);

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: demoTheme.colors.background,
	},
	stage: {
		flex: 1,
		padding: 20,
		justifyContent: 'center',
	},
	frame: {
		flex: 1,
		borderRadius: 22,
		overflow: 'hidden',
		backgroundColor: demoTheme.colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.line,
		padding: 12,
	},
	image: {
		flex: 1,
		borderRadius: 14,
	},
	footer: {
		paddingHorizontal: 20,
		paddingBottom: 16,
	},
});
