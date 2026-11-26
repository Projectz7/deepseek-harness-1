# @deepseek-ai/dsh-subagent-executor

[English](README.md) | 中文

后台委派任务所运行的模型选择：委派工具为其子任务解析的"执行大脑"，缺省时子任务继承其调用方 Agent 的路由。`SubagentExecutorConfig` 提供 `ctx.subagentExecutor`；`tool-subagent` 是消费者，按"显式按次路由 > 组装自带的 `agentOptions` > 本选择 > 继承"的优先级为每次委派解析一个覆盖。

插件配置为 `{ provider?, model? }` —— 缺省即"继承"。该组装项是 `subagent-executor` Settings 分节的底层；挂载的设置提供方在其上叠加用户选择，变更在下一次 `currentSelection()` 读取时可见。两半缺一读作未设置：`AgentOptions` 无法承载不完整的路由。

- `ctx.subagentExecutor.currentSelection()` 返回一份独立的 `{ provider, model }` 路由，未设置时返回 undefined（继承）。
- `ctx.subagentExecutor.saveSelection(selection)` 保存完整的用户选择。未挂载设置提供方时为空操作，组装项保持生效。
- `ctx.subagentExecutor.clearSelection()` 将用户分节清空，回落到组装项。

本服务不校验目录成员资格，也刻意不携带 `reasoningEffort`：`AgentOptions` 无法承载它，保存的 effort 会被静默丢弃 —— 执行方使用提供方按模型给出的默认值。

## 模型体验

间接生效：通过提供给被委派子任务的路由选择；子任务的请求组装与适配器持有面向模型的请求。

#### KV 缓存影响

修改执行方只影响之后发起的委派。运行中的子任务保持其创建时的路由，本服务不会使其已建立的前缀失效。

## 已知限制与延后工作

- 本服务持有全进程唯一的选择；按会话选择执行方仍由按次路由命名负责。
- 未挂载设置提供方时，`saveSelection()` 无法为后续委派保留选择。
