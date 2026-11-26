# Agent Note：回合流式进度读数

Status: implemented

[English](2026-10-14-turn-stream-progress-readout.md) | 中文

## 问题

所有者长时间运行智能体回合，却无法感知响应进行到哪一步：唯一的运行信号是闪烁的"Deep diving..."标签加一个计时钟。长时间解码阶段看起来像卡死，停滞的流与缓慢的流无法区分。需求是对话中的下载条体验：百分比、已生成的 token 数、当前解码速率与剩余时间预估。

## 决策

`ChatView` 的回合读数（`TurnStatus`）新增流式阶段。新的纯函数模块 `chat/turn-progress.ts` 拥有全部计算；组件只负责采样与展示。

- **读取流**：`runningAssistantChars(order, nodes)` 最多向后扫描八个 order 键，找到最新的 `assistant-step` 节点；当其 `data.status` 为 `running` 时，累加其 `text` 与 `reasoning` 块的生成字符数。步骤之间（首 token 等待、工具执行）返回 0，读数回退到现有的微光标签。扫描有界且返回原始值，uSES 选择器在帧间保持稳定。
- **进度计算**：`streamProgress` 派生 `tokensSoFar`（字符 ÷ 4）、`tokensPerSecond`（对滚动 10 秒窗口内最老样本的字符增量，要求至少 2 秒跨度）、`percent`（token 数对 16,384 token 输出上限，流打开期间钳制在 0–99）、`etaMs`（剩余 token ÷ 滚动速率；不可测或到达上限时为 null）。
- **展示**：token 数非零后，读数渲染进度条（`turnProgressTrack`/`turnProgressFill`，填充宽度 = 百分比）加上 `{percent}% · {tokens}/{ceiling} tok · {rate} tok/s · ~{eta}`，并在超过 15 秒门槛后显示计时钟。标签使用新的 `turn.progress.running` locale 键（原硬编码的"Deep diving..."文案），zh 与 en 均已携带。
- **估算诚实性**：客户端没有每模型 `maxTokens` 通道，因此 `OUTPUT_CEILING_TOKENS` 是展示上限，不是提供方事实；已结算步骤的权威数字仍是持久的 token-meter 投影。响应提前结束时进度条停在 100% 以下，已结算的 StatsLine 显示真实数字。

组件采样状态（镜像 ref + 样本数组）保持在 `TurnStatus` 内部；不新增 store、不新增 slot、不向包外导出任何公共值。

## 曾考虑的替代方案

**服务端投影携带实时 usage。** 否决：会话快照已经流式携带 partial 块；为仅展示的数字新增宿主投影违反"只在提交点发布状态"。

**以历史回合大小为分母的百分比。** 否决：会话首个回合没有历史，且自适应分母会让进度条说谎。输出上限是流真正会停止的硬性提供方限制。

**改为移除空闲看门狗。** 否决：与本读数无关；停滞信号属于 LLM 适配器配置，而读数让"缓慢但存活"的流在视觉上区别于"已死"的流。

## 测试

`turn-progress.client.spec.ts` 覆盖计算的全部分支（混合块的字符求和、settled/interrupted/缺失节点的读取、八键边界、窗口锚定、字符回退、上限钳制、token 取整）；`chat-view.client.spec.tsx` 的组件用例在假计时器下驱动完整读数：进度条宽度镜像百分比、窗口填满后速率与 ETA 出现、超过 15 秒门槛后计时钟加入、空闲流在 token 保留的同时丢弃速率与 ETA。三条原"Deep diving..."文本断言现在钉住 zh locale 字符串。Typecheck 与包套件全绿。

## 后果

运行中的回合现在读起来像下载：已产出多少、多快、大约还需多久。估算只与其窗口一样好——推理中途停顿的模型会显示速率为零并暂时失去 ETA，这正是该状态的诚实读法。若每模型 `maxTokens` 未来进入快照契约，应以其替换 `OUTPUT_CEILING_TOKENS`。
