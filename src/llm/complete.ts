import type { Settings } from '../config';
import { requestCompletion } from './client';
import { requestCopilotCompletion } from './copilot';

export function complete(settings: Settings, prompt: string, signal?: AbortSignal): Promise<string> {
  return settings.provider === 'copilot'
    ? requestCopilotCompletion(prompt, signal, settings.timeoutMs, settings.copilotModel)
    : requestCompletion(settings, prompt, signal);
}
