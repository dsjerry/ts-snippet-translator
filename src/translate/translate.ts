import type { TargetLangId } from '../shared/types';
import { formatDiagnostics } from './diagnostics';
import { emitGo } from './go';
import { emitPython } from './python';
import { emitRust } from './rust';
import { buildIr } from './tsToIr';

export interface AstTranslationResult {
  code: string;
  notes: string;
  gaps: string[];
  complete: boolean;
  hasCode: boolean;
}

export function astTranslate(tsCode: string, targetLang: TargetLangId): AstTranslationResult | null {
  if (targetLang !== 'python' && targetLang !== 'go' && targetLang !== 'rust') return null;
  const { module, diagnostics } = buildIr(tsCode);
  const hasCode = module.statements.some((stmt) => stmt.kind !== 'unsupported');
  let emitted = '';
  if (hasCode) {
    if (targetLang === 'python') emitted = emitPython(module, diagnostics);
    else if (targetLang === 'go') emitted = emitGo(module, diagnostics);
    else emitted = emitRust(module, diagnostics);
  }
  return {
    code: emitted,
    notes: formatDiagnostics(diagnostics.items),
    gaps: diagnostics.items
      .filter((d) => d.severity === 'error')
      .map((d) => `${d.line ? `第 ${d.line} 行：` : ''}${d.message}`),
    complete: !diagnostics.hasErrors,
    hasCode,
  };
}
