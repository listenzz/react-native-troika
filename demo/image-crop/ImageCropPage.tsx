import React, { useCallback, useRef } from 'react';
import { NavigationProps, withNavigationItem } from 'hybrid-navigation';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ImageCropView, { ObjectRect, OnCropEvent, ImageCropViewInstance } from '@sdcx/image-crop';
import { DemoButton, DemoTopBar, demoTheme } from '../components/DemoKit';

interface Props extends NavigationProps {
	fileUri: string;
	cropStyle?: 'circular' | 'default';
	objectRect?: ObjectRect;
}

function ImageCropPage({ fileUri, cropStyle, objectRect, navigator }: Props) {
	const cropViewRef = useRef<ImageCropViewInstance>(null);

	const handleCropPress = useCallback(() => {
		console.log('裁剪确认');
		cropViewRef.current?.crop();
	}, []);

	const onCropped = useCallback(
		({ nativeEvent }: OnCropEvent) => {
			console.log('RN获取到剪切成功的uri = ', nativeEvent.uri);
			navigator.redirectTo('ImageCropResultPage', {
				fileUri: nativeEvent.uri,
			});
		},
		[navigator],
	);

	return (
		<View style={styles.container}>
			<SafeAreaView edges={['top']} style={styles.topSafeArea}>
				<DemoTopBar
					title={cropStyle === 'circular' ? '头像裁剪' : '照片裁剪'}
					transparent
					dark
				/>
			</SafeAreaView>
			<ImageCropView
				ref={cropViewRef}
				style={styles.cropView}
				fileUri={fileUri}
				cropStyle={cropStyle}
				onCrop={onCropped}
				objectRect={objectRect}
			/>
			<SafeAreaView edges={['bottom']} style={styles.actionBar}>
				<DemoButton
					title="确认裁剪"
					accentColor={demoTheme.colors.rose}
					onPress={handleCropPress}
				/>
			</SafeAreaView>
		</View>
	);
}

export default withNavigationItem({
	statusBarStyle: 'light-content',
})(ImageCropPage);

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#090D16',
	},
	topSafeArea: {
		backgroundColor: '#090D16',
	},
	cropView: {
		flex: 1,
	},
	actionBar: {
		paddingHorizontal: 18,
		paddingTop: 14,
		paddingBottom: 14,
		backgroundColor: '#0F172A',
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: 'rgba(255, 255, 255, 0.12)',
	},
});
