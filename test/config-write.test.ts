import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from './helpers/mock';
import { updateSetting, validateSettings, type Settings } from '../src/config';

const base: Settings = {
  provider: 'openai',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'k',
  model: 'm',
  copilotModel: '',
  promptTemplate: '',
};

beforeEach(() => mock.reset());
afterEach(() => mock.reset());

describe('updateSetting', () => {
  it('writes the value to the user-level setting so settings.json stays the source of truth', async () => {
    await updateSetting('provider', 'copilot');
    await updateSetting('copilotModel', 'gpt-4o');
    assert.equal(mock.config['tsSnippetTranslator.llm.provider'], 'copilot');
    assert.equal(mock.config['tsSnippetTranslator.llm.copilotModel'], 'gpt-4o');
  });

  it('removes the setting when written as undefined', async () => {
    mock.config['tsSnippetTranslator.llm.copilotModel'] = 'gpt-4o';
    await updateSetting('copilotModel', undefined);
    assert.equal('tsSnippetTranslator.llm.copilotModel' in mock.config, false);
  });
});

describe('validateSettings base URL rule', () => {
  it('rejects non-http(s) endpoints with a settings fix', () => {
    assert.deepEqual(validateSettings({ ...base, baseUrl: 'ftp://example.com' }), {
      message: 'tsSnippetTranslator.llm.baseUrl 不是合法的 http(s) 地址',
      fix: 'settings',
    });
  });
});
