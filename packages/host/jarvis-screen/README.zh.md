# @deepseek-ai/dsh-jarvis-screen

[English](README.md) | 中文

Jarvis 面板的附加 Windows 屏幕捕获与桌面输入。提供 `GET /api/jarvis/screen`（有尺寸上限的 PNG data URL）和 `POST /api/jarvis/screen/input`。使用短生命周期的 PowerShell + System.Drawing 与 user32，无原生 npm 依赖。

## 已知限制与待办

- 仅支持 Windows；其他平台捕获路由返回 HTTP 500。
- 输入仅支持 move、click、type、key 四种纯文本操作。
