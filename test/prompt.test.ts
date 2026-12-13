import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_PROMPT_TEMPLATE, buildPrompt } from '../src/llm/prompt';

describe('buildPrompt', () => {
  it('fills the builtin template with the target language and inserts code literally', () => {
    const code = 'const s = "$& $1 {targetLang} {code}";';
    const prompt = buildPrompt(BUILTIN_PROMPT_TEMPLATE, 'Go', code);
    assert.ok(prompt.includes('翻译成【Go】等价代码'));
    assert.ok(prompt.includes(code));
    assert.equal(prompt.split('---result-code').length, 2, 'template markers are not duplicated');
  });

  it('appends the code when a custom template has no {code} placeholder', () => {
    assert.equal(
      buildPrompt('转 {targetLang}:', 'Rust', 'let x = 1;'),
      '转 Rust:\n\n待转换的 TypeScript 代码：\n```typescript\nlet x = 1;\n```',
    );
  });

  it('places the code at {code} when the custom template has the placeholder', () => {
    assert.equal(buildPrompt('[{code}] -> {targetLang}', 'Python', 'x'), '[x] -> Python');
  });

  it('falls back to the builtin template when the template is blank', () => {
    assert.ok(buildPrompt('   ', 'Python', 'x').includes('翻译成【Python】'));
  });
});
