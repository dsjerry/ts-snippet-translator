import * as os from 'node:os';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { getSettings, validateSettings } from '../config';
import { LlmError } from '../llm/client';
import { complete } from '../llm/complete';
import { parseLlmOutput } from '../llm/parser';
import { buildEnhancePrompt, buildPrompt } from '../llm/prompt';
import { buildMarkdown } from '../markdown';
import { getTarget, type FromWebviewMessage, type TargetLangId, type ToWebviewMessage, type ViewState } from '../shared/types';
import { astTranslate } from '../translate/translate';
import { renderHtml } from './html';

export class TranslatorPanel {
  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];
  private state: ViewState;
  private controller?: AbortController;
  private webviewReady = false;

  constructor(private readonly context: vscode.ExtensionContext, originalCode: string, targetLang: TargetLangId) {
    const { extensionUri } = context;
    this.panel = vscode.window.createWebviewPanel('tsSnippetTranslator', 'TS Snippet Translator', vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist'), vscode.Uri.joinPath(extensionUri, 'media')],
    });
    this.state = { originalCode, targetLang, status: 'loading' };

    const { webview } = this.panel;
    const assetUri = (...segments: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...segments)).toString();
    webview.html = renderHtml({
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('hex'),
      scriptUri: assetUri('dist', 'webview.js'),
      styleUri: assetUri('media', 'webview.css'),
    });

    webview.onDidReceiveMessage((msg: FromWebviewMessage) => this.handleMessage(msg), null, this.disposables);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    void this.translate(targetLang);
  }

  private dispose() {
    this.controller?.abort();
    this.disposables.forEach((d) => d.dispose());
  }

  private handleMessage(msg: FromWebviewMessage) {
    switch (msg.type) {
      case 'ready':
        this.webviewReady = true;
        return this.post();
      case 'translate':
        return this.translate(msg.targetLang);
      case 'copy':
        return this.copyResult();
      case 'save':
        return this.saveMarkdown();
    }
  }

  private async translate(targetLang: TargetLangId) {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;

    const base = { originalCode: this.state.originalCode, targetLang };
    this.render({ ...base, status: 'loading' });

    const ast = astTranslate(base.originalCode, targetLang);
    if (controller.signal.aborted) return;
    if (ast?.complete) {
      return this.render({ ...base, status: 'done', resultCode: ast.code, notes: ast.notes, source: 'ast' });
    }

    const settings = await getSettings(this.context.secrets);
    if (controller.signal.aborted) return;
    const problem = validateSettings(settings);
    const partial = ast?.hasCode ? ast : undefined;
    if (problem) {
      if (partial) {
        return this.render({
          ...base,
          status: 'done',
          resultCode: partial.code,
          notes: `${partial.notes}\n\n---\n\n**LLM 增强不可用**：${problem.message}`,
          source: 'ast',
        });
      }
      return this.render({ ...base, status: 'error', errorMessage: problem.message });
    }

    if (partial) {
      this.render({ ...base, status: 'done', resultCode: partial.code, notes: partial.notes, source: 'ast', enhancing: true });
    } else {
      this.render({ ...base, status: 'loading' });
    }

    const target = getTarget(targetLang);
    try {
      const prompt = partial
        ? buildEnhancePrompt(target.label, target.fence, base.originalCode, partial.code, partial.gaps)
        : buildPrompt(settings.promptTemplate, target.label, base.originalCode);
      const raw = await complete(settings, prompt, controller.signal);
      if (controller.signal.aborted) return;
      const { resultCode, notes } = parseLlmOutput(raw);
      if (partial) {
        const merged = [partial.notes, `**LLM 增强说明**\n\n${notes || '已补全无法自动转换的部分。'}`].filter(Boolean).join('\n\n---\n\n');
        return this.render({ ...base, status: 'done', resultCode, notes: merged, source: 'ast+llm' });
      }
      this.render({ ...base, status: 'done', resultCode, notes, source: 'llm' });
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof Error ? err.message : String(err);
      if (partial) {
        return this.render({
          ...base,
          status: 'done',
          resultCode: partial.code,
          notes: `${partial.notes}\n\n---\n\n**LLM 增强失败**：${message}\n\n以上为确定性转换结果，无法自动转换的部分已在代码中标记 TODO。`,
          source: 'ast',
        });
      }
      this.render({
        ...base,
        status: 'error',
        errorMessage: message,
        rawOutput: err instanceof LlmError ? err.raw : undefined,
      });
    }
  }

  private async copyResult() {
    const code = this.state.resultCode;
    if (!code) return;
    await vscode.env.clipboard.writeText(code);
    vscode.window.setStatusBarMessage('$(check) 已复制转换后的代码', 3000);
  }

  private async saveMarkdown() {
    if (this.state.status !== 'done') return;
    const now = new Date();
    const stamp = now.toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir());
    const uri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(folder, `ts-snippet-${this.state.targetLang}-${stamp}.md`),
      filters: { Markdown: ['md'] },
      saveLabel: '保存对照记录',
    });
    if (!uri) return;
    await vscode.workspace.fs.writeFile(uri, Buffer.from(buildMarkdown(this.state, now), 'utf8'));
    vscode.window.showInformationMessage(`对照记录已保存：${uri.fsPath}`);
  }

  private render(state: ViewState) {
    this.state = state;
    this.panel.title = `TS → ${getTarget(state.targetLang).label}`;
    this.post();
  }

  private post() {
    if (!this.webviewReady) return;
    const message: ToWebviewMessage = { type: 'state', state: this.state };
    void this.panel.webview.postMessage(message);
  }
}
