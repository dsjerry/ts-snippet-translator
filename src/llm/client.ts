import { DEFAULT_IDLE_MS, idleTimer, idleTimeoutMessage } from './idle';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

export class LlmError extends Error {
  constructor(message: string, readonly raw?: string) {
    super(message);
    this.name = 'LlmError';
  }
}

function chatCompletionsUrl(baseUrl: string): string {
  const url = baseUrl.trim().replace(/\/+$/, '');
  return url.endsWith('/chat/completions') ? url : `${url}/chat/completions`;
}

async function readEventStream(body: ReadableStream<Uint8Array>, touch: () => void): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let raw = '';
  let buffer = '';
  let content = '';
  let finished = false;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice('data:'.length).trim();
    if (payload === '[DONE]') {
      finished = true;
      return;
    }
    let chunk: { choices?: { delta?: { content?: unknown } }[] };
    try {
      chunk = JSON.parse(payload);
    } catch {
      throw new LlmError('返回格式异常：流式数据不是合法的 JSON', raw);
    }
    const piece = chunk.choices?.[0]?.delta?.content;
    if (typeof piece === 'string') content += piece;
  };

  while (!finished) {
    const { done, value } = await reader.read();
    touch();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    raw += text;
    buffer += text;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    lines.forEach(handleLine);
  }
  if (finished) await reader.cancel().catch(() => undefined);
  else {
    buffer += decoder.decode();
    buffer.split('\n').forEach(handleLine);
  }

  if (!content.trim()) throw new LlmError('返回格式异常：流式响应中没有内容', raw);
  return content;
}

async function readJson(res: Response): Promise<string> {
  const text = await res.text();
  let data: { choices?: { message?: { content?: unknown } }[] };
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmError('返回格式异常：响应不是合法的 JSON', text);
  }
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new LlmError('返回格式异常：缺少 choices[0].message.content', text);
  }
  return content;
}

export async function requestCompletion(config: LlmConfig, prompt: string, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const idleMs = config.timeoutMs ?? DEFAULT_IDLE_MS;
  const idle = idleTimer(idleMs, () => controller.abort());
  signal?.addEventListener('abort', () => controller.abort(), { once: true });

  try {
    idle.touch();
    const res = await fetch(chatCompletionsUrl(config.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: prompt }], temperature: 0.2, stream: true }),
      signal: controller.signal,
    });
    idle.touch();

    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new LlmError(`接口返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
    }
    const isStream = res.headers.get('content-type')?.includes('text/event-stream') && res.body;
    return isStream ? await readEventStream(res.body, () => idle.touch()) : await readJson(res);
  } catch (err) {
    if (err instanceof LlmError || signal?.aborted) throw err;
    if (idle.fired) throw new LlmError(idleTimeoutMessage(idleMs));
    throw new LlmError(`网络请求失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    idle.stop();
  }
}
