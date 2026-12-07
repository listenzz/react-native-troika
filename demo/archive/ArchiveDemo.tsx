/* eslint-disable no-bitwise */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { withNavigationItem } from 'hybrid-navigation';
import Archive, {
	type ArchiveErrorCode,
	type ArchiveProgressEvent,
	isArchiveError,
} from '@sdcx/archive';
import FileSystem, { Dirs, joinPath } from '@sdcx/file-system';
import {
	DemoButton,
	DemoPanel,
	DemoScreen,
	DemoSectionTitle,
	demoTheme,
} from '../components/DemoKit';

const DEMO_DIR = () => joinPath(Dirs.cache, 'sdcx-archive-demo');

interface LogEntry {
	id: number;
	kind: 'info' | 'ok' | 'err';
	text: string;
}

function formatBytes(bytes: number): string {
	if (bytes < 1024) {
		return `${bytes} B`;
	}
	if (bytes < 1024 * 1024) {
		return `${(bytes / 1024).toFixed(1)} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function asciiBytes(str: string): Uint8Array {
	const out = new Uint8Array(str.length);
	for (let i = 0; i < str.length; i += 1) {
		out[i] = str.charCodeAt(i) & 0xff;
	}
	return out;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
	let out = '';
	const len = bytes.length;
	for (let i = 0; i < len; i += 3) {
		const b0 = bytes[i];
		const b1 = i + 1 < len ? bytes[i + 1] : 0;
		const b2 = i + 2 < len ? bytes[i + 2] : 0;
		out += B64_CHARS[b0 >> 2];
		out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
		out += i + 1 < len ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
		out += i + 2 < len ? B64_CHARS[b2 & 63] : '=';
	}
	return out;
}

function computeCrc32(bytes: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i += 1) {
		crc ^= bytes[i];
		for (let j = 0; j < 8; j += 1) {
			crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
		}
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function writeLE16(buf: Uint8Array, off: number, val: number): void {
	buf[off] = val & 0xff;
	buf[off + 1] = (val >>> 8) & 0xff;
}

function writeLE32(buf: Uint8Array, off: number, val: number): void {
	buf[off] = val & 0xff;
	buf[off + 1] = (val >>> 8) & 0xff;
	buf[off + 2] = (val >>> 16) & 0xff;
	buf[off + 3] = (val >>> 24) & 0xff;
}

/**
 * Builds a minimal valid single-entry STORED ZIP in memory so we can craft
 * deterministic security/edge test vectors (Zip Slip, encrypted flag, bad CRC).
 */
function buildCraftedZip(
	entryName: string,
	payloadText: string,
	opts?: { encrypted?: boolean; corruptPayload?: boolean },
): Uint8Array {
	const nameBytes = asciiBytes(entryName);
	const payload = asciiBytes(payloadText);
	const crc = computeCrc32(payload);
	const writtenPayload = new Uint8Array(payload);
	if (opts?.corruptPayload && writtenPayload.length > 0) {
		writtenPayload[0] ^= 0xff;
	}
	const flags = 0x0800 | (opts?.encrypted ? 0x0001 : 0);

	const lfhLen = 30 + nameBytes.length;
	const cdOffset = lfhLen + writtenPayload.length;
	const cdLen = 46 + nameBytes.length;
	const totalLen = cdOffset + cdLen + 22;

	const out = new Uint8Array(totalLen);
	// Local File Header
	writeLE32(out, 0, 0x04034b50);
	writeLE16(out, 4, 20);
	writeLE16(out, 6, flags);
	writeLE16(out, 8, 0); // STORED
	writeLE32(out, 14, crc);
	writeLE32(out, 18, payload.length);
	writeLE32(out, 22, payload.length);
	writeLE16(out, 26, nameBytes.length);
	out.set(nameBytes, 30);
	out.set(writtenPayload, lfhLen);

	// Central Directory Header
	writeLE32(out, cdOffset + 0, 0x02014b50);
	writeLE16(out, cdOffset + 4, (3 << 8) | 20);
	writeLE16(out, cdOffset + 6, 20);
	writeLE16(out, cdOffset + 8, flags);
	writeLE16(out, cdOffset + 10, 0); // STORED
	writeLE32(out, cdOffset + 16, crc);
	writeLE32(out, cdOffset + 20, payload.length);
	writeLE32(out, cdOffset + 24, payload.length);
	writeLE16(out, cdOffset + 28, nameBytes.length);
	writeLE32(out, cdOffset + 42, 0);
	out.set(nameBytes, cdOffset + 46);

	// EOCD
	const eocdOff = cdOffset + cdLen;
	writeLE32(out, eocdOff + 0, 0x06054b50);
	writeLE16(out, eocdOff + 8, 1);
	writeLE16(out, eocdOff + 10, 1);
	writeLE32(out, eocdOff + 12, cdLen);
	writeLE32(out, eocdOff + 16, cdOffset);
	return out;
}

/**
 * Builds a minimal valid POSIX ustar TAR containing a single crafted entry name
 * (e.g. "../tar-slip.txt") to verify Tar Slip rejection deterministically.
 */
function buildCraftedTar(entryName: string, payloadText: string): Uint8Array {
	const nameBytes = asciiBytes(entryName);
	const payload = asciiBytes(payloadText);
	const paddedPayloadLen = Math.ceil(payload.length / 512) * 512;
	const out = new Uint8Array(512 + paddedPayloadLen + 1024);

	out.set(nameBytes.subarray(0, 100), 0);
	out.set(asciiBytes('0000644\x00'), 100);
	out.set(asciiBytes('0000000\x00'), 108);
	out.set(asciiBytes('0000000\x00'), 116);
	out.set(asciiBytes(`${payload.length.toString(8).padStart(11, '0')}\x00`), 124);
	out.set(asciiBytes(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\x00`), 136);
	out.set(asciiBytes('        '), 148);
	out[156] = '0'.charCodeAt(0);
	out.set(asciiBytes('ustar\x0000'), 257);

	let sum = 0;
	for (let i = 0; i < 512; i += 1) {
		sum += out[i];
	}
	out.set(asciiBytes(`${sum.toString(8).padStart(6, '0')}\x00 `), 148);
	out.set(payload, 512);
	return out;
}

async function expectErrorCode(
	label: string,
	expectedCode: ArchiveErrorCode,
	fn: () => Promise<unknown>,
): Promise<string> {
	try {
		await fn();
	} catch (error) {
		if (isArchiveError(error, expectedCode)) {
			return `${label}: ${expectedCode} ✓`;
		}
		const err = error as { code?: string; message?: string };
		throw new Error(`${label} 期望 ${expectedCode}，实际收到 [${err.code}] ${err.message}`);
	}
	throw new Error(`${label} 期望抛出 ${expectedCode}，但调用却成功了`);
}

function ArchiveDemo() {
	const [logs, setLogs] = useState<LogEntry[]>([]);
	const [busy, setBusy] = useState(false);
	const [activeStress, setActiveStress] = useState(false);
	const [progressInfo, setProgressInfo] = useState<{
		progress: number;
		entry: string;
		label: string;
	} | null>(null);
	const seqRef = useRef(0);
	const busyRef = useRef(false);
	const abortRef = useRef<AbortController | null>(null);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
		};
	}, []);

	const appendLog = useCallback((kind: LogEntry['kind'], text: string) => {
		seqRef.current += 1;
		const id = seqRef.current;
		setLogs(prev => [{ id, kind, text }, ...prev].slice(0, 60));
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

	const verifyZipRoundtrip = useCallback(async () => {
		const root = joinPath(DEMO_DIR(), 'zip-case');
		const srcDir = joinPath(root, 'src');
		const subDir = joinPath(srcDir, '中文目录');
		const emptyDir = joinPath(srcDir, 'empty-dir');
		const outDir = joinPath(root, 'out');
		const multiOutDir = joinPath(root, 'multi-out');
		await FileSystem.unlink(root, { recursive: true, ignoreNotFound: true });
		await FileSystem.mkdir(subDir);
		await FileSystem.mkdir(emptyDir);

		const textFile = joinPath(subDir, '日志_🚀.txt');
		const binFile = joinPath(srcDir, 'payload.bin');
		const sampleText = '你好 @sdcx/archive 🚀\n'.repeat(1200);
		await FileSystem.writeFile(textFile, sampleText, 'utf8');
		const binPayload = new Uint8Array(4096);
		for (let i = 0; i < binPayload.length; i += 1) {
			binPayload[i] = (i * 31 + 17) & 0xff;
		}
		await FileSystem.writeFile(binFile, bytesToBase64(binPayload), 'base64');

		const zipStoredPath = joinPath(root, 'stored.zip');
		const zipDeflatePath = joinPath(root, 'deflate.zip');
		const storedRes = await Archive.zip(srcDir, zipStoredPath, { level: 0 });
		const deflateRes = await Archive.zip(srcDir, zipDeflatePath, { level: 6 });

		const detected = await Archive.detectFormat(zipDeflatePath);
		if (detected !== 'zip') {
			throw new Error(`detectFormat 期望 zip，实际 ${detected}`);
		}
		const entries = await Archive.listEntries(zipDeflatePath);
		const paths = entries.map(e => e.path);
		if (!paths.includes('中文目录/日志_🚀.txt') || !paths.includes('empty-dir')) {
			throw new Error(`listEntries 缺少预期条目: ${paths.join(', ')}`);
		}

		const unzipRes = await Archive.unzip(zipDeflatePath, outDir);
		const origTextHash = await FileSystem.hash(textFile, 'sha256');
		const outTextHash = await FileSystem.hash(joinPath(outDir, '中文目录', '日志_🚀.txt'), 'sha256');
		const origBinHash = await FileSystem.hash(binFile, 'sha256');
		const outBinHash = await FileSystem.hash(joinPath(outDir, 'payload.bin'), 'sha256');
		const emptyExists = await FileSystem.exists(joinPath(outDir, 'empty-dir'));
		if (origTextHash !== outTextHash || origBinHash !== outBinHash || !emptyExists) {
			throw new Error('ZIP 解压后内容哈希或空目录校验不一致');
		}

		// Multi-source zip test (file + dir)
		const multiZipPath = joinPath(root, 'multi.zip');
		await Archive.zip([binFile, subDir], multiZipPath, { level: 6 });
		await Archive.unzip(multiZipPath, multiOutDir);
		const multiTextHash = await FileSystem.hash(
			joinPath(multiOutDir, '中文目录', '日志_🚀.txt'),
			'sha256',
		);
		if (multiTextHash !== origTextHash) {
			throw new Error('多源 ZIP 解压哈希不一致');
		}

		appendLog(
			'ok',
			`ZIP 校验通过 · entries=${unzipRes.entryCount}, store=${formatBytes(
				storedRes.compressedBytes,
			)} -> deflate=${formatBytes(deflateRes.compressedBytes)} · SHA-256 & 空目录一致`,
		);
	}, [appendLog]);

	const verifyGzipRoundtrip = useCallback(async () => {
		const root = joinPath(DEMO_DIR(), 'gzip-case');
		await FileSystem.unlink(root, { recursive: true, ignoreNotFound: true });
		await FileSystem.mkdir(root);

		const part1 = joinPath(root, 'part1.log');
		const part2 = joinPath(root, 'part2.log');
		const gz1 = joinPath(root, 'part1.log.gz');
		const gz2 = joinPath(root, 'part2.log.gz');
		const out1 = joinPath(root, 'part1.out');
		const multiGz = joinPath(root, 'multi.gz');
		const multiOut = joinPath(root, 'multi.out');
		const expectedMulti = joinPath(root, 'expected.out');

		await FileSystem.writeFile(part1, '2026-12-04 [INFO] mower telemetry line\n'.repeat(6000));
		await FileSystem.writeFile(part2, '2026-12-04 [WARN] rtk battery check\n'.repeat(3000));

		const r1 = await Archive.gzip(part1, gz1, { level: 9 });
		await Archive.gzip(part2, gz2, { level: 6 });

		const fmt = await Archive.detectFormat(gz1);
		if (fmt !== 'gzip') {
			throw new Error(`detectFormat 期望 gzip，实际 ${fmt}`);
		}

		await Archive.gunzip(gz1, out1);
		const hOrig = await FileSystem.hash(part1, 'sha256');
		const hOut = await FileSystem.hash(out1, 'sha256');
		if (hOrig !== hOut) {
			throw new Error('GZIP 单文件解压哈希不一致');
		}

		// Multi-member concatenated GZIP verification
		await FileSystem.concatFiles([gz1, gz2], multiGz);
		await FileSystem.concatFiles([part1, part2], expectedMulti);
		await Archive.gunzip(multiGz, multiOut);
		const hMultiExpected = await FileSystem.hash(expectedMulti, 'sha256');
		const hMultiActual = await FileSystem.hash(multiOut, 'sha256');
		if (hMultiExpected !== hMultiActual) {
			throw new Error('多成员 concatenated GZIP 解压哈希不一致');
		}

		appendLog(
			'ok',
			`GZIP 校验通过 · ${formatBytes(r1.bytesRead)} -> ${formatBytes(
				r1.bytesWritten,
			)} (${Math.round((r1.bytesWritten / r1.bytesRead) * 100)}%) · 单文件 & 多成员 SHA-256 一致`,
		);
	}, [appendLog]);

	const verifyTarAndAutoExtract = useCallback(async () => {
		const root = joinPath(DEMO_DIR(), 'tar-case');
		const srcDir = joinPath(root, 'bundle');
		const deepDir = joinPath(
			srcDir,
			'level_01_alpha_beta_gamma',
			'level_02_delta_epsilon_zeta',
			'level_03_eta_theta_iota_kappa',
		);
		await FileSystem.unlink(root, { recursive: true, ignoreNotFound: true });
		await FileSystem.mkdir(deepDir);

		const longFile = joinPath(deepDir, '超长路径_PAX扩展头验证_map_manager_20261204.json');
		const longContent = JSON.stringify({
			ok: true,
			note: 'PAX extended header UTF-8 + >100 bytes path roundtrip',
			data: Array.from({ length: 200 }, (_, i) => i),
		});
		await FileSystem.writeFile(longFile, longContent);

		// 1. Plain TAR
		const tarPath = joinPath(root, 'bundle.tar');
		const tarOutDir = joinPath(root, 'tar-out');
		await Archive.tar(srcDir, tarPath);
		const tarFmt = await Archive.detectFormat(tarPath);
		if (tarFmt !== 'tar') {
			throw new Error(`detectFormat 期望 tar，实际 ${tarFmt}`);
		}
		await Archive.untar(tarPath, tarOutDir);

		// 2. Single-pass TAR.GZ + misleading .txt.zip filename auto-detect extract
		const tarGzPath = joinPath(root, 'firmware.txt.zip');
		const tarGzOutDir = joinPath(root, 'targz-out');
		const tgRes = await Archive.tarGz(srcDir, tarGzPath, { level: 6 });

		const detected = await Archive.detectFormat(tarGzPath);
		if (detected !== 'tar.gz') {
			throw new Error(`伪装后缀 firmware.txt.zip 应识别为 tar.gz，实际为 ${detected}`);
		}
		const entries = await Archive.listEntries(tarGzPath);
		const relLongPath =
			'level_01_alpha_beta_gamma/level_02_delta_epsilon_zeta/level_03_eta_theta_iota_kappa/超长路径_PAX扩展头验证_map_manager_20261204.json';
		if (!entries.some(e => e.path === relLongPath)) {
			throw new Error('TAR.GZ listEntries 未找到 PAX 长路径条目');
		}

		const extRes = await Archive.extract(tarGzPath, tarGzOutDir);
		if (extRes.format !== 'tar.gz') {
			throw new Error(`extract 返回格式期望 tar.gz，实际 ${extRes.format}`);
		}

		const origHash = await FileSystem.hash(longFile, 'sha256');
		const untarHash = await FileSystem.hash(joinPath(tarOutDir, relLongPath), 'sha256');
		const untarGzHash = await FileSystem.hash(joinPath(tarGzOutDir, relLongPath), 'sha256');
		if (origHash !== untarHash || origHash !== untarGzHash) {
			throw new Error('TAR / TAR.GZ PAX 长路径还原哈希不一致');
		}

		appendLog(
			'ok',
			`TAR/TAR.GZ 校验通过 · 伪装 .txt.zip 自动识别为 tar.gz · PAX 长路径 (${relLongPath.length} 字符) SHA-256 一致 · ${formatBytes(
				tgRes.uncompressedBytes,
			)} -> ${formatBytes(tgRes.compressedBytes)}`,
		);
	}, [appendLog]);

	const verifySecurityAndEdgeCases = useCallback(async () => {
		const root = joinPath(DEMO_DIR(), 'security-case');
		const targetDir = joinPath(root, 'sandbox');
		await FileSystem.unlink(root, { recursive: true, ignoreNotFound: true });
		await FileSystem.mkdir(targetDir);

		const results: string[] = [];

		// 1. Zip Slip (relative ..)
		const zipSlipRel = joinPath(root, 'zip-slip-rel.zip');
		await FileSystem.writeFile(
			zipSlipRel,
			bytesToBase64(buildCraftedZip('../escaped.txt', 'evil')),
			'base64',
		);
		results.push(
			await expectErrorCode('ZipSlip(..)', 'EPATH_TRAVERSAL', () =>
				Archive.unzip(zipSlipRel, targetDir),
			),
		);
		if (await FileSystem.exists(joinPath(root, 'escaped.txt'))) {
			throw new Error('Zip Slip 逃逸文件被意外写入');
		}

		// 2. Zip Slip (absolute /etc/evil)
		const zipSlipAbs = joinPath(root, 'zip-slip-abs.zip');
		await FileSystem.writeFile(
			zipSlipAbs,
			bytesToBase64(buildCraftedZip('/etc/evil.txt', 'evil')),
			'base64',
		);
		results.push(
			await expectErrorCode('ZipSlip(abs)', 'EPATH_TRAVERSAL', () =>
				Archive.unzip(zipSlipAbs, targetDir),
			),
		);

		// 3. Tar Slip (relative ..)
		const tarSlip = joinPath(root, 'tar-slip.tar');
		await FileSystem.writeFile(
			tarSlip,
			bytesToBase64(buildCraftedTar('../tar-escaped.txt', 'evil')),
			'base64',
		);
		results.push(
			await expectErrorCode('TarSlip(..)', 'EPATH_TRAVERSAL', () =>
				Archive.untar(tarSlip, targetDir),
			),
		);
		if (await FileSystem.exists(joinPath(root, 'tar-escaped.txt'))) {
			throw new Error('Tar Slip 逃逸文件被意外写入');
		}

		// 4. Encrypted ZIP detection
		const encryptedZip = joinPath(root, 'encrypted.zip');
		await FileSystem.writeFile(
			encryptedZip,
			bytesToBase64(buildCraftedZip('secret.txt', 'topsecret', { encrypted: true })),
			'base64',
		);
		results.push(
			await expectErrorCode('EncryptedZIP', 'EENCRYPTED', () =>
				Archive.unzip(encryptedZip, targetDir),
			),
		);

		// 5. Corrupt ZIP CRC-32 detection
		const corruptZip = joinPath(root, 'corrupt.zip');
		await FileSystem.writeFile(
			corruptZip,
			bytesToBase64(buildCraftedZip('broken.txt', 'hello world', { corruptPayload: true })),
			'base64',
		);
		results.push(
			await expectErrorCode('CorruptZIP(CRC)', 'ECORRUPT', () =>
				Archive.unzip(corruptZip, targetDir),
			),
		);

		// 6. Truncated GZIP detection
		const rawSample = joinPath(root, 'sample.txt');
		const validGz = joinPath(root, 'valid.gz');
		const truncGz = joinPath(root, 'trunc.gz');
		await FileSystem.writeFile(rawSample, 'A'.repeat(2048));
		await Archive.gzip(rawSample, validGz);
		const gzB64 = await FileSystem.readFile(validGz, 'base64');
		// Cut off final 8 bytes (trailer) by trimming base64 to half.
		const cutLen = Math.floor(gzB64.length / 8) * 4;
		await FileSystem.writeFile(truncGz, gzB64.slice(0, Math.max(12, cutLen)), 'base64');
		results.push(
			await expectErrorCode('TruncatedGZIP', 'ECORRUPT', () =>
				Archive.gunzip(truncGz, joinPath(root, 'trunc.out')),
			),
		);

		// 7. Decompression bomb limit (maxTotalBytes) on ZIP and GZIP
		const bombSrc = joinPath(root, 'zeros.bin');
		await FileSystem.writeFile(bombSrc, '0'.repeat(512 * 1024));
		const bombZip = joinPath(root, 'bomb.zip');
		const bombGz = joinPath(root, 'bomb.gz');
		await Archive.zip(bombSrc, bombZip, { level: 9 });
		await Archive.gzip(bombSrc, bombGz, { level: 9 });
		results.push(
			await expectErrorCode('ZipBombLimit', 'ELIMIT_EXCEEDED', () =>
				Archive.unzip(bombZip, joinPath(root, 'bomb-out'), { maxTotalBytes: 64 * 1024 }),
			),
		);
		results.push(
			await expectErrorCode('GzipBombLimit', 'ELIMIT_EXCEEDED', () =>
				Archive.gunzip(bombGz, joinPath(root, 'bomb-gz.out'), { maxTotalBytes: 64 * 1024 }),
			),
		);

		// 8. extract() rejects plain single-file gzip with EINVAL
		results.push(
			await expectErrorCode('ExtractPlainGzip', 'EINVAL', () =>
				Archive.extract(validGz, joinPath(root, 'plain-gz-dir')),
			),
		);

		// 9. overwrite: false triggers EEXIST and preserves existing files (both gzip and unzip)
		results.push(
			await expectErrorCode('NoOverwrite(gzip)', 'EEXIST', () =>
				Archive.gzip(rawSample, validGz, { overwrite: false }),
			),
		);
		const preservedDir = joinPath(root, 'preserve-existing');
		await FileSystem.mkdir(preservedDir);
		const preservedFile = joinPath(preservedDir, 'keep.txt');
		await FileSystem.writeFile(preservedFile, 'ORIGINAL_CONTENT');
		const collisionZip = joinPath(root, 'collision.zip');
		await FileSystem.writeFile(
			collisionZip,
			bytesToBase64(buildCraftedZip('keep.txt', 'NEW_CONTENT')),
			'base64',
		);
		results.push(
			await expectErrorCode('NoOverwrite(unzip)', 'EEXIST', () =>
				Archive.unzip(collisionZip, preservedDir, { overwrite: false }),
			),
		);
		const keptContent = await FileSystem.readFile(preservedFile, 'utf8');
		if (keptContent !== 'ORIGINAL_CONTENT') {
			throw new Error('unzip overwrite: false 失败后原文件被破坏或删除');
		}

		// 10. Embedded NUL byte in ZIP entry path triggers EPATH_TRAVERSAL
		const nulZip = joinPath(root, 'nul-entry.zip');
		await FileSystem.writeFile(
			nulZip,
			bytesToBase64(buildCraftedZip('safe\x00evil.txt', 'evil')),
			'base64',
		);
		results.push(
			await expectErrorCode('ZipSlip(NUL)', 'EPATH_TRAVERSAL', () =>
				Archive.unzip(nulZip, targetDir),
			),
		);

		// 11. Trailing garbage after GZIP stream triggers ECORRUPT on both iOS & Android
		const garbageFile = joinPath(root, 'garbage.bin');
		const trailingGz = joinPath(root, 'trailing-garbage.gz');
		await FileSystem.writeFile(garbageFile, 'NOT_A_GZIP_MEMBER');
		await FileSystem.concatFiles([validGz, garbageFile], trailingGz);
		results.push(
			await expectErrorCode('GzipTrailingGarbage', 'ECORRUPT', () =>
				Archive.gunzip(trailingGz, joinPath(root, 'trailing.out')),
			),
		);

		// 12. Self-overwrite (source === destination) rejected with EINVAL
		results.push(
			await expectErrorCode('SelfOverwrite', 'EINVAL', () =>
				Archive.gzip(rawSample, rawSample),
			),
		);

		// 13. Missing source does not create destination directory
		const missingDestDir = joinPath(root, 'should-not-exist');
		results.push(
			await expectErrorCode('MissingSource', 'ENOENT', () =>
				Archive.unzip(joinPath(root, 'does-not-exist.zip'), missingDestDir),
			),
		);
		if (await FileSystem.exists(missingDestDir)) {
			throw new Error('源文件不存在时意外创建了目标解压目录');
		}

		// 14. Invalid options rejected upfront with EINVAL
		results.push(
			await expectErrorCode('InvalidOptions', 'EINVAL', () =>
				Archive.unzip(bombZip, targetDir, { maxTotalBytes: -1 }),
			),
		);

		appendLog('ok', `安全与异常边界 ${results.length}/${results.length} 全部通过:\n${results.join('\n')}`);
	}, [appendLog]);

	const handleRunStressWithProgress = useCallback(
		async (autoCancel: boolean) => {
			if (busyRef.current) {
				return;
			}
			busyRef.current = true;
			setActiveStress(true);
			setBusy(true);
			const controller = new AbortController();
			abortRef.current = controller;
			const label = autoCancel ? '大文件进度 + 自动中途取消验证' : '24MB 大文件流式 tar.gz 进度压测';
			appendLog('info', `▶ ${label}`);

			try {
				const root = joinPath(DEMO_DIR(), 'stress-case');
				await FileSystem.unlink(root, { recursive: true, ignoreNotFound: true });
				await FileSystem.mkdir(root);

				// Build a ~24 MB semi-compressible source file natively via concatFiles.
				const chunkPath = joinPath(root, 'chunk.txt');
				const bigFilePath = joinPath(root, 'big-24mb.log');
				const line = '2026-12-04T23:00:00Z [TELEMETRY] sn=LDM2026A0001 x=12.345 y=67.890 batt=94%\n';
				await FileSystem.writeFile(chunkPath, line.repeat(3400)); // ~256 KB
				const sources = Array.from({ length: 96 }, () => chunkPath);
				const totalBytes = await FileSystem.concatFiles(sources, bigFilePath);

				const outArchive = joinPath(root, 'big.tar.gz');
				const startedAt = Date.now();
				let progressEvents = 0;

				const onProgress = (e: ArchiveProgressEvent) => {
					progressEvents += 1;
					setProgressInfo({
						progress: e.progress,
						entry: e.currentEntry || e.operation,
						label: `${e.operation} · ${formatBytes(e.processedBytes)} / ${formatBytes(
							e.totalBytes,
						)}`,
					});
					if (autoCancel && progressEvents >= 2 && !controller.signal.aborted) {
						controller.abort();
					}
				};

				const res = await Archive.tarGz(bigFilePath, outArchive, {
					level: 6,
					progressIntervalMs: 40,
					signal: controller.signal,
					onProgress,
				});
				const elapsed = Date.now() - startedAt;

				if (autoCancel) {
					appendLog('info', `压缩过快已完成 (${elapsed}ms)，未及取消，可改点手动取消按钮`);
				} else {
					const outDir = joinPath(root, 'out');
					const uStart = Date.now();
					const ext = await Archive.untarGz(outArchive, outDir, {
						progressIntervalMs: 40,
						signal: controller.signal,
						onProgress,
					});
					const uElapsed = Date.now() - uStart;
					appendLog(
						'ok',
						`大文件压测完成 · ${formatBytes(totalBytes)} -> ${formatBytes(
							res.compressedBytes,
						)} (压缩 ${elapsed}ms, 解压 ${uElapsed}ms, 回调 ${progressEvents} 次, 还原 ${formatBytes(
							ext.bytesWritten,
						)})`,
					);
				}
			} catch (error) {
				if (isArchiveError(error, 'ECANCELLED')) {
					const root = joinPath(DEMO_DIR(), 'stress-case');
					const leftovers = (await FileSystem.readDir(root).catch(() => [])).filter(f =>
						f.name.includes('.sdcx-tmp-'),
					);
					if (leftovers.length > 0) {
						appendLog('err', `✗ 取消后残留临时文件: ${leftovers.map(f => f.name).join(', ')}`);
					} else {
						appendLog('ok', 'AbortSignal 中途取消验证通过 · 抛出 ECANCELLED 且零临时文件残留');
					}
				} else {
					const err = error as { code?: string; message?: string };
					appendLog('err', `✗ ${label} 失败: [${err.code ?? 'ERR'}] ${err.message ?? String(error)}`);
				}
			} finally {
				abortRef.current = null;
				busyRef.current = false;
				setActiveStress(false);
				setBusy(false);
				setProgressInfo(null);
			}
		},
		[appendLog],
	);

	const handleCancelStress = useCallback(() => {
		abortRef.current?.abort();
	}, []);

	const handleRunAll = useCallback(() => {
		runStep('一键运行全部自检（ZIP + GZIP + TAR/TAR.GZ + 安全边界）', async () => {
			await verifyZipRoundtrip();
			await verifyGzipRoundtrip();
			await verifyTarAndAutoExtract();
			await verifySecurityAndEdgeCases();
			appendLog('ok', '🎉 全部 4 组自动化自检通过');
		});
	}, [
		appendLog,
		runStep,
		verifyGzipRoundtrip,
		verifySecurityAndEdgeCases,
		verifyTarAndAutoExtract,
		verifyZipRoundtrip,
	]);

	const handleCleanup = useCallback(() => {
		runStep('清理 Archive Demo 缓存目录', async () => {
			await FileSystem.unlink(DEMO_DIR(), { recursive: true, ignoreNotFound: true });
			const exists = await FileSystem.exists(DEMO_DIR());
			appendLog('ok', `清理完成, exists=${exists}`);
		});
	}, [appendLog, runStep]);

	return (
		<DemoScreen
			title="Archive"
			subtitle="零第三方依赖流式 ZIP / GZIP / TAR / TAR.GZ（TurboModule）"
			eyebrow="Compression & Security">
			<DemoSectionTitle title="格式往返与安全自检" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<DemoButton
						title="一键运行全部自检"
						variant="primary"
						disabled={busy}
						onPress={handleRunAll}
					/>
					<DemoButton
						title="ZIP 打包 / 列表 / 解压往返（level 0 & 6 + 中文）"
						variant="secondary"
						disabled={busy}
						onPress={() => runStep('ZIP 往返与 SHA-256 校验', verifyZipRoundtrip)}
					/>
					<DemoButton
						title="GZIP 单文件与多成员 concatenated 往返"
						variant="secondary"
						disabled={busy}
						onPress={() => runStep('GZIP 单文件 & 多成员校验', verifyGzipRoundtrip)}
					/>
					<DemoButton
						title="TAR / TAR.GZ 流式 + PAX 长路径 + 伪装后缀识别"
						variant="secondary"
						disabled={busy}
						onPress={() => runStep('TAR / TAR.GZ 与魔数自动解压', verifyTarAndAutoExtract)}
					/>
					<DemoButton
						title="安全与异常边界自检（16 项）"
						variant="secondary"
						disabled={busy}
						onPress={() => runStep('安全与异常边界自检', verifySecurityAndEdgeCases)}
					/>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="大文件进度与 AbortSignal 取消" />
			<DemoPanel style={styles.card}>
				<View style={styles.buttonGroup}>
					<View style={styles.row}>
						<DemoButton
							title={
								activeStress
									? `处理中 ${
											progressInfo && progressInfo.progress >= 0
												? `${Math.round(progressInfo.progress * 100)}%`
												: '...'
									  }`
									: '24MB 流式 tar.gz 压测'
							}
							variant="primary"
							disabled={busy}
							style={styles.flexButton}
							onPress={() => handleRunStressWithProgress(false)}
						/>
						<DemoButton
							title="取消"
							variant="outline"
							disabled={!activeStress}
							onPress={handleCancelStress}
						/>
					</View>
					{progressInfo != null && (
						<View style={styles.progressBox}>
							<View style={styles.progressTrack}>
								<View
									style={[
										styles.progressFill,
										{
											width: `${Math.max(
												0,
												Math.min(100, Math.round(progressInfo.progress * 100)),
											)}%`,
										},
									]}
								/>
							</View>
							<Text style={styles.progressText} numberOfLines={1}>
								{progressInfo.label} · {progressInfo.entry}
							</Text>
						</View>
					)}
					<View style={styles.row}>
						<DemoButton
							title="自动中途取消验证"
							variant="secondary"
							disabled={busy}
							style={styles.flexButton}
							onPress={() => handleRunStressWithProgress(true)}
						/>
						<DemoButton
							title="清理缓存"
							variant="outline"
							disabled={busy}
							onPress={handleCleanup}
						/>
					</View>
				</View>
			</DemoPanel>

			<DemoSectionTitle title="执行日志" meta={`${logs.length} 条`} />
			<DemoPanel style={styles.logPanel}>
				{logs.length === 0 ? (
					<Text style={styles.emptyText}>点击上方按钮在真机/模拟器上执行流式压缩与安全自检</Text>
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

export default withNavigationItem({})(ArchiveDemo);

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
	progressBox: {
		gap: 6,
	},
	progressTrack: {
		height: 6,
		borderRadius: 3,
		backgroundColor: demoTheme.colors.surfaceMuted,
		overflow: 'hidden',
	},
	progressFill: {
		height: '100%',
		backgroundColor: demoTheme.colors.text,
	},
	progressText: {
		color: demoTheme.colors.muted,
		fontSize: 11.5,
		fontVariant: ['tabular-nums'],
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
