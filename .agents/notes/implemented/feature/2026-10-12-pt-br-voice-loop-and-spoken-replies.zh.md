# Agent Note：pt-BR 语音回路与朗读回复

Status: implemented

[English](2026-10-12-pt-br-voice-loop-and-spoken-replies.md) | 中文

## 问题

使用者的工作语言是 pt-BR，需要完全不依赖键盘的对话体验：用语音代替打字、把回复朗读出来，并且在每条朗读回复之后继续收音的免提回路。Web GUI 此前既没有麦克风控件也没有语音输出，而这两个位置都属于浏览器侧——agent loop 里任何代码都不能说话或收音。本特性的朗读必须使用浏览器自带的 `speechSynthesis`（不得接入付费或第三方 TTS 服务），且所有可见文案都必须有完整的 pt-BR 文案，不允许缺键回退。

## 决策

两个动态客户端插件，全部通过已文档化的扩展点做纯 slot 注册：

- **ui-voice** 注册 `conversation.input.right`（id `voice`，order 5）：麦克风开关与回路状态机。听写使用浏览器 Speech Recognition，`lang="pt-BR"`，并持续运行（`continuous` + `interimResults`）：最终结果从 `event.resultIndex` 起累积；决定发送的是 5 秒静默保持（`SEND_HOLD_MS`），而不是引擎自身的断句结束，因此换气与中途停顿不会关闭麦克风，继续说出的话合并为一条消息；保持期内引擎自行结束或出错时发送已缓冲的语音。回路为：朗读摘要 → 打开麦克风 → 把听到的语音作为下一条用户消息发送 → 下一轮；静默限两轮：第一轮朗读提示并重新开麦，第二轮让回路收线。权限被拒时朗读一次原因后停止。
- **ui-voice** 另注册 `settings.general.item`（id `voice-speak-replies`，order 15）："Falar respostas" 行。它只写一个字段 `ui-voice.speakReplies`（`on`/`off`），经 Host settings API 持久化，选择因此跨重载保存在 `$DSH_HOME/settings.yaml`。麦克风按钮与设置行通过两个独立的 store handle 镜像同一个 scope 值——每个注册一个 handle（见[slot 注册规则](../architecture/2026-07-22-slot-type-chain-implementation.zh.md)）；scope 订阅是每个 handle 的唯一写入者。
- **ui-listen** 注册 `conversation.chat.assistant-actions`（id `listen`，order 5）：每条助手消息上的朗读按钮。它从会话快照提取该消息的文本块并用 `speechSynthesis` 朗读，优先 `pt-BR` 语音，其次是任意 `pt` 语音，最后是第一个可用语音；再次点击取消。

朗读回复自身不依赖任何第三方服务：spoken-replies 开关只决定助手回复是否朗读；在独立的 neural 偏好（同包内的相邻工作："Voz neural" 行与 `/api/voice.tts` Host 路由及其回退）关闭时，摘要朗读与朗读按钮只用 `speechSynthesis`。

Locale：两个包都为自己的 namespace（`voice`、`listen`）在 locale runtime 服务的每个 UI 语言键下注册完整的 pt-BR 文案，缺键即报错，而不是渲染空标签。

渲染与 hook 纪律：绑定的 `useSession` 选择器是 uSES hook；两个组件都在渲染期读取它，并在事件处理器里闭包捕获快照（在事件处理器内调用它会抛出 "Invalid hook call"）。卸载路径对 `speechSynthesis` 使用 typeof 检查，因为 jsdom 与无此 API 的引擎也会执行清理代码。

## 考虑过的替代方案

**默认经 Host TTS 路由朗读回复。** 否决：本特性约束为浏览器原生合成；neural 路由保持为用户自行开启的独立偏好。

**修改 agent loop 来发出语音轮次。** 否决：loop 不接受特性改动；slot 与 settings 才是获准的位置（"Plugins, not loop changes"）。

**为 speakReplies 镜像使用模块级单一 store handle。** 否决：模块级 handle 是事实上的单例；HMR 与销毁要求每个注册各有一个 handle，各自持有 scope 订阅。

**在事件处理器内读取会话选择器。** 否决：uSES hook 只能在渲染期运行；处理器闭包捕获渲染期快照。

**只在一份 locale 映射里放 pt-BR 文案。** 否决：runtime 服务的每个 UI 语言键都携带完整 pt-BR 文案，切换 UI 语言不可能让语音标签变空。

## 测试

两个包共 51 个聚焦规格：apply 规格按组件身份断言 slot 行与 locale 映射的完整性；host 规格经 settings 服务往返 `speakReplies`；组件规格驱动打桩的 SpeechRecognition 走完麦克风回路（结果形状 `{ resultIndex, results }`，像真实引擎一样累积，打桩先于挂载，fake timers 推进 5 秒静默保持——合并用例证明说话中途停顿不会发送、继续说出的话合并为一条消息，引擎提前结束与提前出错的用例在保持期内发送已缓冲语音），钉住朗读按钮的朗读、停止、卸载取消与不支持引擎的行为，并钉住设置行的菜单选择（菜单选中即关闭；断言对象是回调，不是已关闭的菜单）。`pnpm run test:gui` 在两个包上均为绿；全仓运行余下的红位于未触碰的包——其 node-env 规格导入了重建后仅限浏览器的 `lib/client.js`。

## 后果

pt-BR 使用者可以免提使用本 harness：听写、听摘要、语音作答。朗读回复的选择是持久的用户设置，而非会话状态。Chrome 与 Edge 的 Speech Recognition 由其厂商的云服务实现，因此听写音频会经该引擎离开浏览器；没有此 API 的引擎退化为打字，麦克风按钮对此有明确说明。静默提示是固定句子；按轮生成提示会为每轮静默增加一次 API 调用。
