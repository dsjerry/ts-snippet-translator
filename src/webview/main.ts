import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import python from 'highlight.js/lib/languages/python';
import {
  getTarget,
  SOURCE_LABELS,
  type FromWebviewMessage,
  type TargetLangId,
  type ToWebviewMessage,
  type ViewState,
} from '../shared/types';

hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('go', go);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('python', python);

declare function acquireVsCodeApi(): { postMessage(message: FromWebviewMessage): void };
const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  target: $<HTMLSelectElement>('target'),
  sync: $<HTMLInputElement>('sync'),
  copy: $<HTMLButtonElement>('copy'),
  save: $<HTMLButtonElement>('save'),
  error: $('error'),
  errorText: $('errorText'),
  retry: $<HTMLButtonElement>('retry'),
  leftScroll: $('leftScroll'),
  rightScroll: $('rightScroll'),
  original: $('original'),
  result: $('result'),
  targetName: $('targetName'),
  sourceBadge: $('sourceBadge'),
  disclaimer: $('disclaimer'),
  loading: $('loading'),
  hint: $('hint'),
  notes: $('notes'),
  rawWrap: $('rawWrap'),
  raw: $('raw'),
};

let current: ViewState | undefined;

function highlight(code: string, language: string): string {
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function formatNotes(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

function render(state: ViewState) {
  current = state;
  const target = getTarget(state.targetLang);
  const failed = state.status === 'error';
  const resultCode = state.resultCode ?? '';
  const hasCode = resultCode.trim().length > 0;

  els.target.value = state.targetLang;
  els.targetName.textContent = target.label;
  if (state.source) {
    els.sourceBadge.hidden = false;
    els.sourceBadge.textContent = state.enhancing ? 'AST 转换 · LLM 补全中…' : SOURCE_LABELS[state.source];
  } else {
    els.sourceBadge.hidden = true;
    els.sourceBadge.textContent = '';
  }
  els.disclaimer.textContent =
    state.source === 'ast'
      ? '自动转换结果（AST 确定性转换），请人工校验。不保证可直接运行。'
      : 'AI 转换结果，请人工校验。不保证可直接运行。';
  els.original.innerHTML = highlight(state.originalCode, 'typescript');
  els.result.innerHTML = hasCode ? highlight(resultCode, target.highlight) : '';
  els.loading.hidden = state.status !== 'loading';
  els.hint.hidden = state.status !== 'done' || hasCode;
  els.notes.innerHTML = formatNotes(state.notes?.trim() ?? '');
  els.error.hidden = !failed;
  els.errorText.textContent = state.errorMessage ?? '';
  els.rawWrap.hidden = !state.rawOutput;
  els.raw.textContent = state.rawOutput ?? '';
  els.copy.disabled = !hasCode;
  els.save.disabled = state.status !== 'done';
}

function translate(targetLang: TargetLangId) {
  vscode.postMessage({ type: 'translate', targetLang });
}

els.target.addEventListener('change', () => translate(els.target.value as TargetLangId));
els.retry.addEventListener('click', () => current && translate(current.targetLang));
els.copy.addEventListener('click', () => vscode.postMessage({ type: 'copy' }));
els.save.addEventListener('click', () => vscode.postMessage({ type: 'save' }));

let scrollLock: HTMLElement | null = null;

function mirrorScroll(from: HTMLElement, to: HTMLElement) {
  if (!els.sync.checked) return;
  if (scrollLock === from) {
    scrollLock = null;
    return;
  }
  const fromRange = from.scrollHeight - from.clientHeight;
  const toRange = to.scrollHeight - to.clientHeight;
  const next = fromRange > 0 ? (from.scrollTop / fromRange) * toRange : 0;
  if (Math.abs(to.scrollTop - next) < 1) return;
  scrollLock = to;
  to.scrollTop = next;
}

els.leftScroll.addEventListener('scroll', () => mirrorScroll(els.leftScroll, els.rightScroll));
els.rightScroll.addEventListener('scroll', () => mirrorScroll(els.rightScroll, els.leftScroll));

window.addEventListener('message', (event: MessageEvent<ToWebviewMessage>) => {
  if (event.data.type === 'state') render(event.data.state);
});

vscode.postMessage({ type: 'ready' });
