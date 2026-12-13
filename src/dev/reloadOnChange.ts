import * as vscode from 'vscode';

const WATCHED_GLOBS = ['dist/*.js', 'media/*.css'];
const DEBOUNCE_MS = 300;

export function reloadWindowOnChange(context: vscode.ExtensionContext): void {
  if (context.extensionMode !== vscode.ExtensionMode.Development) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const scheduleReload = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void vscode.commands.executeCommand('workbench.action.reloadWindow'), DEBOUNCE_MS);
  };

  for (const glob of WATCHED_GLOBS) {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(context.extensionUri, glob));
    watcher.onDidChange(scheduleReload, null, context.subscriptions);
    watcher.onDidCreate(scheduleReload, null, context.subscriptions);
    context.subscriptions.push(watcher);
  }
}
