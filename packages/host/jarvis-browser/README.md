# @deepseek-ai/dsh-jarvis-browser

English | [中文](README.zh.md)

Additive CDP browser tools with a permission-first gate. Attaches to an existing browser's remote debugging port and exposes navigate/snapshot/source/console/evaluate through `site_explorer`. `deniedActions` and `confirmActions` enforce decisions in `tools/pre-execute` before any tab I/O.

## Known Limitations and Deferred Work

- Requires Chrome with `--remote-debugging-port=9222`; no auto-launch in this add-on.
- Uses Playwright via dynamic import; the package must be resolvable at runtime.
