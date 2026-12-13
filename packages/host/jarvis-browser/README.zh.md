# @deepseek-ai/dsh-jarvis-browser

[English](README.md) | 中文

带权限优先门的附加 CDP 浏览器工具。附加到现有浏览器的远程调试端口，通过 `site_explorer` 提供 navigate/snapshot/source/console/evaluate。`deniedActions` 与 `confirmActions` 在任何标签页 I/O 之前通过 `tools/pre-execute` 强制执行决定。

## 已知限制与待办

- 需要带 `--remote-debugging-port=9222` 的 Chrome；本 add-on 不自动启动浏览器。
- Playwright 通过动态 import 使用，运行时需可解析。
