import type { ConfigProblem, Settings } from '../config';

export interface Summary {
  text: string;
  tooltip: string;
  warning: boolean;
}

export function sourceLabel({ provider, model, copilotModel }: Pick<Settings, 'provider' | 'model' | 'copilotModel'>): string {
  return provider === 'copilot' ? `Copilot · ${copilotModel || '自动'}` : `OpenAI 兼容 · ${model || '未设置模型'}`;
}

export function buildSummary(settings: Settings, targetLabel: string, problem?: ConfigProblem): Summary {
  const source = sourceLabel(settings);
  return {
    text: `${problem ? '$(warning)' : '$(symbol-snippet)'} TS → ${targetLabel} · ${source}`,
    tooltip: problem ? `${problem.message}\n点击打开配置` : `当前来源：${source}\n点击打开 TS Snippet Translator 配置`,
    warning: Boolean(problem),
  };
}
