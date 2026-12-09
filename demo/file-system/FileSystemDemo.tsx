import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import FileSystem, {
	Dirs,
	isCancelledError,
	isTimeoutError,
	joinPath,
} from '@sdcx/file-system';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';

const DEMO_DIR = () => joinPath(Dirs.cache, 'sdcx-fs-demo');
const SAMPLE_DOWNLOAD_URL =
	'https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf';
const NOT_FOUND_URL = 'https://httpbin.org/status/404';
const UPLOAD_PUT_URL = 'https://httpbin.org/put';
const UPLOAD_POST_URL = 'https://httpbin.org/post';

interface LogEntry {
	id: number;
	kind: 'info' | 'ok' | 'err';
	text: string;
}

function formatBytes(bytes: number): string {
	if (bytes < 0) {
		return '?';
	}
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	if (bytes < 1024 * 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
	}
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function FileSystemDemo() {
	const [logs, setLogs] = useState<LogEntry[]>([]);
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState<number | null>(null);
	const [activeDownload, setActiveDownload] = useState(false);
	const seqRef = useRef(0);
	const busyRef = useRef(false);
	const activeDownloadRef = useRef(false);
	const abortRef = useRef<AbortController | null>(null);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
		};
	}, []);

	const appendLog = useCallback((kind: LogEntry['kind'], text: string) => {
		seqRef.current += 1;
		const id = seqRef.current;
		setLogs(prev => [{ id, kind, text }, ...prev].slice(0, 40));
	}, []);

	const runStep = useCallback(
		async (label: string, fn: () => Promise<void>) => {
			if (busyRef.current) {
				return;
			}
			busyRef.current = true;
			setBusy(true);
			appendLog('info', `▶ ${label}`);
			try {
				await fn();
			} catch (error) {
				const err = error as { code?: string; message?: string };
				appendLog('err', `✗ ${label} 失败: [${err.code ?? 'ERR'}] ${err.message ?? String(error)}`);
			} finally {
				busyRef.current = false;
				setBusy(false);
			}
		},
		[appendLog],
	);

	const handleInspectStorage = useCallback(() => {
		runStep('读取目录常量与存储空间', async () => {
			const info = await FileSystem.getStorageInfo();
			appendLog(
				'ok',
				`document=${Dirs.document}\ncache=${Dirs.cache}\ntemporary=${Dirs.temporary}\nfree=${formatBytes(
					info.freeBytes,
				)} / total=${formatBytes(info.totalBytes)}`,
			);
		});
	}, [appendLog, runStep]);

	const handleCrudAndUtf8 = useCallback(() => {
		runStep('原子读写 / 覆盖拷贝 / 大文本 UTF-8 测速', async () => {
			const root = DEMO_DIR();
			await FileSystem.mkdir(root);

			const notePath = joinPath(root, 'note.txt');
			const content = '你好 @sdcx/file-system 🚀\n第二行 UTF-8 校验';
			await FileSystem.writeFile(notePath, content, { encoding: 'utf8', atomic: true });
			const readBack = await FileSystem.readFile(notePath, 'utf8');
			if (readBack !== content) {
				throw new Error('UTF-8 读回内容不一致');
			}
			const b64 = await FileSystem.readFile(notePath, 'base64');
			const b64Path = joinPath(root, 'note-from-b64.txt');
			await FileSystem.writeFile(b64Path, b64, 'base64');
			const b64Back = await FileSystem.readFile(b64Path, 'utf8');
			if (b64Back !== content) {
				throw new Error('Base64 往返内容不一致');
			}

			const copyPath = joinPath(root, 'copy.txt');
			await FileSystem.writeFile(copyPath, 'old-data');
			await FileSystem.copyFile(notePath, copyPath, { overwrite: true });
			const movedPath = joinPath(root, 'moved.txt');
			await FileSystem.writeFile(movedPath, 'old-moved');
			await FileSystem.moveFile(copyPath, movedPath, { overwrite: true });
			const movedStat = await FileSystem.stat(movedPath);

			const largePath = joinPath(root, 'large-utf8.json');
			const chunk = '{"code":1001,"msg":"割草机事件配置测试文本","ok":true},\n';
			const payload = `[${chunk.repeat(24000)}{}]`;
			const tWrite0 = Date.now();
			await FileSystem.writeFile(largePath, payload, { encoding: 'utf8', atomic: true });
			const writeMs = Date.now() - tWrite0;
			const tRead0 = Date.now();
			const largeRead = await FileSystem.readFile(largePath, 'utf8');
			const readMs = Date.now() - tRead0;

			const entries = await FileSystem.readDir(root);
			appendLog(
				'ok',
				`CRUD 通过 (${entries.length} 项, moved=${movedStat.size}B)\n1.5MB UTF-8 写入 ${writeMs}ms / 读取 ${readMs}ms (${formatBytes(
					largeRead.length,
				)})`,
			);
		});
	}, [appendLog, runStep]);

	const handleConcatAndHash = useCallback(() => {
		runStep('原生流式拼接 concatFiles + MD5/SHA-256 哈希', async () => {
			const root = DEMO_DIR();
			const mainLog = joinPath(root, 'main.log');
			const shard1 = joinPath(root, 'trace-01.log');
			const shard2 = joinPath(root, 'trace-02.log');
			const merged = joinPath(root, 'merged.log');

			await FileSystem.writeFile(mainLog, '2026-12-04 [INFO] app startup\n');
			await FileSystem.appendFile(mainLog, '2026-12-04 [INFO] map loaded\n');
			await FileSystem.writeFile(shard1, '{"t":1,"x":1.2,"y":3.4}\n');
			await FileSystem.writeFile(shard2, '{"t":2,"x":1.5,"y":3.8}\n');

			const totalBytes = await FileSystem.concatFiles([mainLog, shard1, shard2], merged, {
				separator: '# --- shard ---\n',
				overwrite: true,
			});
			const md5 = await FileSystem.hash(merged, 'md5');
			const sha256 = await FileSystem.hash(merged, 'sha256');
			appendLog(
				'ok',
				`合并完成 ${totalBytes}B\nmd5=${md5}\nsha256=${sha256.slice(0, 24)}...`,
			);
		});
	}, [appendLog, runStep]);

	const handleDownload = useCallback(async () => {
		if (activeDownloadRef.current) {
			return;
		}
		const controller = new AbortController();
		abortRef.current = controller;
		activeDownloadRef.current = true;
		setActiveDownload(true);
		setProgress(0);
		appendLog('info', '▶ 开始原子下载样本 PDF（支持中途取消）');
		try {
			const dest = joinPath(DEMO_DIR(), 'sample-download.pdf');
			const t0 = Date.now();
			const result = await FileSystem.downloadFile({
				url: SAMPLE_DOWNLOAD_URL,
				destination: dest,
				atomic: true,
				timeoutMs: 30_000,
				progressIntervalMs: 60,
				signal: controller.signal,
				onProgress: e => {
					setProgress(e.progress >= 0 ? e.progress : null);
				},
			});
			const elapsed = Date.now() - t0;
			const sha = result.statusCode === 200 ? await FileSystem.hash(dest, 'sha256') : '-';
			appendLog(
				'ok',
				`下载完成 HTTP ${result.statusCode} · ${formatBytes(
					result.bytesWritten,
				)} · ${elapsed}ms\nsha256=${sha.slice(0, 20)}...`,
			);
		} catch (error) {
			if (isCancelledError(error)) {
				appendLog('ok', '✓ 已按 AbortSignal 取消下载（ECANCELLED，无残留）');
			} else if (isTimeoutError(error)) {
				appendLog('err', '✗ 下载超时（ETIMEOUT）');
			} else {
				const err = error as { code?: string; message?: string };
				appendLog('err', `✗ 下载失败: [${err.code ?? 'ERR'}] ${err.message ?? String(error)}`);
			}
		} finally {
			abortRef.current = null;
			activeDownloadRef.current = false;
			setActiveDownload(false);
			setProgress(null);
		}
	}, [appendLog]);

	const handleCancelDownload = useCallback(() => {
		abortRef.current?.abort();
	}, []);

	const handleDownloadErrorBodyAndTimeout = useCallback(() => {
		runStep('非 2xx 错误体捕获（不污染目标文件）+ 超时边界', async () => {
			const target = joinPath(DEMO_DIR(), 'should-not-exist-404.bin');
			await FileSystem.unlink(target, { ignoreNotFound: true });

			const res = await FileSystem.downloadFile({
				url: NOT_FOUND_URL,
				destination: target,
				atomic: true,
				maxErrorBodyBytes: 4096,
				timeoutMs: 15_000,
			});
			const polluted = await FileSystem.exists(target);
			if (polluted) {
				throw new Error('404 响应意外写入了目标文件');
			}

			let timeoutCaught = false;
			try {
				await FileSystem.downloadFile({
					url: SAMPLE_DOWNLOAD_URL,
					destination: joinPath(DEMO_DIR(), 'timeout-test.pdf'),
					timeoutMs: 1,
				});
			} catch (err) {
				timeoutCaught = isTimeoutError(err);
			}

			appendLog(
				'ok',
				`404 检测通过: status=${res.statusCode}, polluted=${polluted}, errorBodyLen=${
					res.errorBody?.length ?? 0
				}\n1ms 超时检测: ETIMEOUT=${timeoutCaught}`,
			);
		});
	}, [appendLog, runStep]);

	const handleUploadTests = useCallback(() => {
		runStep('原生流式上传（Binary PUT & Multipart POST）', async () => {
			const file = joinPath(DEMO_DIR(), 'upload-log.txt');
			await FileSystem.writeFile(
				file,
				`upload-test ${new Date().toISOString()}\n` + 'line-payload-0123456789\n'.repeat(100),
			);

			const putRes = await FileSystem.uploadFile({
				url: UPLOAD_PUT_URL,
				filePath: file,
				mode: 'binary',
				method: 'PUT',
				headers: { 'Content-Type': 'text/plain' },
				timeoutMs: 20_000,
			});

			const postRes = await FileSystem.uploadFile({
				url: UPLOAD_POST_URL,
				filePath: file,
				mode: 'multipart',
				fieldName: 'log',
				fileName: 'device.log',
				mimeType: 'text/plain',
				fields: { source: 'sdcx-demo' },
				timeoutMs: 20_000,
			});

			appendLog(
				'ok',
				`Binary PUT: HTTP ${putRes.statusCode}, sent=${formatBytes(
					putRes.bytesSent,
				)}, bodyLen=${putRes.body.length}\nMultipart POST: HTTP ${
					postRes.statusCode
				}, sent=${formatBytes(postRes.bytesSent)}, bodyLen=${postRes.body.length}`,
			);
		});
	}, [appendLog, runStep]);

	const handleCleanDemoDir = useCallback(() => {
		runStep('递归清理 Demo 缓存目录', async () => {
			await FileSystem.unlink(DEMO_DIR(), { recursive: true, ignoreNotFound: true });
			const stillExists = await FileSystem.exists(DEMO_DIR());
			appendLog('ok', `清理完成, exists=${stillExists}`);
		});
	}, [appendLog, runStep]);

	return (
		<DemoScreen
			title="FileSystem"
			subtitle="零依赖新架构文件系统与流式传输（TurboModule）"
			eyebrow="Storage & Transfer">
			<DemoSectionTitle title="本地文件与大文本" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<DemoButton
						title="目录常量与存储空间"
						variant="secondary"
						disabled={busy}
						onPress={handleInspectStorage}
					/>
					<DemoButton
						title="原子读写 / 覆盖 / 1.5MB UTF-8 测速"
						variant="primary"
						disabled={busy}
						onPress={handleCrudAndUtf8}
					/>
					<DemoButton
						title="原生 concatFiles 拼接 + MD5/SHA256"
						variant="secondary"
						disabled={busy}
						onPress={handleConcatAndHash}
					/>
					<DemoButton
						title="递归清理测试目录"
						variant="outline"
						disabled={busy}
						onPress={handleCleanDemoDir}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="网络下载与上传" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<View style={styles.row}>
						<DemoButton
							title={
								activeDownload
									? `下载中 ${progress != null ? `${Math.round(progress * 100)}%` : '...'}`
									: '原子下载样本 PDF'
							}
							variant="primary"
							disabled={activeDownload}
							style={styles.flexButton}
							onPress={handleDownload}
						/>
						<DemoButton
							title="取消"
							variant="outline"
							disabled={!activeDownload}
							onPress={handleCancelDownload}
						/>
					</View>
					<DemoButton
						title="404 错误体捕获 + 超时测试"
						variant="secondary"
						disabled={busy}
						onPress={handleDownloadErrorBodyAndTimeout}
					/>
					<DemoButton
						title="流式上传（PUT Binary + POST Multipart）"
						variant="secondary"
						disabled={busy}
						onPress={handleUploadTests}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="执行日志" meta={`${logs.length} 条`} />
			<DemoPanel style={styles.logPanel}>
				{logs.length === 0 ? (
					<Text style={styles.emptyText}>点击上方按钮验证本地 I/O、哈希与网络传输能力</Text>
				) : (
					logs.map(item => (
						<Text
							key={item.id}
							style={[
								styles.logLine,
								item.kind === 'ok' && styles.logOk,
								item.kind === 'err' && styles.logErr,
							]}>
							{item.text}
						</Text>
					))
				)}
			</DemoPanel>
		</DemoScreen>
	);
}

export default withNavigationItem({})(FileSystemDemo);

const styles = StyleSheet.create({
	card: {
		padding: 14,
	},
	buttonGroup: {
		gap: 10,
	},
	row: {
		flexDirection: 'row',
		gap: 10,
		alignItems: 'center',
	},
	flexButton: {
		flex: 1,
	},
	logPanel: {
		padding: 14,
		gap: 8,
		minHeight: 140,
	},
	emptyText: {
		color: demoTheme.colors.subtle,
		fontSize: 13,
	},
	logLine: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		lineHeight: 17,
		fontFamily: 'Courier',
	},
	logOk: {
		color: '#0F766E',
	},
	logErr: {
		color: '#B91C1C',
	},
});
