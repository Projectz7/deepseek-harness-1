# generation/ — media generation capability family

English | [中文](README.zh.md)

This family generates media through pluggable providers: images now, storyboard video in a later phase. Completed outputs reach the model as attachments, so the model sees and refines what it generated.

| Package | Role | ctx key |
|---|---|---|
| [`generation/`](generation/README.md) | Defines the generation runtime: settings-backed provider registry, spec resolution, retrying image dispatch | `ctx.generation` |

Provider packages mount on `ctx.generation`; model-facing tools live in this group once their Consumers land.
