# @deepseek-ai/dsh-jarvis-tool-screen

[English](README.md) | 中文

Windows 上机器能力的附加模型工具：`screen_capture`（含 VLM 分析）和 `machine_input`。自带 PowerShell 桥，不依赖已移除的服务。

## 已知限制与待办

- 仅支持 Windows；其他平台在执行时报错。
- VLM 分析需要 NVIDIA API key；没有 key 时图片仍会附加，但 description 字段会注明。
