import { TARGET_LANGUAGES } from '../shared/types';

interface HtmlOptions {
  cspSource: string;
  nonce: string;
  scriptUri: string;
  styleUri: string;
}

export function renderControlsHtml({ cspSource, nonce, scriptUri, styleUri }: HtmlOptions): string {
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
<body class="controls">
  <section class="card">
    <header class="card-head">
      <span class="card-title">当前选区</span>
      <span class="tag" id="meta" hidden></span>
    </header>
    <div id="empty" class="empty">在 TypeScript 编辑器中选中代码后，这里会显示预览。</div>
    <div id="previewWrap" class="scroll small" hidden><pre><code id="preview"></code></pre></div>
  </section>

  <section class="card">
    <div class="form">
      <label class="field">目标语言
        <select id="target">${options}</select>
      </label>
      <button id="translate" class="wide" disabled>转换</button>
    </div>
  </section>

  <section class="card">
    <header class="card-head">
      <span class="card-title">模型</span>
    </header>
    <div class="form">
      <label class="field">来源
        <select id="provider">
          <option value="openai">OpenAI 兼容接口</option>
          <option value="copilot">GitHub Copilot</option>
        </select>
      </label>

      <div id="openaiFields" class="fields">
        <label class="field">接口地址
          <input id="baseUrl" type="text" spellcheck="false" placeholder="https://api.openai.com/v1">
        </label>
        <label class="field">模型
          <input id="model" type="text" spellcheck="false" placeholder="例如 gpt-4o-mini">
        </label>
        <button id="setKey" class="secondary wide">设置 / 更换 API Key</button>
      </div>

      <div id="copilotFields" class="fields" hidden>
        <label class="field">模型
          <select id="copilotModel"></select>
        </label>
        <div id="copilotHint" class="hint-line" hidden></div>
      </div>
    </div>
  </section>

  <div id="config" class="notice error" hidden>
    <span id="configText" class="grow"></span>
  </div>
  <button id="openSettings" class="secondary wide" hidden>打开设置</button>

  <p class="footnote">结果会在编辑区打开双栏对照面板。更多选项（超时、提示词模板）请在设置中修改。</p>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
