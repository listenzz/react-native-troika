import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import { Video, type VideoErrorEvent, type VideoSource } from '@sdcx/video';
import {
	DemoButton,
	DemoPanel,
	DemoPill,
	DemoScreen,
	demoTheme,
} from '../components/DemoKit';
import { LOCAL_MP4_SOURCE, createCorruptVideoFile } from './videoSamples';

function VideoErrorScreen() {
	const [source, setSource] = useState<VideoSource>(LOCAL_MP4_SOURCE);
	const [label, setLabel] = useState('正常本地 MP4');
	const [lastError, setLastError] = useState<VideoErrorEvent | null>(null);
	const [ready, setReady] = useState(false);

	const triggerMissingFile = useCallback(() => {
		setReady(false);
		setLastError(null);
		setLabel('缺失本地文件（IO_ERROR）');
		setSource('/tmp/sdcx-video-does-not-exist-999.mp4');
	}, []);

	const triggerCorruptFile = useCallback(async () => {
		setReady(false);
		setLastError(null);
		setLabel('损坏 MP4 文件（DECODER_ERROR）');
		const uri = await createCorruptVideoFile();
		setSource(uri);
	}, []);

	const triggerBadUrl = useCallback(() => {
		setReady(false);
		setLastError(null);
		setLabel('不可达远程地址（NETWORK_ERROR）');
		setSource('https://invalid.sdcx.local/unreachable-clip.mp4');
	}, []);

	const recoverNormal = useCallback(() => {
		setReady(false);
		setLastError(null);
		setLabel('已恢复正常本地 MP4');
		setSource(LOCAL_MP4_SOURCE);
	}, []);

	return (
		<DemoScreen
			title="异常片源与容错恢复"
			subtitle="验证缺失路径、损坏文件与断网地址的标准化 onError 回调及原位恢复"
			eyebrow="Resilience"
		>
			<DemoPanel>
				<View style={styles.headerRow}>
					<Text style={styles.panelTitle}>{label}</Text>
					<DemoPill
						label={lastError ? lastError.code : ready ? '播放正常' : '加载中'}
						color={lastError ? '#EF4444' : ready ? '#10B981' : '#6366F1'}
					/>
				</View>

				<View style={styles.videoBox}>
					<Video
						style={StyleSheet.absoluteFill}
						source={source}
						muted
						repeat
						resizeMode="cover"
						onReadyForDisplay={() => {
							setReady(true);
							setLastError(null);
						}}
						onError={event => {
							setReady(false);
							setLastError(event);
						}}
					/>
				</View>

				{lastError ? (
					<View style={styles.errorBox}>
						<Text style={styles.errorCode}>code: {lastError.code}</Text>
						<Text style={styles.errorMsg}>{lastError.message}</Text>
					</View>
				) : (
					<Text style={styles.okHint}>当前无异常，点击下方按钮注入各类故障并测试原位恢复。</Text>
				)}
			</DemoPanel>

			<DemoPanel>
				<Text style={styles.panelTitle}>故障注入与恢复</Text>
				<View style={styles.stack}>
					<DemoButton title="注入缺失路径 (IO_ERROR)" variant="outline" onPress={triggerMissingFile} />
					<DemoButton title="注入损坏 MP4 (DECODER_ERROR)" variant="outline" onPress={triggerCorruptFile} />
					<DemoButton title="注入不可达 URL (NETWORK_ERROR)" variant="outline" onPress={triggerBadUrl} />
					<DemoButton title="恢复播放正常 MP4" onPress={recoverNormal} />
				</View>
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(VideoErrorScreen);

const styles = StyleSheet.create({
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 10,
		gap: 8,
	},
	panelTitle: {
		flex: 1,
		color: demoTheme.colors.text,
		fontSize: 14.5,
		fontWeight: '700',
	},
	videoBox: {
		width: '100%',
		aspectRatio: 16 / 9,
		borderRadius: 14,
		overflow: 'hidden',
		backgroundColor: '#0F1117',
		marginBottom: 10,
	},
	errorBox: {
		backgroundColor: '#FEF2F2',
		borderRadius: 10,
		padding: 10,
		borderWidth: 1,
		borderColor: '#FECACA',
	},
	errorCode: {
		color: '#B91C1C',
		fontSize: 12,
		fontWeight: '700',
	},
	errorMsg: {
		color: '#991B1B',
		fontSize: 12,
		lineHeight: 17,
		marginTop: 2,
	},
	okHint: {
		color: demoTheme.colors.muted,
		fontSize: 12.5,
		lineHeight: 18,
	},
	stack: {
		gap: 10,
		marginTop: 10,
	},
});
