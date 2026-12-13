import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Settings } from '../src/config';
import { buildSummary, sourceLabel } from '../src/ui/summary';
import { isValidBaseUrl } from '../src/shared/url';

const base: Settings = {
  provider: 'openai',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'k',
  model: 'gpt-4o-mini',
  copilotModel: '',
  promptTemplate: '',
};

describe('sourceLabel', () => {
  it('shows the OpenAI-compatible model, or a hint when it is unset', () => {
    assert.equal(sourceLabel(base), 'OpenAI 兼容 · gpt-4o-mini');
    assert.equal(sourceLabel({ ...base, model: '' }), 'OpenAI 兼容 · 未设置模型');
  });

  it('shows the Copilot model, or "自动" when none is pinned', () => {
    assert.equal(sourceLabel({ ...base, provider: 'copilot', copilotModel: 'gpt-4o' }), 'Copilot · gpt-4o');
    assert.equal(sourceLabel({ ...base, provider: 'copilot' }), 'Copilot · 自动');
  });
});

describe('buildSummary', () => {
  it('renders a normal summary without the warning state', () => {
    const summary = buildSummary(base, 'Go');
    assert.equal(summary.text, '$(symbol-snippet) TS → Go · OpenAI 兼容 · gpt-4o-mini');
    assert.equal(summary.warning, false);
    assert.match(summary.tooltip, /点击打开/);
  });

  it('switches to the warning icon and shows the problem in the tooltip', () => {
    const summary = buildSummary(base, 'Rust', { message: '请先配置 tsSnippetTranslator.llm.apiKey', fix: 'apiKey' });
    assert.match(summary.text, /^\$\(warning\) TS → Rust/);
    assert.equal(summary.warning, true);
    assert.match(summary.tooltip, /^请先配置 tsSnippetTranslator\.llm\.apiKey/);
  });
});

describe('isValidBaseUrl', () => {
  it('accepts http and https URLs', () => {
    assert.equal(isValidBaseUrl('https://api.example.com/v1'), true);
    assert.equal(isValidBaseUrl('http://127.0.0.1:11434/v1'), true);
  });

  it('rejects other protocols, relative paths and empty strings', () => {
    assert.equal(isValidBaseUrl('ftp://example.com'), false);
    assert.equal(isValidBaseUrl('api.example.com/v1'), false);
    assert.equal(isValidBaseUrl(''), false);
  });
});
