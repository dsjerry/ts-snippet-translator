import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from './helpers/mock';
import { LlmError } from '../src/llm/client';
import { complete } from '../src/llm/complete';
import { requestCopilotCompletion } from '../src/llm/copilot';
import type { Settings } from '../src/config';

const chunks = (...parts: string[]) => ({
  text: (async function* () {
    for (const part of parts) yield part;
  })(),
});

const fakeModel = (respond: (token: { isCancellationRequested: boolean }) => unknown) => ({
  sendRequest: async (_messages: unknown[], _options: unknown, token: { isCancellationRequested: boolean }) => respond(token),
});

const settings = (provider: 'openai' | 'copilot'): Settings => ({
  provider,
  baseUrl: 'http://127.0.0.1:1/v1',
  apiKey: 'k',
  model: 'm',
  copilotModel: '',
  promptTemplate: '',
});

beforeEach(() => mock.reset());
afterEach(() => mock.reset());

describe('requestCopilotCompletion', () => {
  it('selects the copilot vendor, uses the first model, and joins streamed chunks', async () => {
    let sent: unknown;
    mock.state.models = [
      {
        sendRequest: async (messages: unknown) => {
          sent = messages;
          return chunks('---result-code\n', 'x = 1\n', '---notes\nok');
        },
      },
      fakeModel(() => chunks('wrong model')),
    ];

    const out = await requestCopilotCompletion('PROMPT');
    assert.equal(out, '---result-code\nx = 1\n---notes\nok');
    assert.deepEqual(mock.state.lmSelector, { vendor: 'copilot' });
    assert.deepEqual(sent, [{ role: 'user', content: 'PROMPT' }]);
  });

  it('gives a friendly error when no Copilot model is available', async () => {
    mock.state.models = [];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /未找到可用的 Copilot 模型/.test(err.message));
  });

  it('reports an empty response as a format error', async () => {
    mock.state.models = [fakeModel(() => chunks('   '))];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /返回内容为空/.test(err.message));
  });

  it('maps NoPermissions to a consent hint', async () => {
    mock.state.models = [fakeModel(() => { throw new mock.LanguageModelError('no', 'NoPermissions'); })];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /未授权使用 Copilot/.test(err.message));
  });

  it('maps Blocked to a content policy hint', async () => {
    mock.state.models = [fakeModel(() => { throw new mock.LanguageModelError('x', 'Blocked'); })];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /被 Copilot 拦截/.test(err.message));
  });

  it('keeps the message of unknown LanguageModelError codes', async () => {
    mock.state.models = [fakeModel(() => { throw new mock.LanguageModelError('weird', 'Unknown'); })];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /Copilot 请求失败：weird/.test(err.message));
  });

  it('wraps other errors as LlmError', async () => {
    mock.state.models = [fakeModel(() => { throw new TypeError('boom'); })];
    await assert.rejects(requestCopilotCompletion('p'), (err: unknown) => err instanceof LlmError && /Copilot 请求失败：boom/.test(err.message));
  });

  it('cancels the VS Code token when the caller aborts, and rethrows without an LlmError', async () => {
    let token: { isCancellationRequested: boolean } | undefined;
    mock.state.models = [
      fakeModel((t) => {
        token = t;
        return {
          text: (async function* () {
            await new Promise((r) => setTimeout(r, 200));
            yield 'late';
          })(),
        };
      }),
    ];
    const controller = new AbortController();
    const pending = requestCopilotCompletion('p', controller.signal);
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(pending);
    assert.equal(token?.isCancellationRequested, true);
  });

  it('keeps going while chunks keep arriving, even past the idle limit in total', async () => {
    mock.state.models = [
      fakeModel(() => ({
        text: (async function* () {
          for (let i = 0; i < 6; i++) {
            await new Promise((r) => setTimeout(r, 60));
            yield 'a';
          }
        })(),
      })),
    ];
    assert.equal(await requestCopilotCompletion('p', undefined, 200), 'aaaaaa');
  });

  it('times out and cancels the request when the stream stalls longer than the idle limit', async () => {
    let token: { isCancellationRequested: boolean } | undefined;
    mock.state.models = [
      fakeModel((t) => {
        token = t;
        return {
          text: (async function* () {
            await new Promise((r) => setTimeout(r, 1000));
            yield 'late';
          })(),
        };
      }),
    ];
    await assert.rejects(
      requestCopilotCompletion('p', undefined, 200),
      (err: unknown) => err instanceof LlmError && /请求超时/.test(err.message),
    );
    assert.equal(token?.isCancellationRequested, true);
  });
});

describe('complete (provider dispatch)', () => {
  it('uses Copilot only when provider is copilot', async () => {
    mock.state.models = [fakeModel(() => chunks('from copilot'))];
    assert.equal(await complete(settings('copilot'), 'p'), 'from copilot');
    assert.ok(mock.state.lmSelector, 'copilot was selected');
  });

  it('uses the OpenAI-compatible client for provider openai', async () => {
    const http = await import('node:http');
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: 'from openai' } }] }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    try {
      const out = await complete({ ...settings('openai'), baseUrl: `http://127.0.0.1:${port}/v1` }, 'p');
      assert.equal(out, 'from openai');
      assert.equal(mock.state.lmSelector, undefined, 'copilot not touched');
    } finally {
      server.close();
    }
  });
});
