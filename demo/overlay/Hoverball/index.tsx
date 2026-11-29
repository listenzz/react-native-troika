import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Overlay, OverlayZIndex, useOverlayMetrics } from '@sdcx/overlay';
import { DemoIcon } from '../../components/DemoIcons';
import { demoTheme } from '../../components/demoTheme';
import Ball from './Ball';
import Menu from './Menu';

const HOVERBALL_KEY = '__overlay_hoverball__';

const menus = [
	{ title: '性能监控面板', subtitle: '查看实时帧率与内存占用' },
	{ title: '切换测试环境', subtitle: '快速切换开发与预发配置' },
	{ title: '清理本地缓存', subtitle: '重置临时数据与图片缓存' },
];

function Hoverball() {
	const [menuVisible, setMenuVisible] = useState(false);
	const { insets } = useOverlayMetrics();
	const left = useRef(12);
	const top = useRef(insets.top + 80);

	const anchor = {
		x: left.current,
		y: top.current,
		size: 58,
	};

	function renderAnchor() {
		return (
			<Pressable style={styles.ball} onPress={() => setMenuVisible(true)}>
				<DemoIcon name="grid" size={22} color="#FFFFFF" strokeWidth={2} />
			</Pressable>
		);
	}

	function renderMenuItem(
		item: { title: string; subtitle: string },
		index: number,
		collapse: () => void,
	) {
		const isLast = index === menus.length - 1;
		return (
			<Pressable
				style={({ pressed }) => [
					styles.item,
					!isLast && styles.itemDivider,
					pressed && styles.itemPressed,
				]}
				key={item.title}
				onPress={collapse}
			>
				<View style={styles.itemBadge}>
					<Text style={styles.itemBadgeText}>0{index + 1}</Text>
				</View>
				<View style={styles.itemCopy}>
					<Text style={styles.text}>{item.title}</Text>
					<Text style={styles.subtext}>{item.subtitle}</Text>
				</View>
				<DemoIcon name="chevron-right" size={16} color={demoTheme.colors.subtle} />
			</Pressable>
		);
	}

	const renderMenuContent = (collapse: () => void) => {
		return <>{menus.map((item, idx) => renderMenuItem(item, idx, collapse))}</>;
	};

	if (menuVisible) {
		return (
			<Menu
				anchor={anchor}
				renderAnchor={renderAnchor}
				menuHeight={64 * menus.length}
				renderMenuContent={renderMenuContent}
				onClose={() => setMenuVisible(false)}
			/>
		);
	}

	return (
		<View style={styles.root} pointerEvents="box-none" collapsable={false}>
			<Ball
				anchor={anchor}
				onOffsetChanged={(x, y) => {
					left.current = x;
					top.current = y;
				}}
			>
				{renderAnchor()}
			</Ball>
		</View>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
	ball: {
		flex: 1,
		backgroundColor: '#181A20',
		justifyContent: 'center',
		alignItems: 'center',
		borderWidth: 1,
		borderColor: 'rgba(255, 255, 255, 0.16)',
		borderRadius: 29,
	},
	item: {
		height: 64,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		backgroundColor: demoTheme.colors.surface,
	},
	itemDivider: {
		borderBottomColor: demoTheme.colors.lineSoft,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	itemPressed: {
		backgroundColor: demoTheme.colors.surfacePressed,
	},
	itemBadge: {
		width: 32,
		height: 32,
		borderRadius: 10,
		backgroundColor: demoTheme.colors.surfaceMuted,
		alignItems: 'center',
		justifyContent: 'center',
		marginRight: 12,
	},
	itemBadgeText: {
		color: demoTheme.colors.text,
		fontSize: 12,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	itemCopy: {
		flex: 1,
	},
	text: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '700',
	},
	subtext: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
});

function show() {
	Overlay.show(<Hoverball />, {
		key: HOVERBALL_KEY,
		passThroughTouches: true,
		zIndex: OverlayZIndex.SYSTEM,
	});
}

function hide() {
	Overlay.hide(HOVERBALL_KEY);
}

const Floating = { show, hide };

export default Floating;
