# @deepseek-ai/dsh-client-ui-fabrica

English | [中文](README.zh.md)

Fábrica widget: a right-edge side tab plus a floating panel that reads the Fábrica IA workspace cycle. One `shell.overlay` registration (ui-layout declares the slot; the tab composes beside any other overlay occupant) over `inject: ['slots', 'locale']`, with the status held in local component state — nothing survives a remount. The panel answers the current cycle (plan progress and next step), the running state excerpt, today's completed steps, the latest report and diary lines, the attached session's token totals, and the key-rotator health.

The status is a single `GET /api/fabrica?workspaceId=<recent>&sessionId=<current>` answered by the host apiproxy: it folds the four fixed `FABRICA-*.md` files under the workspace root, rides the session's `tokenUsage` projection when a session is attached, and probes the rotator's read-only `/health` endpoint with a two-second timeout. The widget fetches on open and on the "Atualizar" button; one AbortController owns each in-flight request and cleanup drops it on close or unmount. The [factory mode Agent Note](../../../.agents/notes/implemented/feature/2026-10-13-factory-mode-fabrica-preset.md) owns the composition.

## Model Experience

### What the model sees

Nothing: the widget is read-only presentation over workspace files and the health probe; no session event, prompt fragment, or model-visible input originates here.

### Token effect

Zero extra API turns; the status token rows report the attached session's own usage rather than adding requests.

### KV Cache effect

None; this package neither assembles nor alters any provider request.

## Known Limitations and Deferred Work

- The status read covers only the four fixed `FABRICA-PLANO/ESTADO/DIARIO/RELATORIO.md` files; any other factory artifact stays out of the panel.
- Token totals appear only while a session is attached and its token-meter projection exists; otherwise the tokens section shows "Sem dados.".
- The status refreshes on open and on manual refresh only — no polling, so a long-running cycle needs a click to re-read.
- The rotator row reports the host's own probe verdict; a refused, timed-out, or absent rotator all show the failure reason without distinguishing the cause beyond the host's folded reason string.
- The product copy is pt-BR carried in both locale maps, per the factory-mode directive; no other locale is translated.
