import { getTarget, type ViewState } from './shared/types';

export const AI_DISCLAIMER = 'AI 转换结果，请人工校验。';

function fence(lang: string, body: string): string {
  const longestRun = Math.max(2, ...[...body.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const marker = '`'.repeat(longestRun + 1);
  return `${marker}${lang}\n${body.replace(/\n+$/, '')}\n${marker}`;
}

export function buildMarkdown(state: ViewState, generatedAt: Date): string {
  const { label, fence: fenceLang } = getTarget(state.targetLang);
  const resultBlock = state.resultCode?.trim()
    ? fence(fenceLang, state.resultCode)
    : '_（未生成转换代码，请参考差异说明）_';
  const notesBlock = state.notes?.trim() ? state.notes.trim() : '_（无）_';

  return [
    `# TS 对照记录：TypeScript → ${label}`,
    '',
    `> ${AI_DISCLAIMER}`,
    '',
    `- 生成时间：${generatedAt.toLocaleString('zh-CN', { hour12: false })}`,
    `- 目标语言：${label}`,
    '',
    '## 原始 TypeScript',
    '',
    fence('ts', state.originalCode),
    '',
    `## 转换结果（${label}）`,
    '',
    resultBlock,
    '',
    '## 差异说明',
    '',
    notesBlock,
    '',
  ].join('\n');
}
