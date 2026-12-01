# @deepseek-ai/dsh-jarvis-generation

English | [中文](README.zh.md)

Additive keyless image generation for the Jarvis panel. `GET /api/jarvis/image?prompt=...&width=...&height=...` proxies the free Pollinations endpoint and returns JPEG bytes. No API key, no shipped generation package modified.

## Known Limitations and Deferred Work

- Requires outbound network to image.pollinations.ai; failures surface as HTTP 502.
- Video generation is not included in this add-on.
