import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from './helpers/mock';
import { LlmError } from '../src/llm/client';
import { listCopilotModels, requestCopilotCompletion } from '../src/llm/copilot';

const chunks = (...parts: string[]) => ({
  text: (async function* () {
    for (const part of parts) yield part;
  })(),
});

beforeEach(() => mock.reset());
afterEach(() => mock.reset());

describe('listCopilotModels', () => {
  it('returns one option per family, labelled with the model name', async () => {
    mock.state.models = [
      { family: 'gpt-4o', name: 'GPT-4o', sendRequest: async () => chunks('x') },
      { family: 'gpt-4o', name: 'GPT-4o (duplicate)', sendRequest: async () => chunks('x') },
      { family: 'claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', sendRequest: async () => chunks('x') },
    ];
    assert.deepEqual(await listCopilotModels(), [
      { family: 'gpt-4o', label: 'GPT-4o' },
      { family: 'claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
    ]);
    assert.deepEqual(mock.state.lmSelector, { vendor: 'copilot' });
  });

  it('returns an empty list when Copilot has no models', async () => {
    assert.deepEqual(await listCopilotModels(), []);
  });
});

describe('requestCopilotCompletion with a pinned model family', () => {
  it('asks VS Code for that family only', async () => {
    mock.state.models = [{ family: 'gpt-4o', name: 'GPT-4o', sendRequest: async () => chunks('ok') }];
    assert.equal(await requestCopilotCompletion('p', undefined, 300_000, 'gpt-4o'), 'ok');
    assert.deepEqual(mock.state.lmSelector, { vendor: 'copilot', family: 'gpt-4o' });
  });

  it('reports the pinned model as unavailable instead of silently switching models', async () => {
    mock.state.models = [];
    await assert.rejects(
      requestCopilotCompletion('p', undefined, 300_000, 'gpt-9'),
      (err: unknown) => err instanceof LlmError && /「gpt-9」不可用/.test(err.message),
    );
  });
});
