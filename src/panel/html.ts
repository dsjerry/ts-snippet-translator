import { TARGET_LANGUAGES } from '../shared/types';

interface HtmlOptions {
  cspSource: string;
  nonce: string;
  scriptUri: string;
  styleUri: string;
}

export function renderHtml({ cspSource, nonce, scriptUri, styleUri }: HtmlOptions): string {
  const options = TARGET_LANGUAGES.map((l) => `<option value="${l.id}">${l.label}</option>`).join('');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource}; font-src ${cspSource}; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri}">
  <title>TS Snippet Translator</title>
</head>
<body>
  <header class="toolbar">
    <div class="brand">
      <span>TypeScript</span>
      <span class="muted">→</span>
      <select id="target" aria-label="目标语言">${options}</select>
    </div>
    <label class="toggle"><input type="checkbox" id="sync" checked> 同步滚动</label>
    <div class="actions">
      <button id="copy" disabled>复制转换代码</button>
      <button id="save" class="secondary" disabled>保存为 Markdown</button>
    </div>
  </header>

  <div class="notice">
    <span class="grow" id="disclaimer">AI 转换结果，请人工校验。不保证可直接运行。</span>
  </div>

  <div id="error" class="notice error" hidden>
    <span id="errorText" class="grow"></span>
    <button id="retry" class="secondary">重试</button>
  </div>

  <main class="columns">
    <section class="card">
      <header class="card-head">
        <span class="card-title">原始 TypeScript</span>
        <span class="tag">只读</span>
      </header>
      <div class="scroll" id="leftScroll">
        <pre><code id="original"></code></pre>
      </div>
    </section>
    <section class="card">
      <header class="card-head">
        <span class="card-title">转换结果</span>
        <span class="tags">
          <span class="tag" id="sourceBadge" hidden></span>
          <span class="tag" id="targetName"></span>
        </span>
      </header>
      <div class="scroll" id="rightScroll">
        <div id="loading" class="loading" hidden><span class="spinner"></span><span>正在调用 LLM 转换…</span></div>
        <div id="hint" class="hint" hidden>未生成转换代码，请参考下方差异说明。</div>
        <pre><code id="result"></code></pre>
      </div>
    </section>
  </main>

  <section class="card notes">
    <header class="card-head">
      <span class="card-title">差异说明 · 风险点 · 不兼容提醒</span>
    </header>
    <div id="notes" class="notes-body"></div>
  </section>

  <details id="rawWrap" hidden>
    <summary>查看 LLM 原始返回</summary>
    <pre id="raw"></pre>
  </details>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
