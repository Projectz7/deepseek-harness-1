# @deepseek-ai/dsh-client-ui-jarvis

[English](README.md) | 中文

`dsh web` 的附加 Jarvis 界面：独立的设置页与输入框旁的固定按钮。两者都通过现有列表 slot 贡献，不修改任何自带页面或设置。

## 契约

- `settings.section` 条目 `jarvis` —— 独立页面，命名空间 `jarvis`。
- `conversation.input.right` 条目 `jarvis` —— 固定按钮，打开隔离面板。

## 已知限制与待办

- 面板目前显示占位文案；主机操作会逐项移植到官方 API。
