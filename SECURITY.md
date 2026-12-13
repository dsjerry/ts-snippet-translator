# 安全策略

## 支持的版本

| 版本 | 是否支持 |
| --- | --- |
| 0.1.x | 是 |

## 报告漏洞

如果你发现了安全问题（例如密钥泄露、请求数据被意外发送到第三方、webview 注入等），请**不要**在公开 Issue 中披露。

请通过 GitHub 的 **Security → Report a vulnerability** 私下提交报告。我们会尽快确认，并在修复发布后公开致谢（如你希望）。

报告中请尽量包含：

- 受影响的版本与 VS Code 版本
- 复现步骤或概念验证
- 影响范围的评估

## 本插件的安全设计

- API Key 保存在 VS Code SecretStorage 中，不写入 `settings.json`，也不会出现在日志与错误提示中。
- 只会把你选中的代码发送给你配置的 LLM 来源（OpenAI 兼容接口或 GitHub Copilot）。
- webview 使用严格的内容安全策略（CSP）与 nonce。
