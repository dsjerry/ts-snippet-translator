import * as vscode from 'vscode';
import { TARGET_LANGUAGES, type TargetLangId } from '../shared/types';

const LAST_TARGET_KEY = 'tsSnippetTranslator.lastTargetLang';

export const onDidChangeUi = new vscode.EventEmitter<void>();

export function getLastTarget(context: vscode.ExtensionContext): TargetLangId {
  const saved = context.globalState.get<TargetLangId>(LAST_TARGET_KEY);
  return TARGET_LANGUAGES.find((t) => t.id === saved)?.id ?? TARGET_LANGUAGES[0].id;
}

export async function setLastTarget(context: vscode.ExtensionContext, targetLang: TargetLangId): Promise<void> {
  await context.globalState.update(LAST_TARGET_KEY, targetLang);
  onDidChangeUi.fire();
}
