import * as os from 'node:os';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { getSettings, validateSettings } from '../config';
import { LlmError } from '../llm/client';
import { complete } from '../llm/complete';
import { parseLlmOutput } from '../llm/parser';
import { buildPrompt } from '../llm/prompt';
import { buildMarkdown } from '../markdown';
import { getTarget, type FromWebviewMessage, type TargetLangId, type ToWebviewMessage, type ViewState } from '../shared/types';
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

    const settings = await getSettings(this.context.secrets);
    if (controller.signal.aborted) return;
    const problem = validateSettings(settings);
    if (problem) return this.render({ ...base, status: 'error', errorMessage: problem.message });

    try {
      const prompt = buildPrompt(settings.promptTemplate, getTarget(targetLang).label, base.originalCode);
      const raw = await complete(settings, prompt, controller.signal);
      if (controller.signal.aborted) return;
      const { resultCode, notes } = parseLlmOutput(raw);
      this.render({ ...base, status: 'done', resultCode, notes });
    } catch (err) {
      if (controller.signal.aborted) return;
      this.render({
        ...base,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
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
