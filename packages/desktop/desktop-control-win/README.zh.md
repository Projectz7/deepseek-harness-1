# @deepseek-ai/dsh-desktop-control-win

[English](README.md) | 中文

desktop-control 接缝的 Windows SendInput 提供方。每个动作都变成一段独立的 PowerShell 脚本，通过 C# `Add-Type` P/Invoke 调用 user32，在全新的 `powershell.exe` 子进程中运行，并返回葡萄牙语的动作摘要；读取光标时附带光标位置。

## 契约

- 提供方注册驱动类型 `win-send-input`，并在每次创建驱动时读取一次虚拟屏幕尺寸；探测结果畸形时以 `BOUNDS_FAILED` 大声失败。
- 每次 `dispatch` 都由纯构建器（`send-input-command`）生成完整脚本，运行时把调用方的 signal 转发给子进程；缺失 `powershell.exe` 映射为 `RUN_FAILED`，取消和其他 runner 失败原样抛出。
- 输入合成覆盖：按屏幕钳位、像素精确的 `SetCursorPos` 移动，可选移动的左/右键点击，双击，按无符号 32 位编码增量的滚轮，Unicode 文本，以及按下后按相反顺序松开的组合键。
- 驱动不持有任何持久句柄：每个动作都是一个被等待的子进程，因此 `close()` 是有文档说明的空操作，也没有会泄漏的后台输入通道。
- 该接缝不包含确认策略和模型可见文本；确认提问位于 `@deepseek-ai/dsh-tool-desktop-control`，结果细节来自共享的 `describeAction` 构建器，工具输出保持葡萄牙语且确定。

## 模型体验

### 间接消费方

#### 模型看到什么

不直接看到任何内容。本包不注册提示或工具；可见 schema 与确认由 `@deepseek-ai/dsh-tool-desktop-control` 拥有。

#### Token 影响

无直接影响。脚本与子进程输出不会进入任何模型请求。

#### KV 缓存影响

无直接失效；命名的消费方拥有请求前缀变更。

## 已知限制与后续工作

- 卡死的 PowerShell 动作只受工具执行器的 signal 约束；驱动不加第二层超时，让取消只有一个归属。
- SendInput 注入的是活动输入流，无法定向到特定窗口；模型通过屏幕坐标和焦点定位。
- 真实行为需要在真实 Windows 会话上由所有者签字验收；单元覆盖止步于脚本构建与 runner 映射。
