# generation/：媒体生成能力家族

[English](README.md) | 中文

本家族通过可插拔提供方生成媒体：现阶段为图像，分镜视频在后续阶段加入。完成的输出以附件形式送达模型，模型因此能看到并迭代自己生成的内容。

| 包 | 职责 | ctx 键 |
|---|---|---|
| [`generation/`](generation/README.zh.md) | 定义生成运行时：设置支持的提供方注册表、spec 解析、带重试的图像分发 | `ctx.generation` |

提供方包注册到 `ctx.generation`；面向模型的工具在其 Consumer 落地后加入本组。
