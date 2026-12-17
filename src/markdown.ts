import { getTarget, SOURCE_LABELS, type ViewState } from './shared/types';

export const AI_DISCLAIMER = 'AI 转换结果，请人工校验。';
export const AST_DISCLAIMER = '自动转换结果（AST 确定性转换），请人工校验。';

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
  const disclaimer = state.source === 'ast' ? AST_DISCLAIMER : AI_DISCLAIMER;

  return [
    `# TS 对照记录：TypeScript → ${label}`,
    '',
    `> ${disclaimer}`,
    '',
    `- 生成时间：${generatedAt.toLocaleString('zh-CN', { hour12: false })}`,
    `- 目标语言：${label}`,
    ...(state.source ? [`- 转换方式：${SOURCE_LABELS[state.source]}`] : []),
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
