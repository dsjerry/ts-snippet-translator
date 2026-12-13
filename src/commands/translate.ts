import * as vscode from 'vscode';
import { getSettings, SETTINGS_SECTION, validateSettings } from '../config';
import { promptAndStoreApiKey } from '../secrets';
import { TranslatorPanel } from '../panel/TranslatorPanel';
import { TARGET_LANGUAGES } from '../shared/types';

export async function translateSnippet(context: vscode.ExtensionContext): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const originalCode = editor && !editor.selection.isEmpty ? editor.document.getText(editor.selection) : '';
  if (!originalCode.trim()) {
    void vscode.window.showWarningMessage('请先在编辑器中选中一段 TypeScript 代码。');
    return;
  }

  const problem = validateSettings(await getSettings(context.secrets));
  if (problem) {
    const action = problem.fix === 'apiKey' ? '设置 API Key' : '打开设置';
    const choice = await vscode.window.showErrorMessage(problem.message, action);
    if (choice === '设置 API Key') await promptAndStoreApiKey(context.secrets);
    if (choice === '打开设置') await vscode.commands.executeCommand('workbench.action.openSettings', SETTINGS_SECTION);
    return;
  }

  const pick = await vscode.window.showQuickPick(
    TARGET_LANGUAGES.map((lang) => ({ label: lang.label, description: `TypeScript → ${lang.label}`, id: lang.id })),
    { title: 'TS Snippet Translator', placeHolder: '选择目标语言' },
  );
  if (!pick) return;

  new TranslatorPanel(context, originalCode, pick.id);
}
