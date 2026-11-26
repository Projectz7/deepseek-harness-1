# @deepseek-ai/dsh-command-plugins

[English](README.md) | 中文

面向人的 `/plugins` 命令,承担两项工作:在运行时启用或禁用模型工具以适配限流 API,并在核心启动之后按需挂载 Jarvis 扩展(屏幕、浏览器、桌面)。扩展从不随启动加载:核心始终干净启动,每个扩展挂载在自己的 fiber 中——失败会作为命令结果上报,而应用继续运行(故障隔离)。

## 命令契约

| 输入 | 结果 |
|---|---|
| `/plugins`、`/plugins list` | 工具矩阵及扩展加载状态。 |
| `/plugins ext` | 扩展目录:ID、分组、简介、加载状态。 |
| `/plugins disable <tool>`、`/plugins enable <tool>` | 立即拒绝/放行一个模型工具(守卫与提示过滤读取实时状态)。持久化到 `~/.dsh/plugins.json`。 |
| `/plugins preset <light\|standard\|minimal>` | 立即批量切换工具掩码。 |
| `/plugins reset` | 立即重新启用全部工具。 |
| `/plugins load <tela\|navegador\|desktop\|jarvis\|id>` | 按依赖顺序挂载扩展,每个彼此隔离。加载会自动启用其模型工具。 |
| `/plugins unload <...>` | 卸载扩展,先卸依赖方。 |

分组别名:`tela`(screen-capture + tool-screen)、`navegador`(browser + tool-browser)、`desktop`(tool-desktop-control)、`jarvis`(全部五个)。模型工具名(`screen_capture`、`site_explorer`、`desktop_control`)也可以作为加载目标。已加载的扩展刻意不做持久化:每次启动都干净打开,由用户随后激活。

## 组合

生产方注入 `commands` 与 `tools`。自定义应用挂载其 owner 外加本插件:

```yaml
- id: commands
  name: '@deepseek-ai/dsh-commands'
- id: command-plugins
  name: '@deepseek-ai/dsh-command-plugins'
```

随发行版交付的 web bundle 在宿主层注册本命令,因此所有会话共享同一个加载器:每次应用启动执行一次 `/plugins load jarvis` 即可。

## 模型体验

### 人的 `/plugins` 控制

#### 模型所见

斜杠输入与直接的状态/错误输出不会进入模型请求。被禁用的工具从模型收到的工具目录中消失(系统提示组装按轮次过滤);被拒绝的调用返回一条指明重新启用命令的守卫消息。新加载的扩展从下一轮起出现在目录中,因为 schema 提供方在每次组装时读取实时注册表。

#### Token 效应

每个被禁用的工具都会从每次请求中移除其 schema(约 0.3–1.8K 字符)。`light` 预设大约削减一半目录,这正是让 DeepSeek Free 路由保持响应能力的关键。

#### KV 缓存效应

只要工具集未变动,目录段保持字节一致,前缀缓存复用在命令之间不受影响;每次禁用、启用、加载或卸载都会把该段重写一次,使下一请求的已缓存目录前缀失效。

## 已知限制与后续工作

- 加载/卸载路径有一个免密钥的 REAL 组合 e2e(`tests/plugins-load.e2e.ts`):它在子进程中通过真实 Loader 启动一个仅用于测试的 `cordis.yml`,通过真实 `commands` 服务驱动 `/plugins`,并断言命令输出、代理可见的工具名册,以及持久的 `command/run` 与 `command/done` 事件,src 与 lib 两种启动模式均覆盖。lib 模式下的扩展包解析仍由交付它的组合负责:e2e fixture 把五个扩展包声明为运行加载器的那个包的 devDependencies,而 web bundle 在消费方层面声明它们。
- `tool-desktop-control` 注入 `desktopControl` 服务,但扩展表没有声明服务条目:在缺少基础 `desktopControl` 服务的组合上,fiber 会挂载却永不 apply,而 `/plugins` 仍报告 `loaded.`。交付 `/plugins` 的组合会在基础层提供该服务(fabrica 预设与 e2e fixture 都是如此)。把 `loaded.` 改为按扩展报告等待状态需要 owner 拍板;暂缓。
- `ui-browser-tab` 与 `ui-screen-status` 浏览器小部件保持停用:它们的浏览器侧注入仅宿主可用的服务,在客户端永远无法解析。它们需要先有宿主 Remote API,才能按需加载。
