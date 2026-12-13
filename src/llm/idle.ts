export const DEFAULT_IDLE_MS = 300_000;

export function idleTimer(ms: number, onIdle: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fired = false;
  let stopped = false;
  return {
    get fired() {
      return fired;
    },
    touch() {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        fired = true;
        onIdle();
      }, ms);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

export function idleTimeoutMessage(ms: number): string {
  return `请求超时：超过 ${Math.round(ms / 1000)} 秒没有收到模型响应。可在设置中调大 tsSnippetTranslator.llm.timeoutSeconds。`;
}
