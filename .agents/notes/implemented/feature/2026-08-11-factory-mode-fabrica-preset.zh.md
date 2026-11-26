# Agent Note: 工厂模式 fabrica 工具与预设

Status: implemented

[English](2026-08-11-factory-mode-fabrica-preset.md) | 中文

## 问题

本 harness 为「一个 agent 在同一会话中延续持久目标」提供同会话目标，为「显式要求全新 agent 迭代一个不可变目标」提供 Ralph，为「模型自行编写的扇出编排」提供通用 workflow 工具。它们都不匹配直接用户用一次性最终目标指令提出的工厂模式：agent 必须评估目标状态，持久化一份推演计划，然后反复执行一个周期——只执行一个计划步骤、验证它、更新持久化状态、自我评估——跨越会话与全新 worker，直到指令完成；人工交互只保留给三种指名情况，而不是每步确认。

把工厂行为放进 `dsh-agent-loop`、目标驱动器或 Ralph 会把一个策略耦合到无关机制上：目标刻意保留同一个对话，Ralph 的契约是应显式请求对一个不可变目标循环，而且两者都缺少让相互独立的全新 worker 在运行中途恢复的计划/状态/报告文件协议。此外，仅靠 schema 的 needs-human 标志会让 worker 任意升级；工厂契约只指名三种升级，并且当 worker 越出范围报告时必须响亮失败。

## 决策

在 `packages/workflow/` 下新增 Consumer 包 `@deepseek-ai/dsh-tool-fabrica`，镜像 `tool-ralph` 的形态：注册 `fabrica({ directive, maxCycles? })`，拥有固定的工作流脚本，只依赖 `ctx.tools`、`ctx.systemPrompt`、`ctx.workflowEngine` 和 `ctx.subagents`。工厂运行不是会话目标，也不给具体的 agent loop 添加分支。

每个周期通过已配置的 `subagentProvider`（默认 `spawn`）启动一个全新结构化 worker，复用 Ralph 在 `WorkflowStartRequest` 上引入的按运行提供方路由与按运行子 agent 上限。worker 接收指令、当前周期号与上限、工厂文件协议和上一个结构化交接；它读取 `FABRICA-PLANO.md` 与 `FABRICA-ESTADO.md`，只执行一个未完成的计划步骤，验证后标记 `[x]`，更新状态文件，并回答三个自我评估问题，产出其报告。

### 周期报告与停止策略

`FabricaCycleReport` 携带 `status: continue | complete | needs-human | blocked`、`summary`、`evidence`、`nextSteps`、`humanReason` 和 `blocker`。`continue` 要求有后续步骤且无阻塞；`complete` 要求有证据且无后续步骤；`needs-human` 要求非空 `humanReason`；`blocked` 要求具体阻塞。固定脚本在报告成为下一次交接前校验语义和相对 `maxHandoffChars` 的序列化大小，消费方在跨工作流接缝处再次校验终值。

三种人工情况——指令在关键决策点存在歧义、会改变目标的架构决策、或工作区之外的破坏性操作——在两侧（系统提示词段落与周期提示词）都由提示词强制，而 schema 只要求非空 `humanReason`。worker 越出三种情况的升级会产生 `needs-human` 终态结果，其理由由父级逐字呈现；循环不裁决理由，因为 schema 无法区分架构决策与偏好。

在最后一个允许的周期之后收到 `continue` 报告时，固定脚本返回 `cycle-limited`；`complete`、`needs-human` 和 `blocked` 立即返回最终报告与周期数。普通 worker 失败产生 `cycle-failed` 错误，标明失败周期并在存在时附带最后一份成功交接。`maxCycles` 默认 `64`，同时是调用覆盖值的部署上限。

### fabrica 预设

在 `apps/cli/config/agent-presets/fabrica/` 中发布 `fabrica` agent 预设，镜像 autonomous 预设：其 persona 把一次性最终目标指令路由到 `fabrica`，其委派组包含 `tool-fabrica` 而不含 `tool-ralph`，并排除同会话目标工具，防止一条最终目标指令分裂到两个延续系统。预设是「零逐步交互」在组合层面的答案：免审批交互意味着周期不会在运行中途卡在提示上。

### 快照超时余量

headless fabrica 场景通过 `binScript` 子进程启动三个真实会话（父级加两个全新子级）。在 vitest 负载下，该场景超出场景 harness 30 秒的默认 `processTimeoutMs`，尽管同一栈直接启动时约 21 秒即可完成——这是时序余量，不是行成本。禁用 `tool-fabrica` 的 A/B 运行证明新增行不改变耗时。Ralph 与 fabrica 的 headless 快照测试现在都传入 `processTimeoutMs: 60_000` 与 75 秒 vitest 超时，与多子级场景的 Agent Teams 先例一致。

## 测试

单元与集成套件按每文件 100% 覆盖率覆盖配置与调用上限解析、提供方能力拒绝、启动请求路由与子级上限、全部成功终态、worker 失败包络、畸形与超大报告、精确结果截断、中止时序、处置、渲染意图、提示词生命周期和 namespace 插件形态。

一个无密钥的 `fabrica-mode` headless 快照启动真实 `examples/headless-agent` 组合，覆盖层插入 replay 提供方并停用真实模型行。回放的子级在场景的临时 cwd 中执行真实的文件系统工具调用：第一周期写入 `FABRICA-PLANO.md` 与 `hello.txt`，第二周期重新读取工厂文件、完成计划并写入 `FABRICA-RELATORIO.md`。测试断言三个已持久化会话日志、父级只调用 `fabrica`、第一周期的交接标记只出现在第二周期、磁盘上文件的精确内容，以及带报告文本的 `complete` 终态包络。因为固定子级提示词与系统提示词段落是模型可见的，golden 流用位置式 replay fixture 格式固定它们。

## 考虑过的替代方案

- **用计划文件扩展目标域** — 拒绝，因为目标周期刻意保留一个对话和一个 agent；工厂契约要求相互独立、唯一共享状态是工作区的全新 worker，把它耦合到目标生命周期会阻止跨会话恢复。
- **给 Ralph 加协议开关参数化** — 拒绝，因为 Ralph 的契约是应显式请求对一个不可变目标循环，有独立的报告 schema 与停止策略；把两个人格塞进一个工具会让两份提示词与两个 schema 都更难路由。
- **在 `agent-loop` 中添加工厂模式** — 被插件规则拒绝：插件系统已经把策略表达为 `workflowEngine` 与 `subagents` 上的注册效果，loop 不需要增长策略分支。
- **用 schema 强制三种 needs-human 情况** — 拒绝，因为 JSON schema 能要求非空理由但不能归类理由；强制属于 worker 阅读的提示词，循环对返回值呈现而非裁决。
- **在启动循环前由父级生成计划** — 拒绝，因为父级需要携带指令上下文的一次模型轮，而指令可能比父级会话存活更久；第一周期像之后每个周期拥有其步骤一样拥有计划。

## 结果

- 工厂模式是第一个完全以可移除插件形态、在既有接缝上实现的模型工具，通过预设即可选用，无需组合手术。
- FABRICA-PLANO/ESTADO/RELATORIO 文件是持久的运行状态，恢复运行只需要工作区，worker 必须验证文件而不是信任叙事交接。
- 步骤粒度属于第一周期写下的计划，不属于循环；无论计划形态如何，循环强制每周期一步。
- Ralph 与 fabrica 共享按运行提供方路由与子级上限，两个固定循环的提供方策略与失控子级后备保持一致。
- 同会话目标域仍是普通长期目标工具；fabrica 专为显式要求自主周期的一次性最终目标指令而存在。

## 已知局限与暂缓事项

- 完成是 worker 依托 `FABRICA-RELATORIO.md` 的自我声明；独立评估器暂缓。
- 三种 needs-human 情况由提示词强制；循环对越出范围的 `needs-human` 理由呈现而不是拒绝。
- 循环不校验工厂文件内容，只依赖下一个 worker 的读取；计划完整性检查暂缓。
- 运行是前台且进程本地的；没有调度、后台收集与重启恢复。
- 周期数是唯一的聚合预算；token、货币与耗时预算暂缓。
