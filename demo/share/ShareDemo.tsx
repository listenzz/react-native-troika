import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import FileSystem, { Dirs, joinPath } from '@sdcx/file-system';
import Share, {
	IOSActivityType,
	isShareError,
	type ShareAnchor,
} from '@sdcx/share';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';

const DEMO_DIR = () => joinPath(Dirs.cache, 'sdcx-share-demo');

// 64x64 monochrome ring icon PNG generated deterministically for offline demo testing.
const SAMPLE_PNG_BASE64 =
	'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAA4ElEQVR42u3b2xGAMAhE0S3DGfvvMH5rCT4CBPAykwL2JB9KiMY4zj8vAQAAAAAAELS2bX+02gA8DbwSRJmDR0CoQnBPCFUK7gGhquGtEFQ5vAWCqoefRVCH8DMI6hL+K4I6hf+CoG7h3yKEA9xVSoCI4B4QKQBmaznAyvARCG4A1rUEIEt4TwRzAO8CIDNAVIUAZNx9j1OgartvfQoAAAAAAAAAAAA+hPgU5mcIABoitMRoitIW52KEqzEuR7keZ0CCERmGpBiTY1CSUVmGpRmX58EET2Z4NAUAAAAA0Hxdyj/hY7u1XykAAAAASUVORK5CYII=';

interface LogEntry {
	id: number;
	kind: 'info' | 'ok' | 'err';
	text: string;
}

interface DemoFiles {
	pdfPath: string;
	logPath: string;
	jsonPath: string;
	imagePath: string;
	unsupportedPath: string;
}

function buildSamplePdf(): string {
	const stream = [
		'BT',
		'/F1 20 Tf',
		'56 760 Td',
		'(@sdcx/share Sample PDF) Tj',
		'/F1 12 Tf',
		'0 -32 Td',
		'(Generated offline via @sdcx/file-system for QuickLook & ACTION_VIEW testing.) Tj',
		'0 -22 Td',
		'(Zero third-party native dependencies on iOS and Android.) Tj',
		'ET',
	].join('\n');

	const objects = [
		'1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
		'2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
		'3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
		'4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
		`5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
	];

	let pdf = '%PDF-1.4\n';
	const offsets: number[] = [0];
	for (const obj of objects) {
		offsets.push(pdf.length);
		pdf += obj;
	}

	const xrefOffset = pdf.length;
	pdf += `xref\n0 ${objects.length + 1}\n`;
	pdf += '0000000000 65535 f \n';
	for (let i = 1; i <= objects.length; i += 1) {
		pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
	}
	pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
	pdf += `startxref\n${xrefOffset}\n%%EOF\n`;
	return pdf;
}

async function ensureSampleFiles(): Promise<DemoFiles> {
	const root = DEMO_DIR();
	await FileSystem.mkdir(root);

	const pdfPath = joinPath(root, 'sample-report.pdf');
	const logPath = joinPath(root, 'raw-20261204.log');
	const jsonPath = joinPath(root, 'diagnostics.json');
	const imagePath = joinPath(root, 'badge.png');
	const unsupportedPath = joinPath(root, 'firmware.sdcxbin');

	if (!(await FileSystem.exists(pdfPath))) {
		await FileSystem.writeFile(pdfPath, buildSamplePdf(), 'utf8');
	}
	if (!(await FileSystem.exists(logPath))) {
		await FileSystem.writeFile(
			logPath,
			[
				'[2026-12-04 22:30:00.120] INFO  @sdcx/share diagnostic log sample',
				'[2026-12-04 22:30:00.455] INFO  TurboModule=RNShare NewArch=true',
				'[2026-12-04 22:30:01.002] OK    中文 UTF-8 预览与改名分享测试正常',
			].join('\n'),
			'utf8',
		);
	}
	if (!(await FileSystem.exists(jsonPath))) {
		await FileSystem.writeFile(
			jsonPath,
			JSON.stringify(
				{
					package: '@sdcx/share',
					version: '1.0.0',
					zeroThirdPartyNativeDeps: true,
				},
				null,
				2,
			),
			'utf8',
		);
	}
	if (!(await FileSystem.exists(imagePath))) {
		await FileSystem.writeFile(imagePath, SAMPLE_PNG_BASE64, 'base64');
	}
	if (!(await FileSystem.exists(unsupportedPath))) {
		await FileSystem.writeFile(unsupportedPath, 'AAECAwQFBgcICQ==', 'base64');
	}

	return { pdfPath, logPath, jsonPath, imagePath, unsupportedPath };
}

type ViewRef = React.ComponentRef<typeof View>;

function measureAnchor(view: ViewRef | null): Promise<ShareAnchor | undefined> {
	return new Promise(resolve => {
		if (!view || typeof view.measureInWindow !== 'function') {
			resolve(undefined);
			return;
		}
		view.measureInWindow((x: number, y: number, width: number, height: number) => {
			if (Number.isFinite(x) && Number.isFinite(y)) {
				resolve({ x, y, width, height });
			} else {
				resolve(undefined);
			}
		});
	});
}

function ShareDemo() {
	const [logs, setLogs] = useState<LogEntry[]>([]);
	const busyRef = useRef(false);
	const seqRef = useRef(0);
	const openWithAnchorRef = useRef<ViewRef>(null);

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
			appendLog('info', `▶ ${label}`);
			try {
				await fn();
			} catch (error) {
				const err = error as { code?: string; message?: string };
				appendLog(
					'err',
					`✗ ${label} 失败: [${err.code ?? 'ERR'}] ${err.message ?? String(error)}`,
				);
			} finally {
				busyRef.current = false;
			}
		},
		[appendLog],
	);

	const handleShareTextAndLink = useCallback(() => {
		runStep('分享文本与链接', async () => {
			const res = await Share.share({
				title: '@sdcx/share 示例链接',
				subject: 'React Native Troika 组件库',
				message: '来自 @sdcx/share 的跨平台系统分享测试',
				url: 'https://github.com/listenzz/react-native-troika',
				excludedActivityTypes: [IOSActivityType.assignToContact],
			});
			appendLog(
				'ok',
				`action=${res.action}${res.activityType ? ` activity=${res.activityType}` : ''}`,
			);
		});
	}, [appendLog, runStep]);

	const handleShareRenamedLog = useCallback(() => {
		runStep('分享单文件（.log 改名暂存）', async () => {
			const { logPath } = await ensureSampleFiles();
			const res = await Share.share({
				title: '导出设备诊断日志',
				subject: '设备日志导出',
				file: {
					path: logPath,
					filename: 'device-diagnostic-report.txt',
					mimeType: 'text/plain',
				},
			});
			appendLog(
				'ok',
				`action=${res.action}${res.activityType ? ` activity=${res.activityType}` : ''}`,
			);
		});
	}, [appendLog, runStep]);

	const handleSharePdf = useCallback(() => {
		runStep('分享 PDF 文件（零拷贝直出）', async () => {
			const { pdfPath } = await ensureSampleFiles();
			const res = await Share.share({
				title: '示例 PDF 报告',
				file: pdfPath,
			});
			appendLog(
				'ok',
				`action=${res.action}${res.activityType ? ` activity=${res.activityType}` : ''}`,
			);
		});
	}, [appendLog, runStep]);

	const handleShareMultipleFiles = useCallback(() => {
		runStep('多文件混合分享（PNG + JSON + PDF）', async () => {
			const { imagePath, jsonPath, pdfPath } = await ensureSampleFiles();
			const res = await Share.share({
				title: '诊断资料打包（3 个文件）',
				message: '附带图片、JSON 配置与 PDF 报告',
				files: [imagePath, jsonPath, pdfPath],
			});
			appendLog(
				'ok',
				`action=${res.action}${res.activityType ? ` activity=${res.activityType}` : ''}`,
			);
		});
	}, [appendLog, runStep]);

	const handlePreviewPdf = useCallback(() => {
		runStep('快速预览 PDF（QuickLook / ACTION_VIEW）', async () => {
			const { pdfPath } = await ensureSampleFiles();
			const supported = await Share.canPreviewFile(pdfPath, 'application/pdf');
			appendLog('info', `canPreviewFile(pdf) = ${supported}`);
			await Share.previewFile(pdfPath, {
				title: '示例诊断报告.pdf',
				mimeType: 'application/pdf',
			});
			appendLog('ok', 'PDF 预览已关闭');
		});
	}, [appendLog, runStep]);

	const handlePreviewLog = useCallback(() => {
		runStep('快速预览 .log（自动文本桥接）', async () => {
			const { logPath } = await ensureSampleFiles();
			const supported = await Share.canPreviewFile(logPath, 'text/plain');
			appendLog('info', `canPreviewFile(.log, text/plain) = ${supported}`);
			await Share.previewFile(logPath, {
				title: '设备诊断日志',
				mimeType: 'text/plain',
			});
			appendLog('ok', '日志预览已关闭');
		});
	}, [appendLog, runStep]);

	const handleOpenWith = useCallback(() => {
		runStep('其他应用打开（openWith + 锚点）', async () => {
			const { pdfPath } = await ensureSampleFiles();
			const anchor = await measureAnchor(openWithAnchorRef.current);
			const res = await Share.openWith(pdfPath, {
				title: '选择应用打开 PDF',
				mimeType: 'application/pdf',
				anchor,
			});
			appendLog(
				'ok',
				`action=${res.action}${res.activityType ? ` activity=${res.activityType}` : ''}`,
			);
		});
	}, [appendLog, runStep]);

	const handleEdgeCasesAndCache = useCallback(() => {
		runStep('异常错误码与暂存缓存清理验证', async () => {
			const { unsupportedPath } = await ensureSampleFiles();
			const results: string[] = [];

			// 1. file:// mistakenly passed to url -> EINVAL
			try {
				await Share.share({ url: 'file:///tmp/test.txt' });
				results.push('url-file: unexpected resolve');
			} catch (e) {
				results.push(`url-file=${isShareError(e) ? e.code : 'ERR'}`);
			}

			// 2. missing file -> ENOENT
			try {
				await Share.share({ file: joinPath(DEMO_DIR(), 'not-exists.pdf') });
				results.push('missing: unexpected resolve');
			} catch (e) {
				results.push(`missing=${isShareError(e, 'ENOENT') ? e.code : String(e)}`);
			}

			// 3. unsupported custom binary -> canPreviewFile, previewFile & openWith
			const canPreviewBin = await Share.canPreviewFile(unsupportedPath);
			results.push(`canPreview(.sdcxbin)=${canPreviewBin}`);
			try {
				await Share.previewFile(unsupportedPath);
				results.push('preview(.sdcxbin)=resolved');
			} catch (e) {
				const tag = isShareError(e) ? e.code : 'ERR';
				results.push(`preview(.sdcxbin)=${tag}`);
			}
			try {
				await Share.openWith(unsupportedPath);
				results.push('openWith(.sdcxbin)=resolved');
			} catch (e) {
				const tag = isShareError(e) ? e.code : 'ERR';
				results.push(`openWith(.sdcxbin)=${tag}`);
			}

			// 4. clear staging cache
			await Share.clearCache();
			results.push('clearCache=ok');

			appendLog('ok', results.join('\n'));
		});
	}, [appendLog, runStep]);

	return (
		<DemoScreen
			eyebrow="TURBOMODULE · ZERO NATIVE DEPS"
			title="Share"
			subtitle="系统分享面板（文本/链接/单多文件）、QuickLook/ACTION_VIEW 预览与显式其他应用打开">
			<DemoSectionTitle title="系统分享面板（share）" meta="UIActivityVC · Sharesheet" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<DemoButton title="分享文本与网页链接" onPress={handleShareTextAndLink} />
					<DemoButton
						title="分享单文件（.log 改名暂存）"
						variant="secondary"
						onPress={handleShareRenamedLog}
					/>
					<DemoButton
						title="分享 PDF 文件（零拷贝直出）"
						variant="secondary"
						onPress={handleSharePdf}
					/>
					<DemoButton
						title="多文件混合分享（PNG + JSON + PDF）"
						variant="secondary"
						onPress={handleShareMultipleFiles}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="文档预览与外部打开" meta="QuickLook · FileProvider" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<DemoButton title="快速预览 PDF 文档" onPress={handlePreviewPdf} />
					<DemoButton
						title="快速预览 .log 日志（文本桥接）"
						variant="secondary"
						onPress={handlePreviewLog}
					/>
					<View ref={openWithAnchorRef} collapsable={false}>
						<DemoButton
							title="其他应用打开 PDF（openWith + 锚点）"
							variant="secondary"
							onPress={handleOpenWith}
						/>
					</View>
					<DemoButton
						title="错误码边界检查 + 清空暂存缓存"
						variant="outline"
						onPress={handleEdgeCasesAndCache}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="执行日志" meta={`${logs.length} 条`} />
			<DemoPanel style={styles.logPanel}>
				{logs.length === 0 ? (
					<Text style={styles.emptyText}>
						点击上方按钮测试系统分享、文档预览、其他应用打开及边界错误码
					</Text>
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

export default withNavigationItem({})(ShareDemo);

const styles = StyleSheet.create({
	card: {
		padding: 14,
	},
	buttonGroup: {
		gap: 10,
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
