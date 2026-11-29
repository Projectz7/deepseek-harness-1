# @deepseek-ai/dsh-client-ui-jarvis

English | [中文](README.zh.md)

Additive Jarvis surfaces for `dsh web`: a dedicated Settings section and a composer action button. Both are contributed through existing list slots, so no shipped page or setting is modified.

## Contract

- `settings.section` entry `jarvis` — its own page, namespace `jarvis`.
- `conversation.input.right` entry `jarvis` — fixed button opening an isolated panel.

## Known Limitations and Deferred Work

- The panel currently shows placeholder copy; host actions are ported one at a time onto the official APIs.
