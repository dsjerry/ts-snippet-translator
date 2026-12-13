import * as vscode from 'vscode';
import { getSettings, SETTINGS_SECTION, validateSettings } from '../config';
import { API_KEY_SECRET } from '../secrets';
import { getTarget } from '../shared/types';
import { getLastTarget, onDidChangeUi } from './state';
import { buildSummary } from './summary';

const OPEN_VIEW_COMMAND = 'workbench.view.extension.tsSnippetTranslator';

export function registerStatusBar(context: vscode.ExtensionContext): void {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.command = OPEN_VIEW_COMMAND;

  const update = async () => {
    const settings = await getSettings(context.secrets);
    const summary = buildSummary(settings, getTarget(getLastTarget(context)).label, validateSettings(settings));
    item.text = summary.text;
    item.tooltip = summary.tooltip;
    item.backgroundColor = summary.warning ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    item.show();
  };

  context.subscriptions.push(
    item,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SETTINGS_SECTION)) void update();
    }),
    context.secrets.onDidChange((e) => {
      if (e.key === API_KEY_SECRET) void update();
    }),
    onDidChangeUi.event(() => void update()),
  );
  void update();
}
