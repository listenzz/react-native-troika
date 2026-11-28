import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { demoTheme, demoTint } from './DemoKit';

export function ScrollViewPage() {
	const [on, setOn] = useState(true);
	return (
		<ScrollView
			style={styles.container}
			contentContainerStyle={styles.content}
			nestedScrollEnabled
			showsVerticalScrollIndicator={false}
		>
			<View style={styles.toolbar}>
				<Pressable onPress={() => setOn(v => !v)} style={styles.toolbarCopy}>
					<Text style={styles.label}>沉浸阅读模式</Text>
					<Text style={styles.toolbarSub}>
						{on ? '已开启护眼行距与卡片排版' : '已切换为紧凑预览'}
					</Text>
				</Pressable>
				<Switch
					value={on}
					onValueChange={setOn}
					trackColor={{ false: demoTheme.colors.line, true: demoTint(demoTheme.colors.indigo, '40') }}
					thumbColor={on ? demoTheme.colors.indigo : '#FFFFFF'}
				/>
			</View>

			<View style={styles.articleCard}>
				<View style={styles.author}>
					<Image style={styles.avatar} source={require('assets/avatar-1.png')} />
					<View style={styles.meta}>
						<Text style={styles.name}>Knowledge Bot</Text>
						<Text style={styles.timestamp}>编辑精选 · 2026 年 11 月</Text>
					</View>
					<View style={styles.tag}>
						<Text style={styles.tagText}>ScrollView</Text>
					</View>
				</View>

				<Text style={styles.title}>原生滚动容器与手势协同</Text>
				<Image style={styles.image} source={require('assets/book.jpg')} />
				<Text style={[styles.paragraph, on && styles.paragraphRelaxed]}>
					好的滚动体验应该自然得几乎察觉不到它的存在。当头部吸顶、下拉刷新与内部滚动视图在同一手势链路上衔接时，速度传递、边界阻尼与回弹节奏决定了界面的精致程度。
				</Text>
				<Text style={[styles.paragraph, on && styles.paragraphRelaxed]}>
					Contrary to popular belief, Lorem Ipsum is not simply random text. It has roots in a
					piece of classical Latin literature from 45 BC, making it over 2000 years old.
				</Text>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	container: {
		backgroundColor: demoTheme.colors.background,
	},
	content: {
		padding: 16,
		paddingBottom: 28,
		gap: 14,
	},
	toolbar: {
		paddingHorizontal: 16,
		paddingVertical: 14,
		backgroundColor: demoTheme.colors.surface,
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
	},
	toolbarCopy: {
		flex: 1,
		marginRight: 12,
	},
	label: {
		color: demoTheme.colors.text,
		fontSize: 15,
		fontWeight: '700',
	},
	toolbarSub: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		marginTop: 2,
	},
	articleCard: {
		backgroundColor: demoTheme.colors.surface,
		borderRadius: 20,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: demoTheme.colors.lineSoft,
		padding: 18,
	},
	author: {
		flexDirection: 'row',
		alignItems: 'center',
		marginBottom: 14,
	},
	avatar: {
		height: 42,
		width: 42,
		borderRadius: 21,
		backgroundColor: demoTheme.colors.surfaceMuted,
	},
	meta: {
		flex: 1,
		marginHorizontal: 10,
	},
	name: {
		color: demoTheme.colors.text,
		fontWeight: '700',
		fontSize: 15,
		lineHeight: 20,
	},
	timestamp: {
		color: demoTheme.colors.muted,
		fontSize: 12,
		lineHeight: 16,
		marginTop: 2,
	},
	tag: {
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: demoTint(demoTheme.colors.indigo, '12'),
	},
	tagText: {
		color: demoTheme.colors.indigo,
		fontSize: 11,
		fontWeight: '700',
	},
	title: {
		color: demoTheme.colors.text,
		fontWeight: '800',
		fontSize: 22,
		lineHeight: 30,
		letterSpacing: -0.3,
		marginBottom: 14,
	},
	image: {
		width: '100%',
		height: 190,
		borderRadius: 14,
		resizeMode: 'cover',
		marginBottom: 14,
	},
	paragraph: {
		color: '#334155',
		fontSize: 15,
		lineHeight: 23,
		marginBottom: 12,
	},
	paragraphRelaxed: {
		lineHeight: 26,
	},
});
