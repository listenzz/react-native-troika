import { EDITOR_HTML_STYLE } from '../EnrichedEditor/editorConfig';

export const INITIAL_TENTAP_TITLE = '键盘协同与 TenTap H5 富文本笔记';

export const INITIAL_TENTAP_HTML =
	'<h2>TenTap (Tiptap 3) 编辑与键盘贴合</h2>' +
	'<p>正文基于开源的 <code>@10play/tentap-editor</code>（底层为 <b>Tiptap 3 / ProseMirror</b>），底部工具栏与卡片外壳由 <code>@sdcx/keyboard-insets</code> 手动模式 120fps 驱动，并与样式抽屉无缝衔接。</p>' +
	'<blockquote><p>通过 <code>useKeyboardAccessory</code> 向 TenTap 注册自定义工具栏坐标，键盘弹起时 <code>RichText</code> 会自动计算遮挡并通过 <code>updateScrollThresholdAndMargin</code> 将光标滚入可视区。</p></blockquote>' +
	'<h3>TenTap 协同验证清单</h3>' +
	'<ul data-type="taskList">' +
	'<li data-type="taskItem" data-checked="true"><p>选中文字后点击 <b>B</b> / <i>I</i> / <u>U</u> / <s>S</s> / <code>&lt;/&gt;</code> 或撤销重做</p></li>' +
	'<li data-type="taskItem" data-checked="true"><p>展开左侧调色板抽屉，体验 <span style="color: #2563EB">文字墨色</span> 与 <mark data-color="#FEF08A" style="background-color: #FEF08A">荧光高亮</mark> 多步着色</p></li>' +
	'<li data-type="taskItem" data-checked="false"><p>在文档末尾激活光标并弹起键盘，观察 iOS / Android 自动滚动与 120fps 外壳同步</p></li>' +
	'</ul>' +
	'<h3>内置桥接与状态同步</h3>' +
	'<ul>' +
	'<li><p><code>useBridgeState(editor)</code>：实时同步选区、标题层级、列表、链接、颜色与撤销栈状态</p></li>' +
	'<li><p><code>editor.focus(true)</code> / <code>editor.blur()</code>：直接控制 WebView 内 ProseMirror 焦点与软键盘显隐</p></li>' +
	'<li><p><code>useEditorContent(editor)</code>：防抖同步 HTML 快照，切换到顶部「预览」或「HTML」即可检视</p></li>' +
	'</ul>' +
	'<p>相关参考：<a href="https://github.com/10play/10tap-editor">@10play/tentap-editor</a>，祝写作愉快。</p>';

const BLOCKQUOTE_BORDER_COLOR =
	typeof EDITOR_HTML_STYLE.blockquote?.borderColor === 'string'
		? EDITOR_HTML_STYLE.blockquote.borderColor
		: '#3B5BDB';

export const TENTAP_CUSTOM_CSS = `
  * {
    box-sizing: border-box;
    -webkit-tap-highlight-color: transparent;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: transparent !important;
    color: #18181B;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", Roboto, sans-serif;
    font-size: 15.5px;
    line-height: 1.56;
    -webkit-text-size-adjust: 100%;
    word-break: break-word;
  }
  .ProseMirror {
    padding: 14px 16px 36px !important;
    scroll-padding-top: 16px;
    scroll-padding-bottom: 28px;
    color: #18181B;
    caret-color: #2563EB;
  }
  .ProseMirror h1 {
    font-size: 22px;
    line-height: 1.35;
    font-weight: 700;
    margin: 6px 0 8px;
    letter-spacing: -0.3px;
  }
  .ProseMirror h2 {
    font-size: 18px;
    line-height: 1.4;
    font-weight: 700;
    margin: 8px 0 6px;
    letter-spacing: -0.2px;
  }
  .ProseMirror h3 {
    font-size: 16px;
    line-height: 1.42;
    font-weight: 700;
    margin: 8px 0 6px;
  }
  .ProseMirror p {
    margin: 0 0 8px;
  }
  .ProseMirror blockquote {
    margin: 8px 0;
    padding: 2px 0 2px 12px;
    border-left: 3px solid ${BLOCKQUOTE_BORDER_COLOR};
    color: #4B5563;
  }
  .ProseMirror blockquote p:last-child {
    margin-bottom: 0;
  }
  .ProseMirror code {
    font-family: Menlo, ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 13.5px;
    color: #BE123C;
    background: #F4F2ED;
    padding: 1px 5px;
    border-radius: 5px;
  }
  .ProseMirror ul,
  .ProseMirror ol {
    margin: 6px 0 8px;
    padding-left: 22px;
  }
  .ProseMirror li {
    margin-bottom: 4px;
  }
  .ProseMirror ul[data-type="taskList"] {
    list-style: none;
    padding-left: 4px;
  }
  .ProseMirror ul[data-type="taskList"] li {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-bottom: 6px;
  }
  .ProseMirror ul[data-type="taskList"] li > label {
    flex: 0 0 auto;
    margin-top: 2px;
    margin-right: 0;
    user-select: none;
  }
  .ProseMirror ul[data-type="taskList"] li > label > input[type="checkbox"] {
    width: 17px;
    height: 17px;
    accent-color: #18181B;
    margin: 0;
  }
  .ProseMirror ul[data-type="taskList"] li > div {
    flex: 1 1 auto;
    min-width: 0;
  }
  .ProseMirror ul[data-type="taskList"] p {
    margin: 0;
  }
  .ProseMirror a {
    color: #2563EB;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .ProseMirror mark {
    border-radius: 3px;
    padding: 0 2px;
  }
  .highlight-background {
    background-color: rgba(37, 99, 235, 0.2);
    border-radius: 3px;
  }
`;

export const TENTAP_SUPPRESS_IME_SCRIPT =
	"(function(){var t=window.__tentap;if(t&&t.setInputMode){t.setInputMode('none');}" +
	"var e=document.querySelector('.ProseMirror');if(e){e.setAttribute('inputmode','none');}})();true;";

export const TENTAP_RESTORE_IME_SCRIPT =
	'(function(){var t=window.__tentap;if(t&&t.setInputMode){t.setInputMode(null);}' +
	"var e=document.querySelector('.ProseMirror');if(e){e.removeAttribute('inputmode');}})();true;";

export const TENTAP_ENSURE_CARET_VISIBLE_SCRIPT = `(function(){
  try {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    var range = sel.getRangeAt(0).cloneRange();
    range.collapse(false);
    var rect = range.getBoundingClientRect();
    if (!rect || (rect.top === 0 && rect.bottom === 0 && rect.height === 0)) {
      var rects = range.getClientRects();
      if (rects && rects.length > 0) rect = rects[rects.length - 1];
    }
    if (!rect || (rect.top === 0 && rect.bottom === 0 && rect.height === 0)) {
      var node = sel.focusNode;
      var el = node && node.nodeType === 1 ? node : node && node.parentElement;
      if (el && el.getBoundingClientRect) rect = el.getBoundingClientRect();
    }
    if (!rect || (rect.top === 0 && rect.bottom === 0)) return;
    var vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (vh <= 80) return;
    var topPad = 20;
    var bottomPad = 36;
    if (rect.top < topPad) {
      window.scrollBy(0, rect.top - topPad - 8);
    } else if (rect.bottom > vh - bottomPad) {
      window.scrollBy(0, rect.bottom - (vh - bottomPad));
    }
  } catch (err) {}
})();true;`;

export function buildTenTapPreviewDocument(bodyHtml: string): string {
	return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    ${TENTAP_CUSTOM_CSS}
    .ProseMirror { padding: 14px 16px 22px; }
    .ProseMirror ul[data-type="taskList"] li > label > input[type="checkbox"] {
      pointer-events: none;
    }
  </style>
</head>
<body>
  <div class="ProseMirror">${bodyHtml}</div>
  <script>
    (function () {
      var container = document.querySelector('.ProseMirror');
      function post(payload) {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }
      function reportHeight() {
        post({ type: 'previewHeight', height: Math.ceil(document.body.scrollHeight) });
      }
      container.addEventListener('click', function (e) {
        var anchor = e.target && e.target.closest ? e.target.closest('a') : null;
        if (anchor) {
          e.preventDefault();
          post({ type: 'previewLink', url: anchor.getAttribute('href') || '' });
        }
      });
      window.addEventListener('load', reportHeight);
      setTimeout(reportHeight, 50);
    })();
  </script>
</body>
</html>`;
}
