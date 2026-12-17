# Changelog

本项目的所有重要变更都记录在此文件中。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- AST 确定性转换（Python 先行）：用 TypeScript 编译器解析选区，经中间表示（IR）生成 Python 代码与规则化差异说明；无需 API Key 与网络。
- Go AST 生成器：生成 `package main` 文件（顶层语句放入 `func main()`）、按需导入标准库，支持类型/控制流/表达式与常用内建映射，并标注整数除法、指针可选类型、未支持语法等差异。
- Rust AST 生成器：生成单文件 `fn main()`，自动分析可变性并添加 `mut`，支持 `&str` / `String`、`&[T]` / `Vec<T>`、`Option<T>`、`format!`、`f64` 方法映射，并标注所有权、借用、未支持语法等差异。
- 结果卡片显示转换来源标签：AST 确定性转换 / AST + LLM 增强 / LLM 转换。
- 部分无法转换时先生成带 `# TODO` 标记的确定性结果，再调用 LLM 补全；LLM 不可用或失败时保留部分结果。
- 增强提示词 `buildEnhancePrompt` 与面板级编排测试。

### Changed

- LLM 定位调整为增强与兜底：AST 完整转换时不调用 LLM；Go / Rust 以及超出子集的代码仍由 LLM 处理。
- 面板免责声明与 Markdown 导出按转换来源区分，并记录转换方式。

## [0.1.0] - 2026-12-14

### Added

- 命令 `TS Snippet Translator: Translate Snippet`，支持命令面板、编辑器右键菜单、状态栏与活动栏侧边栏触发。
- 双栏对照面板：左侧原始 TypeScript（只读），右侧转换结果，下方为差异说明、风险点与不兼容提醒。
- 目标语言支持 Go、Rust、Python，可在面板内切换并重新转换。
- LLM 来源：OpenAI 兼容的 Chat Completions 接口，或 VS Code 内置的 GitHub Copilot 语言模型。
- 流式输出与可配置的空闲超时（`tsSnippetTranslator.llm.timeoutSeconds`）。
- API Key 保存在 VS Code 安全存储（SecretStorage）中，并自动迁移旧的 `settings.json` 明文配置。
- 侧边栏可直接修改 provider、接口地址、模型与 Copilot 模型，修改写回 VS Code 设置。
- 保存对照记录为 Markdown 文件，包含原始代码、转换结果与差异说明，并附带人工校验提示。
- 提示词模板可自定义（支持 `{targetLang}` 与 `{code}` 占位符）。
- 面板颜色跟随 VS Code 主题，代码高亮按深色 / 浅色主题取配色。
- 单元测试（`npm test`）与 GitHub Actions CI。

[Unreleased]: https://github.com/dsjerry/ts-snippet-translator/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/dsjerry/ts-snippet-translator/releases/tag/v0.1.0
