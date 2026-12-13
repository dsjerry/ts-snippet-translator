import * as vscode from 'vscode';

export function activeTsSelection(): string | undefined {
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.languageId !== 'typescript' || editor.selection.isEmpty) return undefined;
  const code = editor.document.getText(editor.selection);
  return code.trim() ? code : undefined;
}
