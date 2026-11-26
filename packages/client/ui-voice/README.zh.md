# @deepseek-ai/dsh-client-ui-voice

[English](README.md) | 中文

Composer 工具行中的语音对话回路：pt-BR 麦克风听写（浏览器 Speech Recognition）、语音摘要、带静默提示上限的听完再听连续回路，以及持久化的朗读回复偏好。回路只朗读模型结尾的 `Fala:` 行——绝不朗读逐步输出，绝不朗读推理过程；没有该行时保持沉默并直接开麦。设计由[语音回路 Agent Note](../../../.agents/notes/implemented/feature/2026-10-12-pt-br-voice-loop-and-spoken-replies.zh.md) 拥有。

回路：轮次结束 → 朗读摘要 → 打开麦克风 → 听到的语音作为下一条消息发送 → 下一轮。麦克风持续运行；决定发送的是 5 秒静默保持（`SEND_HOLD_MS`）——绝不是引擎自身的断句结束，因此换气与中途停顿不会关闭收音，继续说出的话合并为一条消息。第一轮静默朗读带选项的提示（细节、下一步、换个方案）后继续收音；第二轮让回路收线。权限被拒时朗读一次原因后停止。

基于 `inject: ['slots', 'locale', 'sessions', 'settingsScope']` 的三个 slot 注册：

- `conversation.input.right`（id `voice`，order 5）——麦克风按钮与回路，通过 inject face（`sendText`）闭包持有客户端 sessions 服务；face 的 `hooks.neuralVoice` 以裸 observable 携带实时 neural 偏好，由 renderer 绑定。
- `settings.general.item`（id `voice-speak-replies`，order 15）——"Falar respostas"：开关朗读回复（`ui-voice.speakReplies`，`on`/`off`）；`off` 时每轮后麦克风照常重开但保持沉默。每个注册一个 store handle——会话开关与设置行各自独立镜像同一个 scope 值。
- `settings.general.item`（id `neural-voice`，order 30）——"Voz neural (gratuita)"：选择合成引擎——经 Host 路由到达的免费 Edge 服务，或浏览器内置语音——通过自己的 store 镜像同一 scope。

两行都持久化在 `ui-voice` settings namespace；scope 订阅是每个镜像的唯一写入者。neural 偏好开启时，摘要经 `/api/voice.tts?text=<digest>` 获取（Host 合成的 Edge 音频，每次请求至多 400 字符）；任何失败——路由不可用、上游拒绝、解码错误——都自动为该条摘要回退到 `speechSynthesis`。朗读回复能力本身不依赖任何第三方服务：neural 偏好关闭时，摘要朗读与朗读按钮都使用浏览器自己的语音。

## 模型体验

### 模型自己回复中的 Fala: 摘要行

#### 模型看到的内容

除 persona 要求模型自行书写的 `Fala:` 行外，没有任何语音相关内容进入模型请求。听到的转写以普通用户消息到达。

#### Token 影响

零：合成与识别不增加任何 API 轮次；音频从不接触模型传输。

#### KV Cache 影响

无；该包既不组装也不更改任何提供方请求。

## 已知限制与暂缓事项

- Edge TTS 服务会拒绝部分网络与地区的 WebSocket 升级（在本机出口处观察到升级阶段 HTTP 403）；这些部署下路由应答 502，所有摘要改用浏览器语音——质量降级，绝不产生失败的摘要。
- 单次合成请求至多 400 字符；更长的摘要在任何上游调用之前就被 Host 路由拒绝。
- Chrome 与 Edge 的 Speech Recognition 由其厂商的云服务实现，听写音频会经该引擎离开浏览器；没有此 API 的引擎退化为打字。
- 无打断（barge-in）：轮次开始时会取消朗读，但插话只能在未完成的摘要播完后才会重新开始收音。
- TTS 语音遵循 pt-BR 默认，而非解析后的 UI locale。
- 静默提示是固定句子；按轮生成提示会为每轮静默增加一次 API 调用。
