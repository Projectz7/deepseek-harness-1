# @deepseek-ai/dsh-jarvis-fabrica

[English](README.md) | 中文

`dsh` 的附加 Fábrica IA 周期状态：贡献一条 `systemPrompt.context`，并通过 `GET /api/jarvis/fabrica?sessionId=...` 提供同一状态。只读取会话工作区下固定的四个 `FABRICA-*.md` 文件，每个缺失文件独立降级。

## 已知限制与待办

- 该端点只读；启动或推进周期仍由 agent 完成。
