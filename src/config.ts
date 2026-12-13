import * as vscode from 'vscode';
import type { LlmConfig } from './llm/client';
import { isValidBaseUrl } from './shared/url';
import { getApiKey } from './secrets';

export const SETTINGS_SECTION = 'tsSnippetTranslator.llm';

export type Provider = 'openai' | 'copilot';

export interface Settings extends LlmConfig {
  provider: Provider;
  copilotModel: string;
  promptTemplate: string;
}

export interface ConfigProblem {
  message: string;
  fix: 'apiKey' | 'settings';
}

export async function getSettings(secrets: vscode.SecretStorage): Promise<Settings> {
  const cfg = vscode.workspace.getConfiguration(SETTINGS_SECTION);
  return {
    provider: cfg.get<Provider>('provider', 'openai'),
    baseUrl: cfg.get<string>('baseUrl', '').trim(),
    apiKey: await getApiKey(secrets),
    model: cfg.get<string>('model', '').trim(),
    copilotModel: cfg.get<string>('copilotModel', '').trim(),
    timeoutMs: Math.max(10, cfg.get<number>('timeoutSeconds', 300)) * 1000,
    promptTemplate: cfg.get<string>('promptTemplate', ''),
  };
}

export async function updateSetting(key: string, value: unknown): Promise<void> {
  await vscode.workspace.getConfiguration(SETTINGS_SECTION).update(key, value, vscode.ConfigurationTarget.Global);
}

export function validateSettings({ provider, baseUrl, apiKey, model }: Settings): ConfigProblem | undefined {
  if (provider === 'copilot') return undefined;
  if (!baseUrl) return { message: `请先配置 ${SETTINGS_SECTION}.baseUrl`, fix: 'settings' };
  if (!isValidBaseUrl(baseUrl)) return { message: `${SETTINGS_SECTION}.baseUrl 不是合法的 http(s) 地址`, fix: 'settings' };
  if (!apiKey) return { message: '请先运行命令「TS Snippet Translator: 设置 API Key」', fix: 'apiKey' };
  if (!model) return { message: `请先配置 ${SETTINGS_SECTION}.model`, fix: 'settings' };
  return undefined;
}
