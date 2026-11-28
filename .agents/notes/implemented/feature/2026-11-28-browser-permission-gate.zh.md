# Agent Note: Deny-by-operation gate for site_explorer

Status: implemented

[English](2026-11-28-browser-permission-gate.md) | 中文

## 问题

面向模型的 `site_explorer` 工具在共享且已登录的浏览器标签页上执行操作，却没有任何权限检查。日志把这称为自主访问，但配置里的 `browser` deny 无法拒绝调用：工具主体在任何审批接缝之前运行，而 `evaluate` 可以在持有用户凭据的页面上请求执行任意 JavaScript。harness 在 `tools/pre-execute` 已有单调否决点，浏览器工具却没有注册到它上面。

## 决定

`packages/browser/tool-browser/src/index.ts` 现在为 `site_explorer` 及其旧别名注册 `tools/pre-execute` 瀑布监听器。配置新增 `deniedActions` 与 `confirmActions`；被拒绝的操作返回 `deny`，需确认的操作在任何标签页 I/O 之前返回 `ask`，其余调用通过 `next()` 委托。执行点仍在执行器门禁，代码模式派发无法绕过。`/plugins load navegador|jarvis` 名录设置 `deniedActions: ['evaluate']`；部署方可增加操作或要求审批而无需改代码。两个列表都为空时恢复原有行为。

## 后果

只读检查（snapshot、source、console、explore、navigate）继续可用，JavaScript 求值默认被拒。`ask` 沿用现有审批服务，因此带 auto-approve 插件的 preset 仍然无人值守运行，只读策略则可以拒绝。操作名通过窄类型守卫从冻结的工具调用参数读取，格式错误的调用原样委托。页面内容不可信属于提示词层面的问题，留在 persona 指令里，不放入门禁。

## 备选方案

- 在工具主体内检查权限：被否决，因为模型侧代码派发可以直接到达主体并跳过检查。
- 默认拒绝所有浏览器操作：被否决，因为会破坏 Jarvis persona 依赖的标签页共享流程。
- 整体引入 OpenCode 浏览器窗格：被否决，因为它依赖 Electron 和持久化加密 profile；此处只适用 permission-first 规则。

## 测试

`packages/browser/tool-browser/tests/index.spec.ts` 固定了无监听器、I/O 前拒绝、审批委托与非法操作名透传。类型检查 0，tool-browser 测试 8 项。
