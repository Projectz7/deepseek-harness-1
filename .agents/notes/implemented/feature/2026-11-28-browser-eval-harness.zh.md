# Agent Note: Keyless browser navigation evaluation

Status: implemented

[English](2026-11-28-browser-eval-harness.md) | 中文

## 问题

浏览器 agent 的质量此前只靠 scaffold 字符串断言，无法区分「模型没完成任务」与「浏览器会话根本没启动」。NVIDIA NeMo Gym 的 web session lifecycle（Apache-2.0）用 `mask_sample` 和失败类型区分这两者，但直接引入 Gym 会给 TypeScript harness 增加一套 Python 训练栈。

## 决定

`packages/browser/tool-browser/tests/browser-gym.ts` 只移植评分契约而非框架：固定的 `BrowserTask` 种子、针对最终页面 HTML 的状态验证器，以及带 `maskSample` 与 `session_lost` / `verifier_failed` 类型的 `BrowserRun`。会话丢失或验证器抛异常会被 mask；只有完整完成的评估才能产生有效的零奖励。该 harness 无需密钥，运行在工具包的单测通道里。

## 后果

评估可复现且廉价，但检查的是 DOM 状态，不是视觉布局或像素差异。三个内置任务覆盖表单发现与可见价格，不覆盖需要真实登录 profile 的认证流程。结果结构刻意兼容批量聚合——mask 行会被排除在奖励统计之外。

## 备选方案

- 安装 NeMo Gym 及其 Python worker：被否决，因为它增加无关的训练依赖，且无法跑在浏览器工具的单测通道。
- 把所有失败都记为奖励零：被否决，因为它把基础设施故障和模型质量混为一谈。

## 测试

`packages/browser/tool-browser/tests/browser-gym.spec.ts` 固定任务集、有效成功/失败、会话 mask 与验证器 mask。类型检查 0，tool-browser 测试 11 项。
