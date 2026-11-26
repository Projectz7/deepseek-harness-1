# Agent Note: Factory mode — the fabrica preset, guardrails, voice, and the Fábrica widget

Status: implemented

[English](2026-10-13-factory-mode-fabrica-preset.md) | 中文

## 问题

所有者以自主软件工厂的方式运行本 harness：给出一条指令，代理便循环——规划、执行、测试、报告——直到目标完成，没有逐步确认。现有组合假设每轮都有交互式驾驶，长时指令要么停在无人回答的问题上，要么在没有任何所有者闸门的情况下直接操作桌面。工厂还需要自己的仪表：一份持久的书面记忆（计划、状态、日志、报告）、所有者不在时的晨间例程与看门狗、不依赖付费服务的 pt-BR 语音交互，以及一个让所有者一眼看到周期、token 花费与密钥 rotator 健康状态的 GUI 界面。模型层（nvidia 路由 + 3082 端口上的密钥 rotator）明确在范围之外，必须保持原样。

## 决策

一个 preset——`fabrica`——拥有该组合：它在任何采用它的会话周围装配自主周期工具链。复杂度路由是**基于组合的**：部署通过任务运行在哪个组合之下来路由其复杂度——日常交互工作留在标准 preset，而工厂指令采用 `fabrica`，由后者带来自己的工具、护栏与仪表，而不是任何循环改动。代理循环本身未被触碰；以下全部是插件组合。

- **Fase A——preset。** abrica 加入随发行版附带的 agent presets：它启用周期所需的规划/执行工具，并为常规步骤组合 auto-approve。它刻意把桌面控制排除在 auto-approve 之外（见下）。 [工具厂 Agent Note](2026-08-11-factory-mode-fabrica-preset.zh.md) 拥有 tool-fabrica 契约：计划/状态/报告文件协议以及三种命名的人类升级情况。
- **Fase B——Lyora Kai 技能与持久记忆。** `lyora-kai` 技能与 pt-BR persona 承载工厂纪律；持久记忆保存在 `$DSH_HOME/FABRICA-MEMORIA.md` 与各工作区的 `FABRICA-*.md` 文件（PLANO、ESTADO、DIARIO、RELATORIO）中，周期读取并重写它们。
- **Fase C——日程。** 晨间例程（07:30）与两小时看门狗来自 schedule 能力：cron 驱动的唤醒运行一个 pt-BR 例行检查，读取记忆、推进计划并报告。E2E 覆盖已验证真实日程路径为绿。
- **Fase D——pt-BR 语音。** 听写与语音回复经由浏览器自带的 Speech Recognition 与 `speechSynthesis` 交付，免费 Edge 神经语音作为经 Host `/api/voice.tts` 路由到达的可选偏好；该设计由[语音回路 Agent Note](2026-10-12-pt-br-voice-loop-and-spoken-replies.zh.md) 拥有。
- **Fase E——桌面控制护栏。** `fabrica` 下的桌面动作需要经交互能力的逐会话所有者确认（`userQuestions.ask`，绝不使用 approval 自动放行，因为 fabrica preset 组合了 auto-approve）：headless 与子代理在结构上被拒绝，所有者可以打断，约三分钟的不活跃窗口自动释放会话，每个动作都有日志。现场验证需要所有者事先明确确认；它是被请求的，不是被模拟的。
- **Fase F——Fábrica 部件。** 一个 `shell.overlay` 客户端插件（ui-fabrica）渲染右缘 Fábrica 标签页与浮动面板；Host apiproxy 路由 `GET /api/fabrica?workspaceId=<recent>&sessionId=<current>` 折叠四个 `FABRICA-*.md` 文件，搭载所附会话的 token-meter 投影得到 token 总量，并以两秒超时探测 rotator 的只读 `/health` 端点。摘要在打开与手动刷新时拉取；没有任何轮询。

## 考虑过的替代方案

**改动代理循环来驱动自主周期。** 被否决：代理循环对特性工作关闭；preset/技能/日程这些席位承载工厂而无需触碰循环（"Plugins, not loop changes"）。

**在 fabrica preset 内为桌面控制启用 auto-approve。** 被否决：auto-approve 恰恰是工厂组合在所有者桌面上变得危险的原因；经 `userQuestions.ask` 的逐会话所有者确认让人类留在移动所有者机器的唯一路径上。

**用持久存储而非 Markdown 文件保存工厂状态。** 被否决：记忆文件由模型书写、可 diff、跨会话与机器可移植；一个存储会增加 schema 面而没有摘要之外的现有消费者。

**部件轮询摘要。** 被否决：工厂周期以分钟而非秒移动；打开即拉加手动刷新让部件稳态请求数为零、Host 探测一次性。

**为部件开新 slot。** 被否决：ui-layout 已经为这类占位者声明了 `shell.overlay`；与其他 overlay 并列组合就是设计好的路径。

## 后果

工厂在没有逐步交互的情况下运行，所有者通过三个界面观察它：持久的 `FABRICA-*.md` 记忆（模型自己维护的事实来源）、Fábrica 部件（该记忆的只读投影加上实时 token 与 rotator 健康）、以及免提操作的 pt-BR 语音回路。代价是：桌面动作会停到所有者回答确认为止——这是刻意的，替代方案是无值守桌面；部件只报告四个固定文件与会话投影承载的内容——更丰富的遥测需要 Host 侧采集器，在出现现有消费者之前延后；晨间例程与看门狗依赖 Host 进程在那些时刻存活，看门狗自己的报告让这一点可见。

复杂度路由就是组合本身，而不是一个运行时服务：新增一个复杂度层级意味着编写一个组合现有能力的 preset，harness 路由不需要任何路由器代码。**Lyora Mobile（FUTURO——仅路线图记录，未实现）：**同一个工厂组合有朝一日意图投影到移动界面上——部件摘要路由已经回答一个手机尺寸的 JSON 契约——但本仓库不存在任何移动客户端，本记录只记下方向，不承诺任何构建顺序。

## 测试

每个 fase 都有聚焦套件，全绿：fabrica preset e2e（日程唤醒往返）、apiproxy 的 `fabrica.spec.ts` 路由套件（解析器、四文件折叠、token 投影、rotator 探测折叠、400/404/500 路径、HEAD 镜像——18 项测试）、以及 ui-fabrica 客户端套件（stub fetch 下的面板行为、apply 接线、两个映射的 locale 完整性、HMR 塌缩恢复、teardown 处置——18 项测试）。`pnpm run test:gui` 覆盖客户端车道。
