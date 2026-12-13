import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LlmError } from '../src/llm/client';
import { parseLlmOutput } from '../src/llm/parser';

describe('parseLlmOutput', () => {
  it('splits result code and notes, stripping the fence and trailing fence', () => {
    const raw = [
      '---ts-original',
      'const a = 1;',
      '---result-code',
      '```go',
      'package main',
      '',
      'var a = 1',
      '```',
      '---notes',
      '1. 类型系统：const -> var',
      '```',
    ].join('\n');
    const result = parseLlmOutput(raw);
    assert.equal(result.resultCode, 'package main\n\nvar a = 1');
    assert.equal(result.notes, '1. 类型系统：const -> var');
  });

  it('accepts an unfenced result section', () => {
    const result = parseLlmOutput('---result-code\nfn main() {}\n---notes\n无法等价');
    assert.equal(result.resultCode, 'fn main() {}');
    assert.equal(result.notes, '无法等价');
  });

  it('allows an empty result when the model refuses to convert', () => {
    const result = parseLlmOutput('---result-code\n\n---notes\n依赖 TS 结构类型，无法安全转换');
    assert.equal(result.resultCode, '');
    assert.match(result.notes, /无法安全转换/);
  });

  it('tolerates a missing notes section', () => {
    assert.equal(parseLlmOutput('---result-code\nx = 1\n').notes, '');
  });

  it('keeps the first fenced block when the section contains prose around it', () => {
    const result = parseLlmOutput('---result-code\n这是结果：\n```python\nprint(1)\n```\n以上。\n---notes\n');
    assert.equal(result.resultCode, 'print(1)');
  });

  it('throws an LlmError carrying the raw output when result-code is missing', () => {
    const raw = 'Sorry, I cannot help with that.';
    assert.throws(
      () => parseLlmOutput(raw),
      (err: unknown) => err instanceof LlmError && err.raw === raw && /---result-code/.test(err.message),
    );
  });
});
