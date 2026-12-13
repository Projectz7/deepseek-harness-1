# @deepseek-ai/dsh-jarvis-tool-screen

English | [中文](README.zh.md)

Additive model tools for machine power on Windows: `screen_capture` (with VLM analysis) and `machine_input`. Self-contained PowerShell bridge, no removed-service dependency.

## Known Limitations and Deferred Work

- Windows only; other platforms refuse at execute time.
- VLM analysis needs an NVIDIA API key; without one the image is still attached but the description field notes the absence.
