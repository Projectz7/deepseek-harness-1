# @deepseek-ai/dsh-jarvis-screen

English | [中文](README.zh.md)

Additive Windows screen capture and desktop input for the Jarvis panel. Serves `GET /api/jarvis/screen` (a bounded PNG data URL) and `POST /api/jarvis/screen/input`. Uses short-lived PowerShell with System.Drawing and user32; no native npm dependency.

## Known Limitations and Deferred Work

- Windows only; other platforms return HTTP 500 from the capture route.
- Input is limited to move, click, type and key with a plain text payload.
