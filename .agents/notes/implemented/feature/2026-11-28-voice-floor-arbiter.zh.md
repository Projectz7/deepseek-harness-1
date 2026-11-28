# Agent Note: Deterministic speaking floor for the voice loop

Status: implemented

[English](2026-11-28-voice-floor-arbiter.md) | 中文

## 问题

连续语音回路此前无条件播放静默提示：两轮空听后待机，但可以在任何时段说话，也不区分谁持有麦克风。该行为的上游参考是 `slchy/dsh-pet-wearable`（MIT）里的 Floor Arbiter：所有者优先于回复、后台播报和主动发言，夜间抑制未被请求的发言。我们的回路已有基于停止短语的 barge-in，却没有决定助手何时可以主动开口的确定性规则。

## 决定

`packages/client/ui-voice/src/floor.ts` 提供纯仲裁器：等级 `user(0) > reply(1) > reflex(2) > announce(3) > pet(4)`，`canPreempt(current, candidate)` 比较，以及返回 `nudge`、`standby`、`silent` 的 `proactiveDecision(hour, silentRounds, holder)`。主动发言在 22h 至 07h 之间以及两轮静默后被抑制，且所有者或回复持有话筒时绝不触发。`VoiceControls.handleSilence` 在说话前查询仲裁器；fabrica 与 super-autonomous 的 persona 用面向模型的指令声明同一优先级。客户端回路原有的停止短语打断保持不变。

## 后果

没有新增运行时依赖：仲裁器是纯模块，没有订阅或服务所有者。夜间规则改变了可观察行为——回路安静待机而不是提示——因此现有静默断言固定了白天时钟。reflex 可以打断播报或主动发言，但不能打断回复或所有者，与参考状态机一致。时段边界取浏览器本地时间，有意固定而非可配置。

## 备选方案

- 仅为了仲裁器安装 `dsh-pet-wearable` 或 `dsh-voice-web`：被否决，因为它需要 WebSocket 语音桥和 DashScope 密钥，远超一条发言顺序规则。
- 只把优先级写进 persona 提示：被否决，因为不能依赖模型确定性地持有话筒。
- 保留无条件提示：被否决，因为它会在夜间盖过所有者，也无法感知回复。

## 测试

`packages/client/ui-voice/tests/floor.client.spec.ts` 固定抢占等级、静默时段、静默轮数上限和持有者抑制；`voice-controls.client.spec.tsx` 固定白天时钟。类型检查 0，ui-voice 测试 50 项。
