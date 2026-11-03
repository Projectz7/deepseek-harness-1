# Agent Note：机器权限 —— 模型看见并操作 Windows 桌面

Status: implemented

[English](2026-11-02-machine-power-model-vision.md) | 中文

## 问题

模型能读工作区，却碰不到桌面：没有截图，没有指针，没有键盘。所有者要的是一个"权限"面板——在输入框麦克风旁有一个屏幕访问按钮，一旦授权，同时开放摄像头和模型可驱动的辅助键鼠——让"看一眼这个窗口然后关掉那个对话框"这类指令形成闭环：用 `screen_capture` 看，用 `machine_input` 做。此前的 tool-screen 是个占位（只有 picker 句柄，没有真实捕获），机器输入契约则完全没有消费者。

## 决策

一条 Windows 桥、两个工具，按 agent 组合。所有面向模型的文案都用 pt-BR；代码注释保持英文。

- **桥（`screen-capture`）。** 服务现在跑真实捕获：`runPowershell()` 以 `powershell.exe -EncodedCommand` 拉起子进程（System.Drawing `CopyFromScreen`，按部署的 `maxImageDimension` 用 `HighQualityBicubic` 等比缩放，stdout 输出 JSON 记录），经 `AbortSignal.any` 带 30 秒上限可中止，输入类脚本走可选的 stdin 通道。遗留的 `ScreenHandle` 面保留给 `ui-screen-status`。非 Windows 主机在调用时响亮失败。
- **`screen_capture` 成为真实且面向模型的工具。** 它在捕获**之前**按附件路由设闸（store 已挂载、接受 `image/png`、走 `read_image` 能力路由），按边界捕获，帧经 `attachments.saveImage` 落盘，然后返回 `read_image` 信封——结构化值加 image block——让这一帧像模型读的任何文件一样随轮次而行。它是 `isConcurrencySafe: false`。`tool-fs` 为此次复用导出 `assertImageCapableRoute` / `imageRefFromValue` / `imageMediaTypeForPath` / `ImageReadValue`。
- **`machine_input`。** 一个工具五个动作——`mouse_move`、`mouse_click`（左/右/中键，可选坐标）、`mouse_scroll`（dx/dy）、`type_text`（逐字输入，≤ 4000 字符，SendKeys 特殊字符已转义）、`press_keys`（SendKeys 语法，≤ 200 字符）——全部校验后编码为一条 JSON 记录经 stdin 送入。越界在任何桌面接触之前就该失败。
- **输入框按钮（重写 `ui-screen-picker`）。** `ScreenControls.tsx` 取代 picker POC：屏幕按钮第一次点击打开实时 `getDisplayMedia` 共享（分享中图标脉动，迷你 × 停止，native 撤销经 track 的 `ended` 事件生效）；之后每次点击把实时流取一帧送入输入框草稿栏。第二个按钮拍一张即用即关的摄像头照片。两个文件都走有授权的附件路由（`ctx.get('conversation')` → 铸草稿图片 → `input.for(scope).addImages`），每类失败都落在注册进两份语言映射（`screenControls`）的固定 pt-BR 文案里。该行以 order 6 加入 `conversation.input.right`，与语音行并排。
- **组合。** `standard` 与 `fabrica` 两个 agent preset 新增 `machine-power` 组：给 `screenCapture` 开 entry-local realm，内含服务行与 `tool-screen` 行，两行都是 `disabled: !!js process.platform !== 'win32'`。web 组合里扩展仍然通过 `/plugins` 花名册按需启用，与之前一致。

## 考虑过的替代方案

**自造帧管道（Electron 风格的帧通道）。** 拒绝：这个接缝在仓库里保持了零 npm 原生依赖，而 PowerShell 在任何原装 Windows 上本就覆盖了 GDI 捕获、输入和 JSON。

**把服务挂在宿主平面。** 拒绝：这条桥不持任何跨会话事实，宿主挂载只会放大爆炸半径；entry-local realm 让未选择这些行的兄弟 preset 不为其买单（"服务行必须位于 isolate realm 内"）。

**让模型全程直接写 SendKeys 字符串。** 对 `type_text` 拒绝：逐字透传要么不转义（SendKeys 语法注入），要么双重转义（字面量打错）；校验层负责转义，模型只给纯文本。

## 后果

Windows 上的 `standard`/`fabrica` agent 可以看见主显示器并操作它，背后是所有者使用的同一组输入框按钮。取舍所在：每次调用一帧完整主屏（区域裁剪推迟到有消费者驱动多显示器选择为止）；机器能力指向**真实**桌面，且按 fabrica note 的纪律，`machine_input` 未进入 preset 的自动批准——探针脚本刻意没有触发点击/打字，留待所有者批准的实况使用；非 Windows 上两个工具返回一目了然的模型可见错误，而非静默降级。

## 测试

两个包共 16 条测试——`screen-capture`（脚本文本、JSON 记录解析、边界缩放）与 `tool-screen`（载荷编码、动作边界、脚本内容、先闸后捕的顺序）——全绿。ui-screen-picker 套件（8 条）覆盖打开/捕获/停止、composer 拒绝通知与每类文案——全绿。真机探针（截真实 PNG、移指针、滚轮滚动）在本机通过；click/type/press 刻意留待所有者批准的实况验证。`verify-cordis-config` 通过（136 个文件）。client bundle 已重建。`test:gui` 中与本次改动无关的预存红项与改动前相同（ui-theme、ui-layout、ui-sidebar 快照漂移、ui-primitives 高亮、一条 input-bar 光标测试——均不引入任何 screen/capture 模块）。
