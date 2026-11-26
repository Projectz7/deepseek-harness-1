# @deepseek-ai/dsh-client-ui-listen

[English](README.md) | 中文

助手聊天消息上的朗读按钮：基于 `inject: ['slots', 'locale']` 注册 `conversation.chat.assistant-actions`（id `listen`，order 5）。点击时从会话快照提取该消息的文本块，用浏览器的 `speechSynthesis` 朗读，优先 `pt-BR` 语音，其次是任意 `pt` 语音，最后是第一个可用语音；再次点击取消。没有此 API 的引擎不渲染任何内容。周边的 pt-BR 语音设计由[语音回路 Agent Note](../../../.agents/notes/implemented/feature/2026-10-12-pt-br-voice-loop-and-spoken-replies.zh.md) 拥有。

按钮在渲染期读取绑定的 `useSession` 选择器，并在事件处理器里闭包捕获快照——该选择器是 uSES hook，不能在事件处理器内运行。卸载清理对 `speechSynthesis` 使用 typeof 检查，因此没有此 API 的引擎也能干净拆除。

## 模型体验

### 对已记录助手输出的朗读

#### 模型看到的内容

无：按钮在事后渲染且不发送任何内容；朗读的文本是已记录的助手输出，且 `conversation.chat.assistant-actions` 注册不产生任何提示词或 schema 内容。

#### Token 影响

零：合成不增加任何 API 轮次；音频从不接触模型传输。

#### KV Cache 影响

无；该包既不组装也不更改任何提供方请求。

## 已知限制与暂缓事项

- 朗读语音遵循 pt-BR 偏好，而非解析后的 UI locale。
- 消息整段朗读；除取消外没有分块与暂停/恢复控制。
