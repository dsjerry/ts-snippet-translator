import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AI_DISCLAIMER, AST_DISCLAIMER, buildMarkdown } from '../src/markdown';
import type { ViewState } from '../src/shared/types';

const now = new Date('2026-12-12T15:00:00Z');

describe('buildMarkdown', () => {
  it('contains title, disclaimer, original TS, target code and notes', () => {
    const md = buildMarkdown(
      {
        originalCode: 'function add(a: number, b: number) {\n  return a + b;\n}',
        targetLang: 'go',
        status: 'done',
        resultCode: 'func add(a, b int) int {\n\treturn a + b\n}',
        notes: '1. 类型系统：number -> int',
      },
      now,
    );
    assert.ok(md.startsWith('# TS 对照记录：TypeScript → Go'));
    assert.ok(md.includes(`> ${AI_DISCLAIMER}`));
    assert.ok(md.includes('```ts\nfunction add'));
    assert.ok(md.includes('```go\nfunc add'));
    assert.ok(md.includes('## 差异说明\n\n1. 类型系统'));
  });

  it('uses placeholders when there is no code or notes', () => {
    const state: ViewState = { originalCode: 'const a = 1;', targetLang: 'python', status: 'done', resultCode: '', notes: '' };
    const md = buildMarkdown(state, now);
    assert.ok(md.includes('未生成转换代码'));
    assert.ok(md.includes('（无）'));
  });

  it('uses a longer fence when the code itself contains backticks', () => {
    const md = buildMarkdown({ originalCode: 'x', targetLang: 'rust', status: 'done', resultCode: 'let s = "```";' }, now);
    assert.ok(md.includes('````rust\nlet s = "```";\n````'));
  });

  it('records the AST source and uses the non-AI disclaimer for deterministic results', () => {
    const md = buildMarkdown({ originalCode: 'const x = 1;', targetLang: 'python', status: 'done', resultCode: 'x = 1', notes: 'n', source: 'ast' }, now);
    assert.ok(md.includes(`> ${AST_DISCLAIMER}`));
    assert.ok(md.includes('- 转换方式：AST 确定性转换'));
  });

  it('keeps the AI disclaimer for llm and ast+llm results', () => {
    for (const source of ['llm', 'ast+llm'] as const) {
      const md = buildMarkdown({ originalCode: 'x', targetLang: 'python', status: 'done', resultCode: 'x = 1', notes: 'n', source }, now);
      assert.ok(md.includes(`> ${AI_DISCLAIMER}`));
      assert.ok(md.includes('- 转换方式：'));
    }
  });
});
