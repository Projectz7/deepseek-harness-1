# Agent Note：治愈 Web 套件 —— 脚手架闭包、一次粘贴、一个播报区

Status: implemented

[English](2026-11-02-web-suite-healing-scaffold-paste-announcer.md) | 中文

## 问题

这棵树上的 `pnpm run test:web` 一直无法启动：scaffold profile 无法导入 `@deepseek-ai/dsh-generation-pollinations` 与 `@deepseek-ai/dsh-client-ui-fabrica`，84 个测试文件里 78 个在启动即死，下游什么都不用谈。脚手架治好之后，浮出三个真实缺陷，其中两个是产品 bug：

- **一次粘贴产生两个附件。** 输入框的 React `onPaste`（在 React root 容器上委托）与 `ui-attachment` 挂在 `document` 上的原生 paste 监听同时处理了同一个剪贴板事件——DOM 监听不认 `defaultPrevented`，每张粘贴的图片都进草稿栏两次。已提交的快照测试钉住一张图，而自原生监听落地以来这些测试就没再跑过。
- **常驻的 `role="status"` 区域。** 屏幕权限控件在没有通知时也挂着一个空的读屏 live region，在 `findByRole('status')` 查询里与应用的其他 live region 相撞（整页拖放测试找到了两个）。
- **Windows 种子 fixture 停止解析。** `realizeSeedFixture` 把工作区路径裸注进 JSONL fixture 文本；Windows 盘符路径的反斜杠产生非法 JSON 转义，杀死了所有携带 `{{cwd}}` 的种子（chat-scroll contract、lifecycle chrome）。

## 决策

- **脚手架闭包是 app manifest 的职责。** profile 模块回退按 `apps/cli/package.json` 的依赖闭包（INSTALL_ANCHOR）做 BFS 治愈，bundle manifest 不在这个闭包里。两个新行的包直接进入 `apps/cli` 的 dependencies，与其余每个 client 行的解析方式一致。
- **粘贴的认领在认领处强制。** 输入框对它看到的每一次粘贴（文件或文本）都已通过 `preventDefault` 认领；`ui-attachment` 的 document 监听现在见到 `event.defaultPrevented` 即返回——继续独享输入框之外的粘贴，也绝不重复 intake 已认领的。顺序是结构性的：委托的 root 容器监听在冒泡路径上先于任何 `document` 监听。
- **live region 只在有话说时存在。** 屏幕权限播报区只在设有通知时渲染——通知与它的区域同一次 render 挂载，树上不再有空的 status 区域。
- **fixture 替换尊重 JSON 平面。** `{{cwd}}` 以 JSON 转义后的路径注入（JSONL 种子里每处出现都在字符串字面量内）；随后的 parsed-cwd 重写在 POSIX 上保持空转，只在存在转义处才有意义。
- **随附花名册的期待跟随平台折叠。** `EXPECTED_TOOLS` 现在组合平台成员：Windows 上是 `pwsh` 加 machine-power 一对，其余平台是 `bash`，与 preset 行自己的 `disabled: !!js` 折叠一致。

## 后果

Web 套件在 Windows 上重新完整启动，composer 的 intake 链处处单次添加：React handler、document 监听、文件选择器、拖放都汇入同一个有闸的入口。aria goldens 已随空 status 区域的消失重新推导（一次 `DSH_SNAPSHOT=refresh`）。套件里剩余的红项已分类、归别处所有：Windows shell 折叠（驱动 `bash` 的场景）、turn-progress 读数与挂起流等待的相互作用、cordis fixture runner、`hmr-live` 的 `spawn pnpm ENOENT`，以及 plugin-config 测试仍钉在 `60000` 的 shell 超时默认（先于它的 `120_000` schema 默认）。

## 测试

对重建后的 bundle，`command-image-envelope.snapshot.ts` 与 `image-display.snapshot.ts` 全绿（7/7）；ui-screen-picker 套件保持 8/8；ui-attachment、ui-screen-picker、ui-conversation 三个 client 套件 536/537，仅剩预存的 input-bar 光标测试红。
