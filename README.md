# TS Snippet Translator

面向开发者的 TypeScript 小段代码跨语言对照工具。选中一段 TypeScript（函数、类型、工具片段），一键转换为 **Go / Rust / Python** 等价代码，并给出语法差异、类型系统、异步、异常等方面的说明。

定位是 **语法对比、学习、快速迁移小段逻辑**，不是全项目迁移工具。

> AI 转换结果，请人工校验。插件不保证转换结果可直接运行。

## 功能

- 命令 `TS Snippet Translator: Translate Snippet`，可从命令面板调用，也可在 TypeScript 编辑器中选中代码后右键选择 **Translate Snippet**。
- 先选中代码，再通过快速选择框选择目标语言（Go / Rust / Python）。
- 打开双栏对照面板：
  - 左栏：原始选中的 TypeScript（只读，语法高亮）。
  - 右栏：转换后的目标语言代码（语法高亮，可一键复制）。
  - 下方：差异说明、风险点、不兼容提醒（支持加粗与行内代码的只读文本区域）。
- 面板内可直接切换目标语言重新转换，支持同步滚动、重试。
- 「保存为 Markdown」：导出对照记录，包含原始 TypeScript、转换结果、差异说明及 AI 校验提示。
- 界面颜色跟随 VS Code 当前主题（深色 / 浅色 / 高对比度）；代码高亮配色按主题类型取 Dark+ / Light+ 默认值。
- 只处理选中的片段，不读取整个文件，不扫描工程。

## 配置 LLM

插件支持两种 LLM 来源，通过 `tsSnippetTranslator.llm.provider` 切换：

| 来源 | 说明 |
| --- | --- |
| `openai`（默认） | 任意 OpenAI 兼容的 Chat Completions 接口，需填写 baseUrl、apiKey、model |
| `copilot` | 使用 VS Code 内置的 GitHub Copilot 语言模型，无需 API Key |

所有凭证都需要你自己填写（API Key 通过命令保存到安全存储），插件不内置任何密钥。

| 设置项 | 说明 | 默认值 |
| --- | --- | --- |
| `tsSnippetTranslator.llm.provider` | LLM 来源：`openai` 或 `copilot` | `openai` |
| `tsSnippetTranslator.llm.baseUrl` | 接口地址（仅 openai），例如 `https://api.openai.com/v1` | `https://api.openai.com/v1` |
| 设置 API Key 命令 | 接口密钥（仅 openai），保存在 VS Code 安全存储中，不写入 settings.json | 未设置 |
| `tsSnippetTranslator.llm.model` | 模型名称（仅 openai），需与接口匹配；可在侧边栏修改 | 空 |
| `tsSnippetTranslator.llm.copilotModel` | Copilot 模型（按 family 指定，仅 copilot）；可在侧边栏从列表中选择，留空则自动使用第一个可用模型 | 空 |
| `tsSnippetTranslator.llm.promptTemplate` | 提示词模板，支持 `{targetLang}` 与 `{code}` 占位符 | 内置模板 |

打开设置：`Cmd/Ctrl + ,`，搜索 `tsSnippetTranslator.llm`，或直接编辑用户级 `settings.json`。

### 使用 OpenAI 兼容接口（默认）

1. 在设置中填写 `baseUrl` 和 `model`。示例（以服务商文档为准）：

   ```json
   {
     "tsSnippetTranslator.llm.provider": "openai",
     "tsSnippetTranslator.llm.baseUrl": "https://api.openai.com/v1",
     "tsSnippetTranslator.llm.model": "your-model-name"
   }
   ```

   使用其他 OpenAI 兼容服务时，只需替换 `baseUrl` 和 `model`。本地 Ollama 等服务通常不校验密钥，但仍需设置一个非空值。
2. 执行命令 `TS Snippet Translator: 设置 API Key`（或在侧边栏点击「设置 API Key」），在输入框中粘贴密钥。密钥保存在 VS Code 安全存储中，不会写入 `settings.json`。
3. 选中一段 TypeScript，执行 `Translate Snippet`。若配置缺失，插件会弹出提示，并提供对应的修复按钮（「设置 API Key」或「打开设置」）。

如果之前把 `apiKey` 写在了 `settings.json` 里，插件启动时会自动把它迁移到安全存储，并清除设置中的明文。也可以随时执行 `TS Snippet Translator: 清除 API Key` 删除已保存的密钥。

### 使用 GitHub Copilot

1. 安装并登录 GitHub Copilot 扩展，确认你的账号有 Copilot 订阅。
2. 设置 `"tsSnippetTranslator.llm.provider": "copilot"`，无需填写 baseUrl、apiKey、model。
3. 首次转换时，VS Code 会弹出对话框询问是否允许本扩展使用 Copilot 模型，选择允许即可。
4. 插件会使用 VS Code 提供的第一个可用 Copilot 模型，可用模型取决于你的 Copilot 计划。

插件通过 VS Code 官方的 Language Model API 调用模型，不读取、也不保存 Copilot 的凭证。Copilot 模式的调用计入你自己的 Copilot 额度。

#### Copilot 常见问题

- **未找到可用的 Copilot 模型**：确认 Copilot 扩展已安装、已登录，且账号有订阅。
- **未授权使用 Copilot 模型**：说明授权对话框被拒绝或未回应。重新触发转换会再次弹出；如果没有弹出，请检查 VS Code 中 Copilot 相关的授权设置。

### 提示词模板

- 留空则使用内置模板。
- 模板中的 `{targetLang}` 会替换为目标语言名称（Go / Rust / Python）。
- 模板中的 `{code}` 会替换为选中的 TypeScript 代码；若模板未包含 `{code}`，代码会自动追加在末尾。
- 插件要求模型按以下三段格式输出，解析依赖这些分隔符，自定义模板时请保留：

  ```
  ---ts-original
  ---result-code
  ---notes
  ```

### 安全注意

- API Key 保存在 VS Code 的 SecretStorage 中（macOS 钥匙串、Windows 凭据管理器、Linux 的 libsecret 等），不会出现在任何 `settings.json` 里。
- 插件不会打印或上报密钥；错误提示只包含 HTTP 状态码和接口返回的截断内容。

## 使用

1. 在编辑器中选中一段 TypeScript 代码。
2. 通过以下任一方式触发：
   - 活动栏：点击左侧活动栏的 **TS Snippet Translator** 图标，展开「转换」侧边栏。侧边栏会显示当前选区预览、目标语言选择、模型配置和 **转换** 按钮；点击后在编辑区打开双栏对照面板。目标语言会被记住，下次打开时自动选中。
   - 状态栏：右下角常驻的配置摘要（例如 `TS → Go · OpenAI 兼容 · gpt-4o-mini`），点击打开侧边栏。配置不完整时显示为警告样式，悬停可看到缺少什么。
   - 命令面板：`TS Snippet Translator: Translate Snippet`（会先弹出语言选择框）
   - 右键菜单：**Translate Snippet**（会先弹出语言选择框）
3. 选择目标语言：活动栏使用侧边栏里的语言选项；命令面板和右键菜单会弹出快速选择框。
4. 在打开的对照面板中查看结果，可以切换语言、复制代码或保存 Markdown。

错误处理：网络失败、HTTP 错误、超时、返回格式异常（缺少 `---result-code` 段）都会在面板中以错误横幅展示，格式异常时会附带 LLM 原始返回以便排查。

**超时**：OpenAI 兼容接口使用流式输出，结果会边生成边接收。超时是指"两次数据之间的最长间隔"（默认 300 秒，由 `tsSnippetTranslator.llm.timeoutSeconds` 设置），只要模型持续输出就不会超时。如果提示超时，可以把这个值调大（推理模型或本地模型首包较慢时尤其需要）。

## 本地调试

环境要求：Node.js 22 或更高版本（`@vscode/vsce` 的要求），以及 VS Code 1.146 或更高版本。

```bash
npm install
npm run build        # 构建 dist/extension.js 与 dist/webview.js
npm run typecheck    # 仅做类型检查
```

1. 用 VS Code 打开本项目目录。
2. 按 `F5`（或「运行和调试」中选择 **Run TS Snippet Translator**）。会先在后台启动 `npm: watch` 任务（esbuild 持续监听），然后打开一个 Extension Development Host 窗口。
3. 在新窗口中打开任意 `.ts` 文件，选中代码后执行命令进行调试。

**热更新**：修改 `src/` 或 `media/` 下的文件并保存后，esbuild 会自动重新构建，开发宿主窗口随之自动执行 `Reload Window`（300 毫秒防抖），扩展和面板都会以最新代码重新加载，无需手动重启。注意：自动重载会关闭已打开的对照面板，需要重新执行命令。

热更新只在 F5 启动的开发模式（`ExtensionMode.Development`）下生效，安装 vsix 后不会监听文件。若未自动刷新，可在开发宿主中手动执行 `Developer: Reload Window`。排查 webview 问题可使用 `Developer: Toggle Developer Tools` 查看控制台。

## 测试

```bash
npm test
```

测试使用 Node 内置的 `node:test`，由 `tsx` 直接运行 TypeScript。`test/helpers/vscode-mock.cjs` 模拟了 `vscode` 模块（配置、SecretStorage、`vscode.lm`、消息提示），让业务逻辑可以脱离 VS Code 运行。

覆盖范围：提示词拼装、三段输出解析、Markdown 导出、OpenAI 兼容客户端（本地 HTTP 服务）、Copilot 适配层、配置校验、API Key 存取与迁移、provider 分发。

尚未覆盖：Webview 界面的渲染与交互，以及在真实 VS Code 中运行的集成测试。

## 打包

```bash
npm run package
```

会在项目根目录生成 `ts-snippet-translator-<version>.vsix`。本地安装方式：

- 命令行：`code --install-extension ts-snippet-translator-0.1.0.vsix`
- 或在扩展面板右上角 `…` 菜单中选择 **Install from VSIX...**

打包产物只包含 `package.json`、`dist/`、`media/`、`README.md`、`CHANGELOG.md` 与 `LICENSE`，依赖已由 esbuild 打包进 `dist/`，不含 `node_modules`、源码与测试。

## 发布准备

已完成：MIT 许可证（`LICENSE`）、`repository` / `bugs` / `homepage` 元数据、`CHANGELOG.md`。

正式发布到 Marketplace 前还需要完成以下事项：

- [ ] 将 `package.json` 中的 `publisher` 改为你在 Visual Studio Marketplace 创建的发布者 ID（当前为占位值 `your-publisher-id`）。
- [ ] 准备 128×128 的 PNG 图标，在 `package.json` 中配置 `icon` 字段，并在 README 中补充截图。
- [ ] 申请 Azure DevOps Personal Access Token（Marketplace 的 Manage 权限），执行 `npx vsce login <publisher>`。
- [ ] 在 `CHANGELOG.md` 中确认版本号，并更新 `package.json` 的 `version`。
- [ ] 执行 `npm run package` 并在干净的 VS Code 中安装 vsix 验证，然后执行 `npx vsce publish`。
- [ ] 根据实际测试情况调整 `engines.vscode`（当前为 `^1.146.0`，与 `@types/vscode` 版本保持一致）。

## 参与贡献

欢迎提交 Issue 与 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

CI（`.github/workflows/ci.yml`）会在每次 push 与 PR 时执行类型检查、测试、构建与打包。

## 许可证

[MIT](LICENSE) © 2026 dsjerry

## 项目结构

```
.
├── .vscode/                 # F5 调试配置（launch.json）与构建任务（tasks.json）
├── media/webview.css        # 面板样式（全部使用 VS Code 主题变量）
├── src/
│   ├── extension.ts         # 扩展入口，注册命令
│   ├── dev/reloadOnChange.ts # 开发模式下监听 dist/media 变化并自动 Reload Window
│   ├── ui/
│   │   ├── controlsView.ts  # 活动栏「转换」侧边栏视图（转换、模型配置，写回设置）
│   │   ├── controlsHtml.ts  # 侧边栏 webview HTML（CSP + nonce）
│   │   ├── state.ts         # 上次选择的目标语言与界面刷新事件
│   │   ├── summary.ts       # 状态栏摘要文字（纯函数，便于测试）
│   │   ├── selection.ts     # 获取当前 TypeScript 选区
│   │   └── statusBar.ts     # 状态栏常驻配置摘要，点击打开侧边栏
│   ├── commands/translate.ts # 命令流程：取选区 → 校验配置 → 选择语言 → 打开面板
│   ├── config.ts            # 读取并校验 tsSnippetTranslator.llm.* 设置
│   ├── secrets.ts           # API Key 的 SecretStorage 存取、交互输入与旧设置迁移
│   ├── markdown.ts          # 生成对照记录 Markdown
│   ├── llm/
│   │   ├── prompt.ts        # 内置提示词模板与拼装
│   │   ├── client.ts        # OpenAI 兼容接口请求（SSE 流式、错误分类）
│   │   ├── idle.ts          # 空闲超时计时器（两次数据之间的间隔）
│   │   ├── parser.ts        # 解析 ---ts-original / ---result-code / ---notes 三段输出
│   │   ├── copilot.ts       # GitHub Copilot 适配（vscode.lm）
│   │   └── complete.ts      # 按 provider 分发到 openai 客户端或 Copilot
│   ├── panel/
│   │   ├── TranslatorPanel.ts  # 对照面板：状态管理、消息处理、复制与保存
│   │   └── html.ts          # webview HTML（CSP + nonce）
│   ├── shared/types.ts      # 目标语言列表、视图状态与 webview 消息协议
│   └── webview/
│       ├── main.ts          # 双栏对照面板前端脚本（渲染、高亮、同步滚动）
│       └── controls.ts      # 侧边栏前端脚本（选区预览、语言选择、转换按钮）
├── esbuild.mjs              # 构建脚本（扩展 + 两个 webview 入口）
├── test/                    # 单元测试与 vscode 模拟（npm test）
├── package.json             # 命令、菜单、配置项声明
└── tsconfig.json
```

## 已知限制

- 转换结果不保证语义等价或可直接编译运行，请结合差异说明人工校验。
- LLM 来源仅支持 OpenAI 兼容的 Chat Completions 接口，以及 VS Code 内置的 Copilot 模型（需要 Copilot 订阅，且模型由 Copilot 决定）。
- 面板使用 WebviewPanel 实现，而非 VS Code 的 Custom Editor API（后者需要绑定磁盘文件，不适合临时代码片段）。
- 语法高亮由内置的 highlight.js 完成，配色按主题类型取 Dark+ / Light+ 的默认值，与编辑器内的高亮（尤其是自定义主题）可能有差异。
