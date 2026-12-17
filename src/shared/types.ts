export const TARGET_LANGUAGES = [
  { id: 'go', label: 'Go', highlight: 'go', fence: 'go' },
  { id: 'rust', label: 'Rust', highlight: 'rust', fence: 'rust' },
  { id: 'python', label: 'Python', highlight: 'python', fence: 'python' },
] as const;

export type TargetLangId = (typeof TARGET_LANGUAGES)[number]['id'];

export const getTarget = (id: TargetLangId) => TARGET_LANGUAGES.find((t) => t.id === id)!;

export type TranslationSource = 'ast' | 'llm' | 'ast+llm';

export const SOURCE_LABELS: Record<TranslationSource, string> = {
  ast: 'AST 确定性转换',
  llm: 'LLM 转换',
  'ast+llm': 'AST + LLM 增强',
};

export interface ViewState {
  originalCode: string;
  targetLang: TargetLangId;
  status: 'loading' | 'done' | 'error';
  resultCode?: string;
  notes?: string;
  errorMessage?: string;
  rawOutput?: string;
  source?: TranslationSource;
  enhancing?: boolean;
}

export type ToWebviewMessage = { type: 'state'; state: ViewState };

export type FromWebviewMessage =
  | { type: 'ready' }
  | { type: 'translate'; targetLang: TargetLangId }
  | { type: 'copy' }
  | { type: 'save' };

export type ProviderId = 'openai' | 'copilot';

export interface ControlsState {
  selection?: string;
  targetLang: TargetLangId;
  provider: ProviderId;
  baseUrl: string;
  model: string;
  copilotModel: string;
  copilotModels: { family: string; label: string }[];
  configProblem?: string;
  configFix?: 'apiKey' | 'settings';
}

export type ToControlsMessage = { type: 'state'; state: ControlsState };

export type FromControlsMessage =
  | { type: 'ready' }
  | { type: 'setTarget'; targetLang: TargetLangId }
  | { type: 'translate'; targetLang: TargetLangId }
  | { type: 'fixConfig' }
  | { type: 'setApiKey' }
  | { type: 'setProvider'; provider: ProviderId }
  | { type: 'setBaseUrl'; baseUrl: string }
  | { type: 'setModel'; model: string }
  | { type: 'setCopilotModel'; family: string };
