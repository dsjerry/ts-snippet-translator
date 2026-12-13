import * as vscode from 'vscode';

export const API_KEY_SECRET = 'tsSnippetTranslator.llm.apiKey';
const LEGACY_SECTION = 'tsSnippetTranslator.llm';

export async function getApiKey(secrets: vscode.SecretStorage): Promise<string> {
  return (await secrets.get(API_KEY_SECRET))?.trim() ?? '';
}

export async function promptAndStoreApiKey(secrets: vscode.SecretStorage): Promise<boolean> {
  const value = await vscode.window.showInputBox({
    title: 'TS Snippet Translator：设置 API Key',
    prompt: '密钥将保存在 VS Code 安全存储中，不会写入 settings.json。',
    password: true,
    ignoreFocusOut: true,
    validateInput: (v) => (v.trim() ? undefined : '密钥不能为空'),
  });
  if (value === undefined) return false;
  await secrets.store(API_KEY_SECRET, value.trim());
  return true;
}

export async function clearApiKey(secrets: vscode.SecretStorage): Promise<void> {
  await secrets.delete(API_KEY_SECRET);
}

export async function migrateLegacyApiKey(secrets: vscode.SecretStorage): Promise<void> {
  const cfg = vscode.workspace.getConfiguration(LEGACY_SECTION);
  const legacy = cfg.inspect<string>('apiKey')?.globalValue?.trim();
  if (!legacy) return;
  if (!(await secrets.get(API_KEY_SECRET))) await secrets.store(API_KEY_SECRET, legacy);
  await cfg.update('apiKey', undefined, vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage('TS Snippet Translator：API Key 已迁移到安全存储，settings.json 中的明文已清除。');
}
