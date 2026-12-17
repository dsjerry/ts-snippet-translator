export const BUILTIN_PROMPT_TEMPLATE = `你是代码转换专家，接收一段 TypeScript 代码。
任务：翻译成【{targetLang}】等价代码。
规则：
1. 优先保持逻辑一致，不要随意新增功能。
2. 标记无法直接等价转换的地方，写注释说明。
3. 输出分为三块：
   ---ts-original
   （原文）
   ---result-code
   转换后的代码
   ---notes
   逐条列出差异：类型系统、异步、标准库、异常、内存、习惯写法差异，以及运行风险。
4. 不要编造不存在的库，尽量使用标准库。
5. 如果代码本身无法安全转换，直接说明限制，不要输出错误代码。

待转换的 TypeScript 代码：
\`\`\`typescript
{code}
\`\`\``;

export function buildPrompt(template: string, targetLabel: string, code: string): string {
  const base = template.trim() ? template : BUILTIN_PROMPT_TEMPLATE;
  const filled = base.replaceAll('{targetLang}', () => targetLabel);
  if (base.includes('{code}')) return filled.replaceAll('{code}', () => code);
  return `${filled}\n\n待转换的 TypeScript 代码：\n\`\`\`typescript\n${code}\n\`\`\``;
}

export function buildEnhancePrompt(
  targetLabel: string,
  fence: string,
  originalCode: string,
  partialCode: string,
  gaps: string[],
): string {
  return `你是代码转换专家。下面是一段 TypeScript 代码，已由一个确定性的 AST 转换器完成了部分到【${targetLabel}】的转换，但仍存在无法自动转换的部分。
任务：在保持已完成部分逻辑与命名不变的前提下，补全并修正无法转换的部分。
规则：
1. 不要随意新增功能，优先保持逻辑一致。
2. 无法直接等价转换的地方写注释说明。
3. 不要编造不存在的库，尽量使用标准库。

无法自动转换的部分：
${gaps.map((gap, i) => `${i + 1}. ${gap}`).join('\n')}

原始 TypeScript 代码：
\`\`\`typescript
${originalCode}
\`\`\`

当前确定性转换结果：
\`\`\`${fence}
${partialCode}
\`\`\`

输出分为两块：
---result-code
补全后的完整 ${targetLabel} 代码
---notes
逐条说明你补全或修改了什么，以及仍需人工校验的风险。`;
}
