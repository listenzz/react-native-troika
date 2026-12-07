import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Audio, {
	type AudioInterruptionMode,
	createAudioPlayer,
	createAudioRecorder,
	createSoundEffect,
	isAudioError,
	type ResolvedAudioSessionConfig,
	useAudioPlayer,
	useAudioRoute,
} from '@sdcx/audio';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';
import { useToast } from '../overlay/Toast';
import { DEMO_TRACKS, formatAudioTime } from './audioSamples';

const INTERRUPTION_MODES: AudioInterruptionMode[] = ['doNotMix', 'duckOthers', 'mixWithOthers'];

interface SelfCheckItem {
	name: string;
	ok: boolean;
	detail: string;
}

function AudioSessionScreen() {
	const toast = useToast();
	const route = useAudioRoute();
	const [config, setConfig] = useState<ResolvedAudioSessionConfig | null>(null);
	const [eventLogs, setEventLogs] = useState<string[]>([]);
	const [checks, setChecks] = useState<SelfCheckItem[]>([]);
	const [runningChecks, setRunningChecks] = useState(false);

	const { player: playerA, status: statusA } = useAudioPlayer(DEMO_TRACKS[0].source, {
		loop: true,
		volume: 0.7,
	});
	const { player: playerB, status: statusB } = useAudioPlayer(DEMO_TRACKS[1].source, {
		loop: true,
		volume: 0.7,
	});

	const appendLog = useCallback((text: string) => {
		const ts = new Date().toLocaleTimeString();
		setEventLogs(prev => [`[${ts}] ${text}`, ...prev].slice(0, 10));
	}, []);

	const refreshConfig = useCallback(async () => {
		const latest = await Audio.getSessionConfig();
		setConfig(latest);
	}, []);

	useEffect(() => {
		refreshConfig().catch(() => {});

		const unsubInterrupt = Audio.addInterruptionListener(evt => {
			appendLog(`中断 ${evt.type} (${evt.reason}, shouldResume=${evt.shouldResume})`);
		});
		const unsubRoute = Audio.addRouteChangeListener(evt => {
			appendLog(`路由变更 ${evt.reason} -> ${evt.route.type} (${evt.route.name})`);
		});

		return () => {
			unsubInterrupt();
			unsubRoute();
			Audio.configureSession({
				playThroughEarpiece: false,
				disableAudioSessionManagement: false,
			}).catch(() => {});
		};
	}, [appendLog, refreshConfig]);

	const patchSession = useCallback(
		async (patch: Partial<ResolvedAudioSessionConfig>) => {
			try {
				await Audio.configureSession(patch);
				await refreshConfig();
			} catch (err) {
				toast.text(err instanceof Error ? err.message : '更新会话配置失败');
			}
		},
		[refreshConfig, toast],
	);

	const runSelfChecks = useCallback(async () => {
		setRunningChecks(true);
		const results: SelfCheckItem[] = [];

		// 1. Empty URI -> EINVAL
		try {
			const tmp = createAudioPlayer();
			try {
				await tmp.replace('   ');
				results.push({ name: '空 URI 校验', ok: false, detail: '未按预期抛出 EINVAL' });
			} catch (err) {
				const ok = isAudioError(err, 'EINVAL');
				results.push({
					name: '空 URI 校验',
					ok,
					detail: ok ? '捕获 EINVAL' : String(err),
				});
			} finally {
				await tmp.release();
			}
		} catch (err) {
			results.push({ name: '空 URI 校验', ok: false, detail: String(err) });
		}

		// 2. Missing local file -> ENOENT
		try {
			const tmp = createAudioPlayer();
			try {
				await tmp.replace('/path/that/does/not/exist/ghost.m4a');
				results.push({ name: '缺失本地文件', ok: false, detail: '未按预期抛出 ENOENT' });
			} catch (err) {
				const ok = isAudioError(err, 'ENOENT');
				results.push({
					name: '缺失本地文件',
					ok,
					detail: ok ? '捕获 ENOENT' : String(err),
				});
			} finally {
				await tmp.release();
			}
		} catch (err) {
			results.push({ name: '缺失本地文件', ok: false, detail: String(err) });
		}

		// 3. Remote URL passed to SoundEffect -> EINVAL
		try {
			const sfx = await createSoundEffect({ uri: 'https://example.com/sound.mp3' });
			await sfx.unload();
			results.push({
				name: 'SoundEffect 拒绝远程 URL',
				ok: false,
				detail: '未按预期抛出 EINVAL',
			});
		} catch (err) {
			const ok = isAudioError(err, 'EINVAL');
			results.push({
				name: 'SoundEffect 拒绝远程 URL',
				ok,
				detail: ok ? '捕获 EINVAL' : String(err),
			});
		}

		// 4. Recorder permission or busy guard
		try {
			const perm = await Audio.getRecordingPermissionStatus();
			if (perm !== 'granted') {
				const r1 = createAudioRecorder();
				try {
					await r1.start();
					await r1.cancel();
					results.push({
						name: '无权限录音拦截',
						ok: false,
						detail: '未按预期抛出 EPERMISSION',
					});
				} catch (err) {
					const ok = isAudioError(err, 'EPERMISSION');
					results.push({
						name: '无权限录音拦截',
						ok,
						detail: ok ? '捕获 EPERMISSION' : String(err),
					});
				} finally {
					await r1.release();
				}
			} else {
				const r1 = createAudioRecorder();
				const r2 = createAudioRecorder();
				try {
					await r1.start();
					try {
						await r2.start();
						await r2.cancel();
						results.push({
							name: '双录音器并发 EBUSY 保护',
							ok: false,
							detail: '未按预期抛出 EBUSY',
						});
					} catch (err) {
						const ok = isAudioError(err, 'EBUSY');
						results.push({
							name: '双录音器并发 EBUSY 保护',
							ok,
							detail: ok ? '捕获 EBUSY' : String(err),
						});
					}
				} finally {
					await r1.cancel().catch(() => {});
					await r1.release();
					await r2.release();
				}
			}
		} catch (err) {
			results.push({ name: '录音边界保护', ok: false, detail: String(err) });
		}

		// 5. Session & route contract
		try {
			const currentRoute = await Audio.getAudioRoute();
			const currentCfg = await Audio.getSessionConfig();
			const ok =
				typeof currentRoute.type === 'string' &&
				typeof currentCfg.playsInSilentMode === 'boolean';
			results.push({
				name: '会话配置与路由查询',
				ok,
				detail: `route=${currentRoute.type}, mode=${currentCfg.interruptionMode}`,
			});
		} catch (err) {
			results.push({ name: '会话配置与路由查询', ok: false, detail: String(err) });
		}

		// 6. Error guard & released instance contract
		try {
			const foreign = Object.assign(new Error('foreign'), { code: 'EFOREIGN' });
			const rejectedForeign = !isAudioError(foreign);
			const tmp = createAudioPlayer();
			await tmp.release();
			let caughtReleased = false;
			try {
				await tmp.play();
			} catch (err) {
				caughtReleased = isAudioError(err, 'ECANCELLED');
			}
			const ok = rejectedForeign && caughtReleased;
			results.push({
				name: '错误守卫与释放后拦截',
				ok,
				detail: ok ? '拒绝未知 code 且捕获 ECANCELLED' : `foreign=${rejectedForeign}, released=${caughtReleased}`,
			});
		} catch (err) {
			results.push({ name: '错误守卫与释放后拦截', ok: false, detail: String(err) });
		}

		setChecks(results);
		setRunningChecks(false);
		const passed = results.filter(r => r.ok).length;
		toast.text(`边界自检完成：${passed}/${results.length} 通过`);
	}, [toast]);

	return (
		<DemoScreen
			title="会话治理、路由与边界自检"
			subtitle="AudioSession / AudioFocus、听筒路由、双实例并行与错误码验证"
			eyebrow="AudioSession"
		>
			<DemoSectionTitle title="实时音频输出路由" />
			<DemoPanel style={styles.panel}>
				<View style={styles.routeRow}>
					<View style={styles.flexOne}>
						<Text style={styles.routeType}>{route.type.toUpperCase()}</Text>
						<Text style={styles.routeName}>{route.name || '系统默认输出'}</Text>
					</View>
					<View style={styles.flagsWrap}>
						{route.isSpeaker ? <Text style={styles.flag}>扬声器</Text> : null}
						{route.isEarpiece ? <Text style={styles.flag}>听筒</Text> : null}
						{route.isHeadphones ? <Text style={styles.flag}>有线耳机</Text> : null}
						{route.isBluetooth ? <Text style={styles.flag}>蓝牙</Text> : null}
					</View>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="全局会话配置（Audio.configureSession）" />
			<DemoPanel style={styles.panel}>
				<Text style={styles.subLabel}>中断 / 焦点共存模式</Text>
				<View style={styles.chipRow}>
					{INTERRUPTION_MODES.map(mode => {
						const active = config?.interruptionMode === mode;
						return (
							<Pressable
								key={mode}
								onPress={() => patchSession({ interruptionMode: mode })}
								style={[styles.chip, active && styles.chipActive]}
							>
								<Text style={[styles.chipText, active && styles.chipTextActive]}>
									{mode}
								</Text>
							</Pressable>
						);
					})}
				</View>

				<View style={styles.chipRow}>
					<Pressable
						onPress={() =>
							patchSession({ playThroughEarpiece: !config?.playThroughEarpiece })
						}
						style={[styles.chip, config?.playThroughEarpiece && styles.chipActive]}
					>
						<Text
							style={[
								styles.chipText,
								config?.playThroughEarpiece && styles.chipTextActive,
							]}
						>
							听筒模式：{config?.playThroughEarpiece ? '开' : '关'}
						</Text>
					</Pressable>
					<Pressable
						onPress={() =>
							patchSession({ playsInSilentMode: !config?.playsInSilentMode })
						}
						style={[styles.chip, config?.playsInSilentMode && styles.chipActive]}
					>
						<Text
							style={[
								styles.chipText,
								config?.playsInSilentMode && styles.chipTextActive,
							]}
						>
							静音键仍发声：{config?.playsInSilentMode ? '开' : '关'}
						</Text>
					</Pressable>
					<Pressable
						onPress={() =>
							patchSession({
								staysActiveInBackground: !config?.staysActiveInBackground,
							})
						}
						style={[styles.chip, config?.staysActiveInBackground && styles.chipActive]}
					>
						<Text
							style={[
								styles.chipText,
								config?.staysActiveInBackground && styles.chipTextActive,
							]}
						>
							后台保活：{config?.staysActiveInBackground ? '开' : '关'}
						</Text>
					</Pressable>
					<Pressable
						onPress={() =>
							patchSession({
								disableAudioSessionManagement:
									!config?.disableAudioSessionManagement,
							})
						}
						style={[
							styles.chip,
							config?.disableAudioSessionManagement && styles.chipActive,
						]}
					>
						<Text
							style={[
								styles.chipText,
								config?.disableAudioSessionManagement && styles.chipTextActive,
							]}
						>
							关闭会话托管：{config?.disableAudioSessionManagement ? '开' : '关'}
						</Text>
					</Pressable>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="多实例并行混播验证" />
			<DemoPanel style={styles.panel}>
				<View style={styles.dualRow}>
					<View style={styles.flexOne}>
						<Text style={styles.dualTitle}>实例 A · 晨间和弦</Text>
						<Text style={styles.dualSub}>
							{statusA.state} · {formatAudioTime(statusA.currentTime)}
						</Text>
					</View>
					<DemoButton
						title={statusA.isPlaying ? '暂停 A' : '播放 A'}
						variant={statusA.isPlaying ? 'outline' : 'primary'}
						onPress={() => {
							(statusA.isPlaying ? playerA.pause() : playerA.play()).catch(err =>
								toast.text(err instanceof Error ? err.message : '播放 A 失败'),
							);
						}}
					/>
				</View>
				<View style={[styles.dualRow, styles.dividerTop]}>
					<View style={styles.flexOne}>
						<Text style={styles.dualTitle}>实例 B · 夜色脉冲</Text>
						<Text style={styles.dualSub}>
							{statusB.state} · {formatAudioTime(statusB.currentTime)}
						</Text>
					</View>
					<DemoButton
						title={statusB.isPlaying ? '暂停 B' : '播放 B'}
						variant={statusB.isPlaying ? 'outline' : 'primary'}
						onPress={() => {
							(statusB.isPlaying ? playerB.pause() : playerB.play()).catch(err =>
								toast.text(err instanceof Error ? err.message : '播放 B 失败'),
							);
						}}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="错误码与安全边界一键自检" />
			<DemoPanel style={styles.panel}>
				<DemoButton
					title={runningChecks ? '正在执行自检...' : '运行边界自检（6 项）'}
					variant="primary"
					disabled={runningChecks}
					onPress={runSelfChecks}
				/>
				{checks.map(item => (
					<View key={item.name} style={styles.checkRow}>
						<Text style={[styles.checkBadge, item.ok ? styles.okBadge : styles.failBadge]}>
							{item.ok ? 'PASS' : 'FAIL'}
						</Text>
						<View style={styles.flexOne}>
							<Text style={styles.checkName}>{item.name}</Text>
							<Text style={styles.checkDetail}>{item.detail}</Text>
						</View>
					</View>
				))}
			</DemoPanel>

			<DemoSectionTitle title="中断与路由变更事件流" />
			<DemoPanel style={styles.panel}>
				{eventLogs.length === 0 ? (
					<Text style={styles.emptyLog}>切换听筒或插拔耳机后将实时记录事件</Text>
				) : (
					eventLogs.map((line, idx) => (
						<Text key={`${line}-${idx}`} style={styles.logLine}>
							{line}
						</Text>
					))
				)}
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(AudioSessionScreen);

const styles = StyleSheet.create({
	flexOne: { flex: 1, minWidth: 0 },
	panel: { gap: 12 },
	routeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	routeType: {
		fontSize: 18,
		fontWeight: '700',
		color: demoTheme.colors.text,
	},
	routeName: {
		marginTop: 2,
		fontSize: 12.5,
		color: demoTheme.colors.muted,
	},
	flagsWrap: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 6,
	},
	flag: {
		paddingHorizontal: 9,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
		fontSize: 11.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	subLabel: {
		fontSize: 12.5,
		fontWeight: '600',
		color: demoTheme.colors.muted,
	},
	chipRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		paddingHorizontal: 11,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	chipActive: {
		backgroundColor: demoTheme.colors.text,
	},
	chipText: {
		fontSize: 12,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	chipTextActive: {
		color: '#FFFFFF',
	},
	dualRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	dividerTop: {
		paddingTop: 10,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	dualTitle: {
		fontSize: 14,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	dualSub: {
		marginTop: 2,
		fontSize: 12,
		color: demoTheme.colors.muted,
		fontVariant: ['tabular-nums'],
	},
	checkRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 10,
		paddingTop: 8,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: demoTheme.colors.line,
	},
	checkBadge: {
		paddingHorizontal: 7,
		paddingVertical: 2,
		borderRadius: 6,
		fontSize: 11,
		fontWeight: '700',
		overflow: 'hidden',
	},
	okBadge: {
		backgroundColor: '#ECFDF5',
		color: '#059669',
	},
	failBadge: {
		backgroundColor: '#FEF2F2',
		color: '#DC2626',
	},
	checkName: {
		fontSize: 13.5,
		fontWeight: '600',
		color: demoTheme.colors.text,
	},
	checkDetail: {
		marginTop: 2,
		fontSize: 12,
		color: demoTheme.colors.muted,
	},
	emptyLog: {
		fontSize: 12.5,
		color: demoTheme.colors.subtle,
	},
	logLine: {
		fontSize: 12,
		color: demoTheme.colors.text,
		fontVariant: ['tabular-nums'],
	},
});
