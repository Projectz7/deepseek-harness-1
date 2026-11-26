# Agent Note: Fábrica IA status in the voice prompt

Status: implemented

[English](2026-11-26-fabrica-ia-voice-context.md) | 中文

## 问题

语音人格只会说出模型写在 `Fala:` 行里的内容。Fábrica IA 面板知道当前周期、下一步和运行状态，但这个事实从未到达对话大脑或 Thinker，因此助手无法在没有人事先告知的情况下说出“第 3 步，共 7 步”。提示上下文无法异步读取文件，而且在装配之前拿不到会话，这排除了在人格文本里逐轮直接读取的简单做法。

## 决定

`packages/host/apiproxy/src/fabrica-ia-context.ts` 从会话 cwd 同步读取四个固定的 `FABRICA-*.md` 文件，复用 `fabrica-ia.ts` 中的解析器，渲染出一行有长度上限的葡萄牙语文本。`ApiProxyService` 以 `systemPrompt.context('fabrica-ia:status', order 105)` 贡献该上下文，工作区根目录取自 `context.agent?.session.header.cwd`。文件缺失或不可读时不产生任何内容。`fabrica` 与 `super-autonomous` 人格现在指示 Talker 依据该行在 `Fala:` 中说明周期进度，且绝不编造数字。由于上下文会为主机中的每个智能体装配，Thinker 在委派时继承同一快照。

## 后果

system-prompt 服务会把每次具体化的上下文记录为运行时上下文快照，因此这个模型可见的事实不需要新的会话事件。每次装配同步读取四个小文件，摘录被截断，使提示保持有界。rotator 健康状态和 token 总量仍只在面板中：它们需要异步探测，且不承载持久的进度事实。没有 cwd 的会话不产生内容，因此无智能体的诊断不受影响。

## 备选方案

- 让模型每轮用文件系统工具自行读取：被否决，因为是否查看取决于模型选择，且无法让 Talker 在回答前先说出进度。
- 把 `GET /api/fabrica` 的响应并入对话载荷：被否决，因为该通道面向浏览器，而主机侧运行的 Thinker 拿不到它。
- 用定时任务刷新每个智能体的提示变量：被否决，因为额外的所有者与生命周期会重复上下文已经提供的同步快照。

## 测试

`packages/host/apiproxy/tests/fabrica-ia-context.spec.ts` 固定了渲染文本、缺失区块、截断、文件折叠和无工作区分支。类型检查 0，上下文测试 7 项，cordis 配置 136 项。
