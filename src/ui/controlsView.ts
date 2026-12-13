import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { getSettings, SETTINGS_SECTION, updateSetting, validateSettings } from '../config';
import { listCopilotModels, type CopilotModelOption } from '../llm/copilot';
import { TranslatorPanel } from '../panel/TranslatorPanel';
import { API_KEY_SECRET, promptAndStoreApiKey } from '../secrets';
import { isValidBaseUrl } from '../shared/url';
import { type ControlsState, type FromControlsMessage, type ToControlsMessage } from '../shared/types';
import { renderControlsHtml } from './controlsHtml';
import { getLastTarget, onDidChangeUi, setLastTarget } from './state';
import { activeTsSelection } from './selection';

export const CONTROLS_VIEW_ID = 'tsSnippetTranslator.controls';

export function registerControlsView(context: vscode.ExtensionContext): void {
  const provider = new ControlsViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(CONTROLS_VIEW_ID, provider),
    vscode.window.onDidChangeActiveTextEditor(() => provider.refresh()),
    vscode.window.onDidChangeTextEditorSelection(() => provider.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SETTINGS_SECTION)) provider.refresh();
    }),
    context.secrets.onDidChange((e) => {
      if (e.key === API_KEY_SECRET) provider.refresh();
    }),
    onDidChangeUi.event(() => provider.refresh()),
  );
}

class ControlsViewProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private copilotModels: CopilotModelOption[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const { extensionUri } = this.context;
    const { webview } = view;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist'), vscode.Uri.joinPath(extensionUri, 'media')],
    };
    const assetUri = (...segments: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...segments)).toString();
    webview.html = renderControlsHtml({
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('hex'),
      scriptUri: assetUri('dist', 'controls.js'),
      styleUri: assetUri('media', 'webview.css'),
    });

    webview.onDidReceiveMessage((msg: FromControlsMessage) => this.handleMessage(msg));
    view.onDidChangeVisibility(() => this.refresh());
    view.onDidDispose(() => (this.view = undefined));
  }

  refresh(): void {
    if (this.view?.visible) void this.post();
  }

  private async handleMessage(msg: FromControlsMessage): Promise<void> {
    switch (msg.type) {
      case 'ready':
        await this.loadCopilotModels();
        return this.post();
      case 'setTarget':
        await setLastTarget(this.context, msg.targetLang);
        break;
      case 'translate': {
        const code = activeTsSelection();
        if (!code) {
          void vscode.window.showWarningMessage('请先在 TypeScript 编辑器中选中代码。');
          return this.post();
        }
        await setLastTarget(this.context, msg.targetLang);
        new TranslatorPanel(this.context, code, msg.targetLang);
        break;
      }
      case 'fixConfig': {
        const problem = validateSettings(await getSettings(this.context.secrets));
        if (problem?.fix === 'apiKey') {
          if (await promptAndStoreApiKey(this.context.secrets)) await this.post();
        } else {
          await vscode.commands.executeCommand('workbench.action.openSettings', SETTINGS_SECTION);
        }
        break;
      }
      case 'setApiKey':
        await promptAndStoreApiKey(this.context.secrets);
        break;
      case 'setProvider':
        await updateSetting('provider', msg.provider);
        if (msg.provider === 'copilot') await this.loadCopilotModels();
        break;
      case 'setBaseUrl': {
        const baseUrl = msg.baseUrl.trim();
        if (baseUrl && !isValidBaseUrl(baseUrl)) {
          void vscode.window.showWarningMessage('接口地址必须是 http:// 或 https:// 开头的合法 URL。');
          return this.post();
        }
        await updateSetting('baseUrl', baseUrl);
        break;
      }
      case 'setModel':
        await updateSetting('model', msg.model.trim());
        break;
      case 'setCopilotModel':
        await updateSetting('copilotModel', msg.family);
        break;
    }
  }

  private async loadCopilotModels(): Promise<void> {
    try {
      this.copilotModels = await listCopilotModels();
    } catch {
      this.copilotModels = [];
    }
  }

  private async post(): Promise<void> {
    const view = this.view;
    if (!view) return;
    const settings = await getSettings(this.context.secrets);
    const problem = validateSettings(settings);
    const state: ControlsState = {
      selection: activeTsSelection(),
      targetLang: getLastTarget(this.context),
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      copilotModel: settings.copilotModel,
      copilotModels: this.copilotModels,
      configProblem: problem?.message,
      configFix: problem?.fix,
    };
    const message: ToControlsMessage = { type: 'state', state };
    await view.webview.postMessage(message);
  }
}
