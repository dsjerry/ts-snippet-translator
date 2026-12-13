import * as vscode from 'vscode';
import { translateSnippet } from './commands/translate';
import { reloadWindowOnChange } from './dev/reloadOnChange';
import { clearApiKey, migrateLegacyApiKey, promptAndStoreApiKey } from './secrets';
import { registerControlsView } from './ui/controlsView';
import { registerStatusBar } from './ui/statusBar';

// 扩展入口：注册 ts-snippet-translator.translate 命令，以及状态栏按钮与活动栏侧边栏视图。
// 该命令同时用于命令面板和 TypeScript 编辑器的右键菜单（见 package.json 的 menus 配置）。
// 激活事件见 package.json 的 activationEvents（打开 TS 文件、执行命令或展开侧边栏视图）。
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('ts-snippet-translator.translate', () => translateSnippet(context)),
    vscode.commands.registerCommand('ts-snippet-translator.setApiKey', () => promptAndStoreApiKey(context.secrets)),
    vscode.commands.registerCommand('ts-snippet-translator.clearApiKey', () => clearApiKey(context.secrets)),
  );
  registerStatusBar(context);
  registerControlsView(context);
  reloadWindowOnChange(context);
  void migrateLegacyApiKey(context.secrets);
}
