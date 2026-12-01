# @deepseek-ai/dsh-jarvis-generation

[English](README.md) | 中文

Jarvis 面板的附加无密钥图片生成。`GET /api/jarvis/image?prompt=...&width=...&height=...` 代理免费的 Pollinations 端点并返回 JPEG 字节。无需 API key，不修改任何官方 generation 包。

## 已知限制与待办

- 需要访问 image.pollinations.ai；失败返回 HTTP 502。
- 本 add-on 不包含视频生成。
