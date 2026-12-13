import hljs from 'highlight.js/lib/core';
import typescript from 'highlight.js/lib/languages/typescript';
import type { ControlsState, FromControlsMessage, ProviderId, TargetLangId, ToControlsMessage } from '../shared/types';

hljs.registerLanguage('typescript', typescript);

declare function acquireVsCodeApi(): { postMessage(message: FromControlsMessage): void };
const vscode = acquireVsCodeApi();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  empty: $('empty'),
  previewWrap: $('previewWrap'),
  preview: $('preview'),
  meta: $('meta'),
  target: $<HTMLSelectElement>('target'),
  translate: $<HTMLButtonElement>('translate'),
  provider: $<HTMLSelectElement>('provider'),
  openaiFields: $('openaiFields'),
  baseUrl: $<HTMLInputElement>('baseUrl'),
  model: $<HTMLInputElement>('model'),
  setKey: $<HTMLButtonElement>('setKey'),
  copilotFields: $('copilotFields'),
  copilotModel: $<HTMLSelectElement>('copilotModel'),
  copilotHint: $('copilotHint'),
  config: $('config'),
  configText: $('configText'),
  openSettings: $<HTMLButtonElement>('openSettings'),
};

let lastModelKey = '';

function fillCopilotModels(state: ControlsState) {
  const key = JSON.stringify(state.copilotModels) + '|' + state.copilotModel;
  if (key === lastModelKey) return;
  lastModelKey = key;
  const options: { value: string; label: string }[] = [{ value: '', label: '自动（第一个可用模型）' }];
  for (const model of state.copilotModels) options.push({ value: model.family, label: `${model.label} (${model.family})` });
  if (state.copilotModel && !state.copilotModels.some((m) => m.family === state.copilotModel)) {
    options.push({ value: state.copilotModel, label: `${state.copilotModel}（当前不可用）` });
  }
  els.copilotModel.replaceChildren(...options.map((o) => new Option(o.label, o.value)));
  els.copilotModel.value = state.copilotModel;
}

function render(state: ControlsState) {
  const selection = state.selection ?? '';
  const hasSelection = selection.length > 0;
  els.empty.hidden = hasSelection;
  els.previewWrap.hidden = !hasSelection;
  if (hasSelection) {
    els.preview.innerHTML = hljs.highlight(selection, { language: 'typescript', ignoreIllegals: true }).value;
    els.meta.textContent = `${selection.split('\n').length} 行`;
  } else {
    els.preview.innerHTML = '';
  }
  els.meta.hidden = !hasSelection;
  els.target.value = state.targetLang;
  els.translate.disabled = !hasSelection;

  els.provider.value = state.provider;
  const isCopilot = state.provider === 'copilot';
  els.openaiFields.hidden = isCopilot;
  els.copilotFields.hidden = !isCopilot;
  if (document.activeElement !== els.baseUrl) els.baseUrl.value = state.baseUrl;
  if (document.activeElement !== els.model) els.model.value = state.model;
  fillCopilotModels(state);
  els.copilotHint.hidden = !isCopilot || state.copilotModels.length > 0;
  els.copilotHint.textContent = '未检测到 Copilot 模型。请确认已安装并登录 GitHub Copilot。';

  els.config.hidden = !state.configProblem;
  els.configText.textContent = state.configProblem ?? '';
  els.openSettings.hidden = !state.configProblem;
  els.openSettings.textContent = state.configFix === 'apiKey' ? '设置 API Key' : '打开设置';
}

els.target.addEventListener('change', () => {
  vscode.postMessage({ type: 'setTarget', targetLang: els.target.value as TargetLangId });
});
els.translate.addEventListener('click', () => {
  vscode.postMessage({ type: 'translate', targetLang: els.target.value as TargetLangId });
});
els.provider.addEventListener('change', () => {
  vscode.postMessage({ type: 'setProvider', provider: els.provider.value as ProviderId });
});
els.baseUrl.addEventListener('change', () => vscode.postMessage({ type: 'setBaseUrl', baseUrl: els.baseUrl.value }));
els.model.addEventListener('change', () => vscode.postMessage({ type: 'setModel', model: els.model.value }));
els.setKey.addEventListener('click', () => vscode.postMessage({ type: 'setApiKey' }));
els.copilotModel.addEventListener('change', () => {
  vscode.postMessage({ type: 'setCopilotModel', family: els.copilotModel.value });
});
els.openSettings.addEventListener('click', () => vscode.postMessage({ type: 'fixConfig' }));

window.addEventListener('message', (event: MessageEvent<ToControlsMessage>) => {
  if (event.data.type === 'state') render(event.data.state);
});

vscode.postMessage({ type: 'ready' });
