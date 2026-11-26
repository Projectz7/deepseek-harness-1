# @deepseek-ai/dsh-client-ui-fabrica

[English](README.md) | 中文

Fábrica 部件：右缘侧标签页加浮动面板，读取 Fábrica IA 工作区状态。一个 `shell.overlay` 注册（ui-layout 声明该 slot；标签页与任何其他 overlay 占位者并列组合），基于 `inject: ['slots', 'locale']`，状态保存在组件局部 state 中——重挂载后不留任何状态。面板回答当前周期（计划进度与下一步）、运行状态摘录、今日已完成的步骤、最新的报告与日志行、所附会话的 token 总量，以及密钥 rotator 健康状态。

摘要是单个 `GET /api/fabrica?workspaceId=<recent>&sessionId=<current>`，由 Host apiproxy 回答：折叠工作区根下的四个固定 `FABRICA-*.md` 文件，在会话附上时搭载该会话的 `tokenUsage` 投影，并以两秒超时探测 rotator 的只读 `/health` 端点。部件在打开和点击 "Atualizar" 时拉取；每个在途请求由一个 AbortController 拥有，关闭或卸载时由清理逻辑丢弃。组合关系由[工厂模式 Agent Note](../../../.agents/notes/implemented/feature/2026-10-13-factory-mode-fabrica-preset.zh.md) 拥有。

## 模型体验

### 模型所见

无：该部件是对工作区文件与健康探测的只读展示；此处不产生任何会话事件、提示片段或模型可见输入。

### Token 影响

零个额外 API 轮次；摘要的 token 行报告的是所附会话自身的用量，而不是新增请求。

### KV 缓存影响

无；本包既不组装也不更改任何 provider 请求。

## 已知限制与延后工作

- 摘要只读取四个固定的 `FABRICA-PLANO/ESTADO/DIARIO/RELATORIO.md` 文件；其他工厂工件不会进入面板。
- Token 总量只在会话已附上且其 token-meter 投影存在时显示；否则 token 区域显示 "Sem dados."。
- 摘要只在打开和手动刷新时拉取——没有轮询，长周期运行需要点击重新读取。
- rotator 行报告 Host 自身探测的结论；拒绝、超时或缺失都以 Host 折叠后的原因字符串呈现，不再区分具体成因。
- 产品文案是 pt-BR，按工厂模式指示同时载于两个 locale 映射；不翻译其他语言。
