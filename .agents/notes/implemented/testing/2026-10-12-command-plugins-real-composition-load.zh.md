# Agent Note：/plugins 加载路径的免密钥 REAL 组合测试

Status: implemented

[English](2026-10-12-command-plugins-real-composition-load.md) | 中文

## 问题

`/plugins` 的加载与卸载路径此前只有单元级覆盖：扩展表、按依赖排序的加载器、工具掩码持久化都在手工构造的 context 上验证过。README 把这一缺口记录为已知限制，而 REAL 组合测试策略要求产品可见的插件至少携带一个通过真实 Cordis Loader 启动组合的测试。`commands` 包已有基于 `runLoaderSmoke` 的 e2e 先例，但 `command-plugins` 的加载路径从未经过配置解析、include 补丁以及生产环境中 `/plugins load` 所依赖的 fiber 生命周期。持久化验证则被两次挡住：会话日志是 zstd 分帧容器，且此前没有任何测试在子进程启动后断言持久的 `command/run` 与 `command/done` 事件。

## 决策

`packages/interaction/command-plugins/tests/plugins-load.e2e.ts` 在子进程中通过真实 Loader 启动一个仅用于测试的 `cordis.yml`，并通过真实 `commands` 服务驱动 `/plugins`。fixture 位于 `examples/headless-agent/tests/fixtures/interaction/command-plugins/`，组合了 `cli-mock-llm`、`commands`、基础层 `desktop-control` 服务行、`command-plugins`，以及对 headless 示例自身 `cordis.yml` 的 include 加补丁；不再匹配任何行的 fixture id 会让启动大声失败。驱动程序在任何逻辑运行之前把 `USERPROFILE` 与 `HOME` 重定向到逐测试的 `.dsh-home`，因为工具掩码持久化路径经由 `os.homedir()` 解析，否则会触碰真实 owner 的 profile；同一驱动通过组合 mock LLM 行保持免密钥。fixture 的人设有意不用 `super-autonomous`，因此自动加载监听器不会触发，第一条被观测到的命令就是测试自己的命令。

规格从三个层面断言。命令输出：六步序列（`ext`、`load jarvis`、名册、`ext`、`unload jarvis`、名册）、`[ ]` 变 `[x]` 的扩展标记，以及精确的加载/卸载输出行，包括 `Done. The agent can use the new tools from the next turn.`。模型可见性：名册探针（`ctx.get('tools').schemas(agent)`）在加载后获得 `screen_capture`、`site_explorer`、`desktop_control`，卸载后失去它们。持久性：持久化日志用 `@deepseek-ai/dsh-session-persistence-jsonl/src/zstd.ts` 的 `scanZstdFrames` 与 `decompressZstdFrame` 逐帧解码，规格按 `commandId` 把四条 `command/run` 与四条 `command/done` 配对，断言原始 `args` 余量、命令名，以及 `kind: 'success'`。

后续测试应当复用的 fixture 与校准事实：

- 驱动程序通过 `DSH_EXAMPLE_MODE` 在两种启动模式下运行：`src` 经 tsx 转换启动（在开发 Windows 机器上约 42 秒，因此进程预算设为 90 秒），`lib` 在已构建的库上以纯 Node 启动（约 1.4 秒）。
- `lib` 模式需要已构建的扩展产物：先 `tsc -b packages/desktop/desktop-control/tsconfig.json` 得到 `lib/types`，再由根 tsdown 构建得到运行时 `lib/index.js`。
- `lib` 模式下的扩展包解析由交付它的组合负责：五个扩展包是动态导入它们的那个包的 devDependencies，交付组合则在消费方层面声明它们。
- 基础层 `desktop-control` 服务行镜像 fabrica 预设：`tool-desktop-control` 注入 `desktopControl` 服务，但扩展表没有声明服务条目，因此在缺少基础服务的组合上，fiber 会挂载却永不 apply，而 `/plugins` 仍报告 `loaded.`。改为按扩展报告等待状态是需要 owner 拍板的后续工作；fixture 提供该服务，使扩展真正 apply。

## 考虑过的替代方案

**扩展手工构造 context 的单元测试。** 它们触达不了 Loader、配置解析、include 补丁或 fiber 生命周期，策略缺口依旧存在，加载路径对生产机力的验证仍然缺位。

**只断言驱动的 stdout。** 仅凭输出文本无法证明模型可见名册发生了变化、事件完成了持久化；名册探针与 zstd 解码后的事件断言才是让测试成为 REAL 而非装饰的部分。

**用单次 `zstdDecompress` 解码持久化日志。** 会话日志是逐次 flush 追加的 zstd 分帧拼接，而 `zstdDecompress` 只解码第一帧——天真的解码只看到头部，就报告事件缺失。分帧扫描器读取每一帧，并在撕裂尾部上抛错。

## 后果

README 的已知限制就此关闭：两种启动模式都在 CI 中免密钥地通过真实组合运行，包的 README 双语对也记录了 lib 模式解析归属与暂缓的等待状态上报。src 模式赛道为全图的 tsx 转换付出约 40 秒；lib 赛道以约 1.4 秒保持同样的断言。多帧 zstd 解码从此成为任何未来持久性断言都可导入的、经过测试的路径。desktop-control 等待状态的发现被记录在包 README 中作为暂缓工作，而不是被 fixture 静默吸收。
