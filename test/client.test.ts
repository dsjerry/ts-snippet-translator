import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { LlmError, requestCompletion } from '../src/llm/client';

type Responder = (
  req: http.IncomingMessage,
  body: string,
) => {
  status?: number;
  body?: string;
  delayMs?: number;
  chunks?: string[];
  chunkDelayMs?: number;
  contentType?: string;
};

let responder: Responder = () => ({ body: '' });
let lastRequest: { url?: string; authorization?: string; body?: any } = {};
let server: http.Server;
let baseUrl: string;

const okBody = (content: string) => JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] });
const sse = (...deltas: string[]) =>
  [...deltas.map((d) => `data: ${JSON.stringify({ choices: [{ delta: { content: d } }] })}\n\n`), 'data: [DONE]\n\n'];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      lastRequest = { url: req.url, authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined };
      const out = responder(req, raw);
      if (out.chunks) {
        res.writeHead(out.status ?? 200, { 'Content-Type': out.contentType ?? 'text/event-stream' });
        let index = 0;
        const next = () => {
          if (res.destroyed) return;
          if (index >= out.chunks!.length) return res.end();
          res.write(out.chunks![index++]);
          setTimeout(next, out.chunkDelayMs ?? 0);
        };
        return next();
      }
      setTimeout(() => {
        res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json' });
        res.end(out.body ?? '');
      }, out.delayMs ?? 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

after(() => server.close());

beforeEach(() => {
  responder = () => ({ body: '' });
  lastRequest = {};
});

const config = () => ({ baseUrl, apiKey: 'sk-test', model: 'm1' });

describe('requestCompletion (non-streaming JSON fallback)', () => {
  it('posts a streaming chat completion with bearer auth and reads a JSON reply', async () => {
    responder = () => ({ body: okBody('hello') });
    assert.equal(await requestCompletion(config(), 'PROMPT'), 'hello');
    assert.equal(lastRequest.url, '/v1/chat/completions');
    assert.equal(lastRequest.authorization, 'Bearer sk-test');
    assert.equal(lastRequest.body.model, 'm1');
    assert.equal(lastRequest.body.stream, true);
    assert.deepEqual(lastRequest.body.messages, [{ role: 'user', content: 'PROMPT' }]);
  });

  it('normalises trailing slashes and an existing /chat/completions suffix', async () => {
    responder = () => ({ body: okBody('x') });
    await requestCompletion({ ...config(), baseUrl: `${baseUrl}/` }, 'p');
    assert.equal(lastRequest.url, '/v1/chat/completions');
    await requestCompletion({ ...config(), baseUrl: `${baseUrl}/chat/completions/` }, 'p');
    assert.equal(lastRequest.url, '/v1/chat/completions');
  });

  it('surfaces HTTP status and a truncated body snippet', async () => {
    responder = () => ({ status: 401, body: '{"error":"invalid api key"}' });
    await assert.rejects(
      requestCompletion(config(), 'p'),
      (err: unknown) => err instanceof LlmError && /HTTP 401/.test(err.message) && /invalid api key/.test(err.message),
    );
  });

  it('reports non-JSON bodies as a format error with the raw text', async () => {
    responder = () => ({ body: '<html>gateway</html>' });
    await assert.rejects(
      requestCompletion(config(), 'p'),
      (err: unknown) => err instanceof LlmError && /不是合法的 JSON/.test(err.message) && err.raw === '<html>gateway</html>',
    );
  });

  it('reports a missing choices field as a format error', async () => {
    responder = () => ({ body: JSON.stringify({ choices: [] }) });
    await assert.rejects(requestCompletion(config(), 'p'), (err: unknown) => err instanceof LlmError && /格式异常/.test(err.message));
  });

  it('reports a refused connection as a network error', async () => {
    await assert.rejects(
      requestCompletion({ ...config(), baseUrl: 'http://127.0.0.1:1/v1' }, 'p'),
      (err: unknown) => err instanceof LlmError && /网络请求失败/.test(err.message),
    );
  });

  it('rethrows a caller abort as-is, not as an LlmError', async () => {
    responder = () => ({ body: okBody('late'), delayMs: 2000 });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    await assert.rejects(
      requestCompletion(config(), 'p', controller.signal),
      (err: unknown) => !(err instanceof LlmError) && (err as Error).name === 'AbortError',
    );
  });
});

describe('requestCompletion (streaming)', () => {
  it('joins SSE deltas that arrive split across network chunks and stops at [DONE]', async () => {
    const text = sse('hel', 'lo').join('');
    responder = () => ({ chunks: [text.slice(0, 17), text.slice(17, 40), text.slice(40)] });
    assert.equal(await requestCompletion(config(), 'p'), 'hello');
  });

  it('keeps the request alive while data keeps arriving, even when the total time exceeds the idle limit', async () => {
    responder = () => ({ chunks: sse('a', 'a', 'a', 'a', 'a', 'a'), chunkDelayMs: 60 });
    assert.equal(await requestCompletion({ ...config(), timeoutMs: 200 }, 'p'), 'aaaaaa');
  });

  it('times out when the stream goes silent for longer than the idle limit', async () => {
    responder = () => ({ chunks: sse('a', 'b'), chunkDelayMs: 1000 });
    await assert.rejects(
      requestCompletion({ ...config(), timeoutMs: 200 }, 'p'),
      (err: unknown) => err instanceof LlmError && /请求超时/.test(err.message) && /timeoutSeconds/.test(err.message),
    );
  });

  it('reports invalid JSON inside the stream as a format error', async () => {
    responder = () => ({ chunks: ['data: {bad json\n\n'] });
    await assert.rejects(requestCompletion(config(), 'p'), (err: unknown) => err instanceof LlmError && /流式数据不是合法的 JSON/.test(err.message));
  });

  it('reports a stream without any content as a format error', async () => {
    responder = () => ({ chunks: ['data: [DONE]\n\n'] });
    await assert.rejects(requestCompletion(config(), 'p'), (err: unknown) => err instanceof LlmError && /流式响应中没有内容/.test(err.message));
  });
});
