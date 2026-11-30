# @deepseek-ai/dsh-jarvis-fabrica

English | [中文](README.zh.md)

Additive Fábrica IA cycle status for `dsh`: contributes a `systemPrompt.context` line and serves the same status at `GET /api/jarvis/fabrica?sessionId=...`. Reads only the four fixed `FABRICA-*.md` files under the session workspace and degrades every missing file independently.

## Known Limitations and Deferred Work

- The endpoint is read-only; starting or advancing a cycle remains the agent's job.
