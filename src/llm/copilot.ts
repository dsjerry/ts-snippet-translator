import * as vscode from 'vscode';
import { LlmError } from './client';
import { DEFAULT_IDLE_MS, idleTimer, idleTimeoutMessage } from './idle';

const ERROR_MESSAGES: Record<string, string> = {
  NoPermissions: '未授权使用 Copilot 模型，请在 VS Code 弹出的对话框中允许本扩展访问。',
  Blocked: '请求被 Copilot 拦截，请检查所选代码是否触发了内容策略。',
  NotFound: '所选 Copilot 模型不可用，请确认 GitHub Copilot 已正常登录。',
};

export interface CopilotModelOption {
  family: string;
  label: string;
}

export async function listCopilotModels(): Promise<CopilotModelOption[]> {
  const models = await vscode.lm.selectChatModels({ vendor: 'copilot' });
  const byFamily = new Map<string, CopilotModelOption>();
  for (const model of models) {
    if (!byFamily.has(model.family)) byFamily.set(model.family, { family: model.family, label: model.name || model.family });
  }
  return [...byFamily.values()];
}

export async function requestCopilotCompletion(
  prompt: string,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_IDLE_MS,
  family = '',
): Promise<string> {
  const [model] = await vscode.lm.selectChatModels(family ? { vendor: 'copilot', family } : { vendor: 'copilot' });
  if (!model) {
    throw new LlmError(
      family
        ? `所选 Copilot 模型「${family}」不可用，请在侧边栏重新选择。`
        : '未找到可用的 Copilot 模型，请确认已安装并登录 GitHub Copilot。',
    );
  }

  const cancellation = new vscode.CancellationTokenSource();
  let interrupt!: (err: Error) => void;
  const interrupted = new Promise<never>((_, reject) => (interrupt = reject));
  interrupted.catch(() => undefined);
  const idle = idleTimer(timeoutMs, () => {
    cancellation.cancel();
    interrupt(new Error('idle timeout'));
  });
  signal?.addEventListener(
    'abort',
    () => {
      cancellation.cancel();
      interrupt(new Error('aborted'));
    },
    { once: true },
  );

  try {
    idle.touch();
    const request = Promise.resolve(model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, cancellation.token));
    request.catch(() => undefined);
    const response = await Promise.race([request, interrupted]);

    let text = '';
    const reading = (async () => {
      for await (const chunk of response.text) {
        idle.touch();
        text += chunk;
      }
    })();
    reading.catch(() => undefined);
    await Promise.race([reading, interrupted]);

    if (!text.trim()) throw new LlmError('返回格式异常：Copilot 返回内容为空。');
    return text;
  } catch (err) {
    if (signal?.aborted) throw err;
    if (idle.fired) throw new LlmError(idleTimeoutMessage(timeoutMs));
    if (err instanceof LlmError) throw err;
    if (err instanceof vscode.LanguageModelError) {
      throw new LlmError(ERROR_MESSAGES[err.code] ?? `Copilot 请求失败：${err.message}`);
    }
    throw new LlmError(`Copilot 请求失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    idle.stop();
    cancellation.dispose();
  }
}
