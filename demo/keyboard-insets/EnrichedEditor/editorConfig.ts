import type {
	EnrichedTextHtmlStyle,
	HtmlStyle,
	TextShortcut,
} from 'react-native-enriched-html';
import { demoTheme } from '../../components/demoTheme';

export interface MentionItem {
	id: string;
	name: string;
	detail: string;
	accent: string;
}

export interface ColorSwatch {
	label: string;
	value: string | null;
	preview: string;
}

export const MENTION_USERS: MentionItem[] = [
	{ id: 'u1', name: '林知遥', detail: 'iOS 架构', accent: '#3B5BDB' },
	{ id: 'u2', name: '陈墨白', detail: 'Android 引擎', accent: '#0E7490' },
	{ id: 'u3', name: '周轻舟', detail: '交互设计', accent: '#6D28D9' },
	{ id: 'u4', name: '苏晚晴', detail: '产品经理', accent: '#B45309' },
];

export const MENTION_TOPICS: MentionItem[] = [
	{ id: 't1', name: 'KeyboardInsets', detail: '键盘协同', accent: '#15803D' },
	{ id: 't2', name: 'Fabric', detail: '新架构渲染', accent: '#2563EB' },
	{ id: 't3', name: '富文本', detail: 'Enriched HTML', accent: '#BE123C' },
	{ id: 't4', name: '交互体验', detail: '120fps 动效', accent: '#C2410C' },
];

export const INK_COLORS: ColorSwatch[] = [
	{ label: '默认', value: null, preview: '#18181B' },
	{ label: '靛蓝', value: '#2563EB', preview: '#2563EB' },
	{ label: '青翠', value: '#15803D', preview: '#15803D' },
	{ label: '琥珀', value: '#B45309', preview: '#B45309' },
	{ label: '绯红', value: '#BE123C', preview: '#BE123C' },
	{ label: '紫罗兰', value: '#6D28D9', preview: '#6D28D9' },
	{ label: '石板灰', value: '#6B7280', preview: '#6B7280' },
];

export const HIGHLIGHT_COLORS: ColorSwatch[] = [
	{ label: '无', value: null, preview: '#FFFFFF' },
	{ label: '暖黄', value: '#FEF08A', preview: '#FEF08A' },
	{ label: '晴蓝', value: '#DBEAFE', preview: '#DBEAFE' },
	{ label: '薄荷', value: '#DCFCE7', preview: '#DCFCE7' },
	{ label: '柔粉', value: '#FFE4E6', preview: '#FFE4E6' },
	{ label: '丁香', value: '#EDE9FE', preview: '#EDE9FE' },
	{ label: '杏桃', value: '#FFEDD5', preview: '#FFEDD5' },
];

export const EDITOR_TEXT_SHORTCUTS: TextShortcut[] = [
	{ trigger: '# ', style: 'h1' },
	{ trigger: '## ', style: 'h2' },
	{ trigger: '### ', style: 'h3' },
	{ trigger: '> ', style: 'blockquote' },
	{ trigger: '- ', style: 'unordered_list' },
	{ trigger: '1. ', style: 'ordered_list' },
	{ trigger: '[] ', style: 'checkbox_list' },
];

export const EDITOR_HTML_STYLE: HtmlStyle = {
	h1: { fontSize: 22, bold: true },
	h2: { fontSize: 18, bold: true },
	h3: { fontSize: 16, bold: true },
	blockquote: {
		borderColor: '#3B5BDB',
		borderWidth: 3,
		gapWidth: 12,
		color: '#4B5563',
	},
	codeblock: {
		color: '#1E293B',
		backgroundColor: '#F3F2EE',
		borderRadius: 8,
	},
	code: {
		color: '#BE123C',
		backgroundColor: '#F4F2ED',
	},
	a: {
		color: '#2563EB',
		textDecorationLine: 'underline',
	},
	mention: {
		'@': {
			color: '#2563EB',
			backgroundColor: '#EFF6FF',
			textDecorationLine: 'none',
		},
		'#': {
			color: '#15803D',
			backgroundColor: '#F0FDF4',
			textDecorationLine: 'none',
		},
	},
	ul: {
		bulletColor: '#6B7280',
		bulletSize: 5,
		marginLeft: 14,
		gapWidth: 10,
	},
	ol: {
		markerColor: '#6B7280',
		markerFontWeight: '600',
		marginLeft: 14,
		gapWidth: 10,
	},
	ulCheckbox: {
		boxSize: 18,
		gapWidth: 10,
		marginLeft: 8,
		boxColor: '#18181B',
	},
};

export const PREVIEW_HTML_STYLE: EnrichedTextHtmlStyle = {
	...EDITOR_HTML_STYLE,
	a: {
		color: '#2563EB',
		textDecorationLine: 'underline',
		pressColor: '#1D4ED8',
	},
	mention: {
		'@': {
			color: '#2563EB',
			backgroundColor: '#EFF6FF',
			pressColor: '#1D4ED8',
			pressBackgroundColor: '#DBEAFE',
			textDecorationLine: 'none',
		},
		'#': {
			color: '#15803D',
			backgroundColor: '#F0FDF4',
			pressColor: '#166534',
			pressBackgroundColor: '#DCFCE7',
			textDecorationLine: 'none',
		},
	},
};

export const INITIAL_DOCUMENT_TITLE = '键盘协同与原生富文本笔记';

export const INITIAL_DOCUMENT_HTML =
	'<html>' +
	'<h2>原生编辑体验与键盘贴合</h2>' +
	'<p>底部工具栏由 <code>@sdcx/keyboard-insets</code> 手动模式驱动，与系统键盘及 <b>样式抽屉</b> 保持 120fps 同步过渡，正文区顶部标题始终稳定可见。</p>' +
	'<blockquote><p>输入 <b>@</b> 提及成员、输入 <b>#</b> 插入话题，或在行首输入 <code>- </code>、<code>> </code>、<code>[] </code> 触发快捷排版。</p></blockquote>' +
	'<h3>协同验证清单</h3>' +
	'<ul data-type="checkbox">' +
	'<li checked>选中文字后点击下方 <b>B</b> / <i>I</i> / <u>U</u> 或切换 <b>Aa</b> 调色板</li>' +
	'<li checked>与 <mention text="林知遥" indicator="@" id="u1" role="iOS 架构">@林知遥</mention> 联调 <mention text="KeyboardInsets" indicator="#" id="t1">#KeyboardInsets</mention></li>' +
	'<li>点击顶部 <b>预览</b> 切换原生 <code>&lt;EnrichedText&gt;</code> 1:1 渲染效果</li>' +
	'</ul>' +
	'<codeblock><p>const toolbarStyle = useAnimatedStyle(() =&gt; ({\n  transform: [{ translateY: -Math.max(0, raised - bottom) }],\n}));</p></codeblock>' +
	'<p>相关参考：<a href="https://github.com/software-mansion/react-native-enriched-html">react-native-enriched-html</a>，祝写作愉快。</p>' +
	'</html>';

export function formatHtmlForPreview(rawHtml: string): string {
	return rawHtml
		.replace(/></g, '>\n<')
		.replace(/\n{2,}/g, '\n')
		.trim();
}

export const EDITOR_ACCENT = demoTheme.colors.text;
