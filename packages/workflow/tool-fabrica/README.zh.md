# @deepseek-ai/dsh-tool-fabrica

[English](README.md) | 中文

面向模型的 `fabrica` 工具运行固定的前台工作流，把一条一次性的最终目标指令循环推进到完成。它展示如何把专用编排策略实现为基于 [`ctx.workflowEngine`](../workflow/README.zh.md) 和 [`ctx.subagents`](../../subagent/subagent/README.zh.md) 的普通插件：不会向 `agent-loop` 添加工厂模式，同会话的[目标领域](../../goal/goal/README.zh.md)也保持独立。策略、`fabrica` 预设和暂缓事项由[工厂模式 Agent Note（agent 决策记录）](../../../.agents/notes/implemented/feature/2026-08-11-factory-mode-fabrica-preset.zh.md)负责。

## 契约

`fabrica({ directive, maxCycles? })` 会等待整个运行完成。部署配置中的 `maxCycles` 既是默认值，也是调用覆盖值的上限。每个工厂周期通过 `subagentProvider` 启动一个子 agent；该提供方必须存在、支持结构化输出，并报告 `inheritsParentContext: false`。已配置的提供方以 `WorkflowStartRequest.subagentProvider` 传递，使固定脚本无法检查或更改路由；解析后的周期上限作为 `WorkflowStartRequest.maxTotalAgents` 传递，使固定循环与引擎的子 agent 总数后备上限协同。

每个子 agent 只接收指令、当前周期号及上限、固定的工厂文件协议（工作区根目录下的 `FABRICA-PLANO.md`、`FABRICA-ESTADO.md`、`FABRICA-RELATORIO.md`）、跨工作区记忆指令，以及上一个结构化交接内容。worker 读取已持久化的计划与状态，只执行一个未完成的计划步骤，验证后标记 `[x]`，更新状态文件，并回答决定其报告的三个自我评估问题。工作区是本指令的长期记忆；不会把父级对话或先前 worker 会话作为初始内容。

除非部署禁用，每个 worker 还会在规划前读取跨工作区工厂记忆文件，并在周期产生了持久经验（owner 偏好、架构决策、成败教训）时追加一行带日期的巴西葡萄牙语记录；已有行永不删除。`memoryFile: ''` 禁用该指令；未设置时解析为 harness 主目录中的 `FABRICA-MEMORIA.md`；显式值必须是绝对路径。

报告包含 `status: continue | complete | needs-human | blocked`、非空摘要、证据、后续步骤、人工原因和阻塞文本。固定工作流内部及消费方边界都会校验特定状态的语义和序列化后的 `maxHandoffChars` 上限。needs-human 逃生通道在提示词中限定为三种情况——指令在关键决策点存在歧义、会改变目标的架构决策、或工作区之外的破坏性操作——而 schema 只要求非空的 `humanReason`。无效、缺失或过大的报告会使工作流失败，而不会被截断或误认为上限耗尽。

成功的终态工具结果为 `complete`、`needs-human`、`blocked` 或 `cycle-limited`，并包含最后一份有界报告和已启动的周期数量。规范包络为 `{ runId, agentsStarted, result }`；其渲染器会说明结果由循环或 worker 报告，而非独立认证。`maxResultChars` 只限制包含截断标记的渲染文本，不会改变规范值中经过校验的报告或跨周期交接内容。

普通子 agent 失败会产生错误，其中标明失败的周期；如果已有上一次成功交接，也会保留它；该周期不会重试。致命的提供方启动、传输、worker 或工作流失败仍是工作流错误。取消同样属于错误；局部输出绝不会视为成功。

## 生命周期与取消

调用方 agent 是每个全新 worker 的父级，因此会保留 cwd 和谱系，但不会复制其对话。`exec.signal` 进入工作流引擎，同时也桥接到 `run.cancel()`，以便不依赖具体实现。工具等待 `run.result` 并调用 `run.dispose()`，后一个调用位于 `finally` 中，因此取消的父级步骤会等到引擎完成有界终止且子 agent 完全停稳后才返回。

## 渲染意图

待处理调用使用 `generic` 卡片，标题为 `fabrica`；指令作为其 `rawInput`。结果继续使用 generic 卡片。两个呈现函数都只依赖工具参数和已结算的工具包络。

## 配置

| 键 | 默认值 | 含义 |
|---|---|---|
| `subagentProvider` | `spawn` | 每个周期使用的全新结构化输出提供方。 |
| `maxCycles` | `64` | 一次工厂运行的默认值和部署上限。 |
| `maxHandoffChars` | `16384` | 一份周期报告序列化后的最大字符数。 |
| `maxResultChars` | `16384` | 返回给父级的完整成功结果最大字符数。 |
| `memoryFile` | `$DSH_HOME/FABRICA-MEMORIA.md` | worker 读取并追加经验的跨工作区记忆文件；`''` 禁用；显式值必须为绝对路径。 |

插件应用时会规范化并校验所有配置值，也包括绕过 Loader schema 规范化而直接应用的情况。每次调用前都会立即解析提供方能力，因为提供方注册可能随插件生命周期和热模块替换（HMR）变化。

## 模型体验

### 系统提示词

#### 模型看到什么

该插件注册范围内的每个父级请求都会收到以下固定路由指引。

##### 工厂模式指引

```markdown
Use the fabrica tool when the direct human gives a one-time final-goal directive for the workspace and expects autonomous cycles to done, without per-step interaction. Each cycle starts a fresh worker that executes exactly one step of FABRICA-PLANO.md, verifies it, and updates FABRICA-ESTADO.md; FABRICA-RELATORIO.md concludes the run. Unless the deployment disables the factory memory, each worker also reads the cross-workspace memory file before planning and appends one dated line when the cycle produced a durable lesson. A worker may ask for human input only for an ambiguous directive at a critical point, an architecture decision that changes the objective, or a destructive action outside the workspace; anything else executes. Completion is the worker report backed by FABRICA-RELATORIO.md, not independent evaluation.
```

#### Token 开销

插件激活期间，每个请求承担少量固定的指引成本。

#### KV Cache 影响

插件作用域和指引文本不变时前缀稳定。激活或停用可能使该提示词段落的复用失效。

### 工具 schema

#### 模型看到什么

生成的 [`fabrica` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-fabrica) 暴露一个必填 `directive` 字符串和一个可选 `maxCycles` 数字。提供方选择、交接大小、报告 schema、工作流脚本和编排行为都由部署方拥有，不出现在调用 schema 中。

#### Token 开销

工具可见的每个请求承担少量固定的 schema 成本。

#### KV Cache 影响

定义和可见性不变时前缀稳定。

### 子请求与父级结果

#### 模型看到什么

每个 worker 只看到独立的固定周期提示词和结构化输出捕获契约；启用工厂记忆时，该提示词还会给出记忆文件路径与读取追加指令。父级只看到原始调用和一份终态结果，其中包含 worker 报告的状态、周期数量和格式化打印的最终报告；中间的 worker 消息、工具操作和交接内容都不会进入父级对话。worker 失败时则产生错误，其中标明周期号；首个周期之后还会附带最后一份成功交接。

#### Token 开销

每个周期为全新 worker 上下文付费。`maxHandoffChars` 限制跨周期状态，`maxResultChars` 独立限制返回父级的完整成功文本；worker 的操作仍留在父级上下文之外。

#### KV Cache 影响

每个全新 worker 拥有独立的请求缓存。父级结果附加在可复用请求前缀之后。

## 已知局限与暂缓事项

- **完成即 worker 自我声明** — `FABRICA-RELATORIO.md` 和最终报告由 worker 撰写；没有独立评估者判定指令是否真正达成。
- **三种 needs-human 情况靠提示词而非 schema 强制** — schema 只要求非空的 `humanReason`；worker 返回理由超出三种情况的 needs-human 属于提示词合规失败，由循环呈现，schema 不会拒绝。
- **仅前台运行** — 没有 job id、后台收集、调度器或时钟启动策略；`fabrica` 预设的自动通过与免审批 persona 只为保证周期不会卡在审批提示上。
- **一个周期等于一个全新 worker 执行一个计划步骤** — 没有周期内扇出、模型/提供方切换或多步骤批量；步骤粒度由计划文件而非循环决定。
- **普通 worker 失败对整次运行是终态** — 固定脚本会报告失败周期和最后一份成功交接，但不会重试；致命的工作流基础设施失败可能在返回该状态前结束。
- **工厂文件是工作区文件** — 协议信任 worker 的文件写入；除下一个周期的 worker 读取的内容外，没有完整性校验去验证 FABRICA-PLANO/ESTADO/RELATORIO 的内容。
