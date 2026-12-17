import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mock } from './helpers/mock';
import { TranslatorPanel } from '../src/panel/TranslatorPanel';

let reply: { status?: number; content?: string } = { content: '' };
const requests: string[] = [];
let server: http.Server;
let baseUrl: string;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      requests.push(raw);
      const status = reply.status ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      if (status === 200) res.end(JSON.stringify({ choices: [{ message: { content: reply.content ?? '' } }] }));
      else res.end('boom');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

after(() => server.close());

beforeEach(() => {
  mock.reset();
  requests.length = 0;
  reply = { content: '' };
});
afterEach(() => mock.reset());

async function configureOpenAi(secrets: ReturnType<typeof mock.createSecretStorage>) {
  mock.config['tsSnippetTranslator.llm.baseUrl'] = baseUrl;
  mock.config['tsSnippetTranslator.llm.model'] = 'test-model';
  await secrets.store('tsSnippetTranslator.llm.apiKey', 'k');
}

const contextFor = (secrets: ReturnType<typeof mock.createSecretStorage>) => ({
  extensionUri: mock.vscode.Uri.file('/ext'),
  secrets,
});

function openPanel(secrets: ReturnType<typeof mock.createSecretStorage>, code: string, target: 'go' | 'rust' | 'python') {
  new TranslatorPanel(contextFor(secrets) as any, code, target);
  const panel = mock.state.panels[0];
  panel._emit({ type: 'ready' });
  return panel;
}

const states = (panel: any) => panel.posted.filter((m: any) => m.type === 'state').map((m: any) => m.state);

async function waitForState(panel: any, predicate: (state: any) => boolean, timeoutMs = 4000): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = [...states(panel)].reverse().find(predicate);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out waiting for state; got: ${JSON.stringify(states(panel))}`);
}

const PARTIAL_TS = [
  'function parse(s: string): number {',
  '  try {',
  '    return parseInt(s);',
  '  } catch (e) {',
  '    return 0;',
  '  }',
  '}',
].join('\n');

describe('TranslatorPanel orchestration', () => {
  it('returns an AST-complete Python result without any LLM configuration or network call', async () => {
    const secrets = mock.createSecretStorage();
    const code = 'function add(a: number, b: number): number {\n  return a + b;\n}';
    const panel = openPanel(secrets, code, 'python');
    const final = await waitForState(panel, (s) => s.status === 'done');
    assert.equal(final.source, 'ast');
    assert.equal(final.enhancing, undefined);
    assert.match(final.resultCode, /^def add\(a: float, b: float\) -> float:/);
    assert.equal(requests.length, 0, 'LLM was not called');
    assert.equal(panel.title, 'TS → Python');
  });

  it('shows the partial AST result first, then replaces it with the LLM-enhanced result', async () => {
    const secrets = mock.createSecretStorage();
    await configureOpenAi(secrets);
    reply = {
      content: [
        '---result-code',
        '```python',
        'def parse(s: str) -> float:',
        '    try:',
        '        return float(s)',
        '    except ValueError:',
        '        return 0.0',
        '```',
        '---notes',
        '补全了 try/catch，改用 try/except。',
      ].join('\n'),
    };
    const panel = openPanel(secrets, PARTIAL_TS, 'python');
    const final = await waitForState(panel, (s) => s.source === 'ast+llm' && s.status === 'done');

    const partial = states(panel).find((s: any) => s.source === 'ast' && s.enhancing === true);
    assert.ok(partial, 'an intermediate enhancing state was posted');
    assert.match(partial.resultCode, /# TODO: 无法自动转换的 TS 代码（try\/catch）/);
    assert.match(partial.notes, /无法直接转换的部分/);

    assert.equal(final.resultCode, 'def parse(s: str) -> float:\n    try:\n        return float(s)\n    except ValueError:\n        return 0.0');
    assert.match(final.notes, /无法直接转换的部分/);
    assert.match(final.notes, /LLM 增强说明/);
    assert.match(final.notes, /补全了 try\/catch/);
    assert.equal(final.enhancing, undefined);

    assert.equal(requests.length, 1);
    const prompt = JSON.parse(requests[0]).messages[0].content as string;
    assert.match(prompt, /无法自动转换的部分/);
    assert.match(prompt, /当前确定性转换结果/);
    assert.match(prompt, /def parse/);
    assert.match(prompt, /try\/catch/);
  });

  it('keeps the deterministic partial result when the LLM enhancement fails', async () => {
    const secrets = mock.createSecretStorage();
    await configureOpenAi(secrets);
    reply = { status: 500 };
    const panel = openPanel(secrets, PARTIAL_TS, 'python');
    const final = await waitForState(panel, (s) => s.status === 'done' && s.enhancing === undefined && s.source === 'ast');
    assert.match(final.resultCode, /# TODO/);
    assert.match(final.notes, /LLM 增强失败/);
    assert.match(final.notes, /HTTP 500/);
    assert.equal(requests.length, 1);
  });

  it('shows the deterministic partial result with a note when LLM config is missing', async () => {
    const secrets = mock.createSecretStorage();
    mock.config['tsSnippetTranslator.llm.baseUrl'] = 'https://api.openai.com/v1';
    mock.config['tsSnippetTranslator.llm.model'] = 'test-model';
    const panel = openPanel(secrets, PARTIAL_TS, 'python');
    const final = await waitForState(panel, (s) => s.status === 'done' && s.source === 'ast');
    assert.match(final.resultCode, /# TODO/);
    assert.match(final.notes, /LLM 增强不可用/);
    assert.match(final.notes, /设置 API Key/);
    assert.equal(requests.length, 0);
  });

  it('returns an AST-complete Go result without any LLM configuration or network call', async () => {
    const secrets = mock.createSecretStorage();
    const panel = openPanel(secrets, 'function add(a: number, b: number): number {\n  return a + b;\n}', 'go');
    const final = await waitForState(panel, (s) => s.status === 'done');
    assert.equal(final.source, 'ast');
    assert.match(final.resultCode, /^package main\n/);
    assert.match(final.resultCode, /func add\(a int, b int\) int \{/);
    assert.equal(requests.length, 0, 'LLM was not called');
    assert.equal(panel.title, 'TS → Go');
  });

  it('returns an AST-complete Rust result without any LLM configuration or network call', async () => {
    const secrets = mock.createSecretStorage();
    const panel = openPanel(secrets, 'function add(a: number, b: number): number {\n  return a + b;\n}', 'rust');
    const final = await waitForState(panel, (s) => s.status === 'done');
    assert.equal(final.source, 'ast');
    assert.match(final.resultCode, /^fn add\(a: f64, b: f64\) -> f64 \{/);
    assert.equal(requests.length, 0, 'LLM was not called');
    assert.equal(panel.title, 'TS → Rust');
  });

  it('falls back to the LLM with the full prompt when no Rust statement can be translated', async () => {
    const secrets = mock.createSecretStorage();
    await configureOpenAi(secrets);
    reply = { content: '---result-code\n```rust\nstruct Foo {}\n```\n---notes\n结构体映射说明' };
    const panel = openPanel(secrets, 'class Foo {\n  bar(): number { return 1; }\n}', 'rust');
    const final = await waitForState(panel, (s) => s.status === 'done');
    assert.equal(final.source, 'llm');
    assert.equal(final.resultCode, 'struct Foo {}');
    assert.equal(final.notes, '结构体映射说明');
    assert.equal(requests.length, 1);
    const prompt = JSON.parse(requests[0]).messages[0].content as string;
    assert.match(prompt, /翻译成【Rust】等价代码/);
  });

  it('falls back to the LLM with the full prompt when no Python statement can be translated', async () => {
    const secrets = mock.createSecretStorage();
    await configureOpenAi(secrets);
    reply = { content: '---result-code\n```python\nclass Foo:\n    pass\n```\n---notes\n类映射说明' };
    const panel = openPanel(secrets, 'class Foo {\n  bar(): number { return 1; }\n}', 'python');
    const final = await waitForState(panel, (s) => s.status === 'done');
    assert.equal(final.source, 'llm');
    assert.equal(final.resultCode, 'class Foo:\n    pass');
    const prompt = JSON.parse(requests[0]).messages[0].content as string;
    assert.match(prompt, /翻译成【Python】等价代码/);
  });

  it('reports a configuration error when no AST result exists and the LLM cannot be used', async () => {
    const secrets = mock.createSecretStorage();
    mock.config['tsSnippetTranslator.llm.baseUrl'] = 'https://api.openai.com/v1';
    mock.config['tsSnippetTranslator.llm.model'] = 'test-model';
    const panel = openPanel(secrets, 'class Foo {\n  bar(): number { return 1; }\n}', 'python');
    const final = await waitForState(panel, (s) => s.status === 'error');
    assert.match(final.errorMessage, /设置 API Key/);
    assert.equal(requests.length, 0);
  });
});
