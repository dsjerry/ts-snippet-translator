import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from './helpers/mock';
import { getSettings, validateSettings, type Settings } from '../src/config';
import { API_KEY_SECRET, clearApiKey, getApiKey, migrateLegacyApiKey, promptAndStoreApiKey } from '../src/secrets';

const base: Settings = { provider: 'openai', baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', copilotModel: '', promptTemplate: '' };
const KEY = 'tsSnippetTranslator.llm.apiKey';

beforeEach(() => mock.reset());
afterEach(() => mock.reset());

describe('validateSettings', () => {
  it('needs nothing from the user for the copilot provider', () => {
    assert.equal(validateSettings({ ...base, provider: 'copilot', baseUrl: '', apiKey: '', model: '' }), undefined);
  });

  it('asks for the API key through the set-key command', () => {
    assert.deepEqual(validateSettings({ ...base, apiKey: '' }), {
      message: '请先运行命令「TS Snippet Translator: 设置 API Key」',
      fix: 'apiKey',
    });
  });

  it('points other missing or invalid fields at the settings page', () => {
    assert.equal(validateSettings({ ...base, baseUrl: '' })?.fix, 'settings');
    assert.equal(validateSettings({ ...base, baseUrl: 'not a url' })?.fix, 'settings');
    assert.equal(validateSettings({ ...base, model: '' })?.fix, 'settings');
  });

  it('passes a complete openai configuration', () => {
    assert.equal(validateSettings(base), undefined);
  });
});

describe('getSettings', () => {
  it('reads provider and endpoint from configuration and the key from SecretStorage', async () => {
    const secrets = mock.createSecretStorage();
    await secrets.store(KEY, '  secret-key  ');
    mock.config['tsSnippetTranslator.llm.provider'] = 'openai';
    mock.config['tsSnippetTranslator.llm.baseUrl'] = ' https://api.example.com/v1 ';
    mock.config['tsSnippetTranslator.llm.model'] = 'gpt';
    const settings = await getSettings(secrets as any);
    assert.deepEqual(settings, {
      provider: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'secret-key',
      model: 'gpt',
      copilotModel: '',
      timeoutMs: 300_000,
      promptTemplate: '',
    });
  });

  it('defaults to the openai provider', async () => {
    assert.equal((await getSettings(mock.createSecretStorage() as any)).provider, 'openai');
  });

  it('converts timeoutSeconds to milliseconds and never goes below 10 seconds', async () => {
    const secrets = mock.createSecretStorage() as any;
    mock.config['tsSnippetTranslator.llm.timeoutSeconds'] = 900;
    assert.equal((await getSettings(secrets)).timeoutMs, 900_000);
    mock.config['tsSnippetTranslator.llm.timeoutSeconds'] = 2;
    assert.equal((await getSettings(secrets)).timeoutMs, 10_000);
  });
});

describe('API key storage', () => {
  it('stores the key entered in the input box, trimmed, in SecretStorage', async () => {
    const secrets = mock.createSecretStorage();
    mock.state.inputBoxResult = '  sk-new  ';
    assert.equal(await promptAndStoreApiKey(secrets as any), true);
    assert.equal(secrets._store.get(KEY), 'sk-new');
  });

  it('keeps the stored key when the input box is cancelled', async () => {
    const secrets = mock.createSecretStorage();
    await secrets.store(KEY, 'old');
    mock.state.inputBoxResult = undefined;
    assert.equal(await promptAndStoreApiKey(secrets as any), false);
    assert.equal(await getApiKey(secrets as any), 'old');
  });

  it('clears the key', async () => {
    const secrets = mock.createSecretStorage();
    await secrets.store(KEY, 'k');
    await clearApiKey(secrets as any);
    assert.equal(secrets._store.has(KEY), false);
  });
});

describe('migrateLegacyApiKey', () => {
  it('moves a plaintext apiKey setting into SecretStorage and removes the setting', async () => {
    const secrets = mock.createSecretStorage();
    mock.config['tsSnippetTranslator.llm.apiKey'] = 'legacy-key';
    await migrateLegacyApiKey(secrets as any);
    assert.equal(secrets._store.get(KEY), 'legacy-key');
    assert.equal('tsSnippetTranslator.llm.apiKey' in mock.config, false);
    assert.equal(mock.messages.info.length, 1);
  });

  it('does not overwrite a key that is already in SecretStorage, but still clears the setting', async () => {
    const secrets = mock.createSecretStorage();
    await secrets.store(KEY, 'current');
    mock.config['tsSnippetTranslator.llm.apiKey'] = 'stale';
    await migrateLegacyApiKey(secrets as any);
    assert.equal(secrets._store.get(KEY), 'current');
    assert.equal('tsSnippetTranslator.llm.apiKey' in mock.config, false);
  });

  it('does nothing when there is no legacy setting', async () => {
    const secrets = mock.createSecretStorage();
    await migrateLegacyApiKey(secrets as any);
    assert.equal(secrets._store.size, 0);
    assert.equal(mock.messages.info.length, 0);
  });

  it('uses the same SecretStorage key as the rest of the extension', () => {
    assert.equal(API_KEY_SECRET, KEY);
  });
});
