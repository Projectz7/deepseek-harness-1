# @deepseek-ai/dsh-generation

[English](README.md) | 中文

媒体生成能力 seam：一个由设置驱动的提供方注册表，带重试、限时图像分发和已完成生成记录。

## 契约

- `ctx.generation.register(provider)` 在唯一且非空的注册表 id 下挂载一个 `GenerationProvider`；返回的 disposer 随调用插件 fiber 卸载它，重复或空名称快速失败。
- `ctx.generation.resolve(request)` 把调用方请求变成完全具体的 spec：提示词去除首尾空白，边长收敛到 `[16, maxImageDimension]`，缺失的 seed 按调用派生，使一段对话能用同一 seed 迭代一次生成。
- `ctx.generation.generateImage(request, signal?)` 把 spec 分发给活跃提供方，对限流与瞬时失败应用重试策略，为每次尝试限定墙钟预算，并返回附带出处（提供方、seed、模型）的图像。
- 每次完成的生成在输出通过部署上限后以 `generation/completed` 公布；监听者是同步记录器。
- 错误配置快速失败：未知或缺失的活跃提供方以及跨字段配置违例都在最早可解析处抛出。

提供方以 `GenerationRateLimitedError`（遵循 advisory `retryAfterMs`）或 `GenerationTransientError` 表示策略可以重试的失败；`GenerationTimeoutError` 标记单次尝试预算耗尽；其余错误在第一次尝试即传播。调用方中止会中止提供方尝试和任何退避等待。

## 配置

| key | 默认值 | 说明 |
| --- | --- | --- |
| `provider` | `pollinations` | 活跃提供方的注册表 id。 |
| `imageWidth` | `1024` | 请求未携带宽度时应用的栅格宽度。 |
| `imageHeight` | `1024` | 请求未携带高度时应用的栅格高度。 |
| `maxImageDimension` | `2048` | 单个解析后边长的含上限；等于附件存储的规范化尺寸限制，因此尺寸内的图像总能通过规范化准入。 |
| `maxImageBytes` | `4194304` | 单张生成图像编码字节的含上限；等于附件存储的规范化字节预算。 |
| `retryMaxAttempts` | `3` | 一次分发可进行的提供方尝试次数。 |
| `retryInitialDelayMs` | `1000` | 尝试之间的基础退避延迟；每次失败翻倍。 |
| `retryMaxDelayMs` | `8000` | 单次退避延迟的含上限。 |
| `requestTimeoutMs` | `120000` | 单次提供方尝试的墙钟预算。 |

`imageWidth`/`imageHeight` 不得超过 `maxImageDimension`，`retryInitialDelayMs` 不得超过 `retryMaxDelayMs`；违例在加载期、经构造函数或设置 validate 钩子失败。该 section 可由用户通过 `generation` 设置命名空间覆盖。

## 事件

- `generation/completed(record)` — 每次成功分发后喂入的同步记录器；记录携带提示词、提供方、模型、seed 和输出事实。抛错使生成调用失败。

## 扩展点

- 注册一个 `GenerationProvider`（`name` 加 `generateImage(spec, signal)`）以添加后端；当 `generation.provider` 点名它时，分发以它为目标。
- 监听 `generation/completed` 以做持久生成记录。

## 模型体验

无。该运行时不加入任何模型请求；构建其上的工具 Consumer 自行记录自己的 schema 和附件影响。

## 已知限制与待完成工作

- 视频生成（分镜 keyframe 加宿主 ffmpeg 组装）在后续阶段以 `generateVideo` spec 和记录变体加入本 seam。
- 高级 Summer Engine MCP 提供方挂在 `summer` 服务器之后，在人工完成登录前保持默认关闭。
