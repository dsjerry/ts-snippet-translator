# 贡献指南

感谢你愿意改进 TS Snippet Translator。

## 开发环境

- Node.js 22 或更高版本
- VS Code 1.146 或更高版本

```bash
npm ci
npm run typecheck   # 类型检查
npm test            # 单元测试
npm run build       # 构建 dist/
```

在 VS Code 中打开项目后按 `F5` 即可启动 Extension Development Host 调试，详见 [README](README.md#本地调试)。

## 提交 Pull Request

1. Fork 本仓库，并基于 `main` 创建功能分支。
2. 为新增或修改的逻辑补充测试。纯函数优先放在 `src/` 中便于测试，`vscode` 相关逻辑通过 `test/helpers/vscode-mock.cjs` 模拟。
3. 提交前确保 `npm run typecheck`、`npm test`、`npm run build` 全部通过。
4. 如果改动影响用户可见的行为，请同时更新 `README.md` 与 `CHANGELOG.md` 的 `Unreleased` 部分。
5. 在 PR 描述中说明动机与验证方式，UI 改动请附截图。

## 代码风格

- 遵循现有代码的命名与结构，保持改动聚焦。
- 不要提交密钥、令牌或个人配置。API Key 相关逻辑必须走 SecretStorage。
- 注释只用于解释非显而易见的原因。

## 报告问题

- 普通缺陷与功能建议：请使用 Issue 模板提交。
- 安全问题：请不要公开提交 Issue，参见 [SECURITY.md](SECURITY.md)。
