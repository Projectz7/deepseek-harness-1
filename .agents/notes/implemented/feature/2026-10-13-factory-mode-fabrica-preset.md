# Agent Note: Factory mode — the fabrica preset, guardrails, voice, and the Fábrica widget

Status: implemented

English | [中文](2026-10-13-factory-mode-fabrica-preset.zh.md)

## Problem

The owner runs the harness as an autonomous software factory: one directive is given, and the agent cycles — plan, execute, test, report — until the objective is complete, without per-step confirmation. The stock compositions assumed an interactive pilot on every turn, so long-running directives either stalled on questions nobody answered or ran desktop actions with no owner gate at all. The factory also needed its own instrumentation: a written durable memory (plan, state, daily log, report), a morning routine and a watchdog while the owner is away, spoken interaction in pt-BR without paid services, and a GUI surface where the owner can see the cycle, the tokens spent, and the health of the key rotator at a glance. The model layer (nvidia route + key rotator on port 3082) was explicitly out of scope and had to stay untouched.

## Decision

One preset, `fabrica`, owns the composition: it assembles the autonomous-cycle toolchain around any session that adopts it. Complexity routing is **composition-based**: the deployment routes a task's complexity by which composition it runs under — routine interactive work stays on the standard preset, while a factory directive adopts `fabrica`, which brings its own tools, guardrails, and instrumentation rather than any loop change. The agent loop itself is untouched; everything below is plugin composition.

- **Fase A — the preset.** `fabrica` joins the shipped agent presets: it enables the planning/execution tools the cycle needs and composes auto-approve for routine steps. It deliberately leaves desktop control out of auto-approve (below). The [factory tool note](2026-08-11-factory-mode-fabrica-preset.md) owns the tool-fabrica contract: the plan/state/report file protocol and the three named human-escalation cases.
- **Fase B — the Lyora Kai skill and durable memory.** The `lyora-kai` skill plus the pt-BR persona carry the factory discipline; the durable memory lives in `$DSH_HOME/FABRICA-MEMORIA.md` and the per-workspace `FABRICA-*.md` files (PLANO, ESTADO, DIARIO, RELATORIO) that the cycle reads and rewrites.
- **Fase C — the schedule.** The morning routine (07:30) and the two-hour watchdog come from the schedule capability: cron-driven wake-ups run a pt-BR check-in that reads the memory, advances the plan, and reports. E2E coverage exercised the real schedule path green.
- **Fase D — pt-BR voice.** Dictation and spoken replies ship through the browser's own Speech Recognition and `speechSynthesis`, with the free Edge neural voice as an opt-in preference reached through the host `/api/voice.tts` route; the [voice loop Agent Note](2026-10-12-pt-br-voice-loop-and-spoken-replies.md) owns that design.
- **Fase E — desktop-control guardrails.** Desktop actions under `fabrica` require per-session owner confirmation through the interaction capability (`userQuestions.ask`, never approval auto-grants, because the fabrica preset composes auto-approve): headless and child agents are structurally denied, the owner can interrupt, a ~3-minute inactivity window self-releases the session, and every action is logged. Live validation requires the owner's explicit confirmation up front; it is requested, not simulated.
- **Fase F — the Fábrica widget.** A `shell.overlay` client plugin (ui-fabrica) renders the right-edge Fábrica tab and floating panel; a host apiproxy route `GET /api/fabrica?workspaceId=<recent>&sessionId=<current>` folds the four `FABRICA-*.md` files, rides the attached session's token-meter projection for token totals, and probes the rotator's read-only `/health` endpoint with a two-second timeout. The digest is fetched on open and on manual refresh; nothing polls.

## Alternatives considered

**A loop change to drive autonomous cycles.** Rejected: the agent loop is closed to feature work; the preset/skill/schedule seats carry the factory without touching the loop ("Plugins, not loop changes").

**Auto-approve for desktop control inside the fabrica preset.** Rejected: auto-approve is exactly what a factory composition makes dangerous on the owner's desktop; per-session owner confirmation through `userQuestions.ask` keeps a human in the only path that moves the owner's machine.

**A durable store for factory state instead of Markdown files.** Rejected: the memory files are model-written, diffable, and portable across sessions and machines; a store would add schema surface without a current consumer beyond the digest.

**Polling the digest from the widget.** Rejected: a factory cycle moves in minutes, not seconds; open-and-refresh keeps the widget at zero steady-state requests and the host probe one-shot.

**A new slot for the widget.** Rejected: ui-layout already declares `shell.overlay` for exactly this kind of occupant; composing beside other overlays is the designed route.

## Consequences

The factory runs without per-step interaction, and the owner observes it through three surfaces: the durable `FABRICA-*.md` memory (the source of truth the model itself maintains), the Fábrica widget (a read-only projection of that memory plus live token and rotator health), and the spoken pt-BR loop for hands-free operation. The trade-offs: desktop actions stall until the owner answers a confirmation — deliberate, the alternative was an unattended desktop; the widget reports only what the four fixed files and the session projection carry — richer telemetry would need a host-side collector, deferred until a current consumer exists; and the morning routine and watchdog depend on the host process being up at those times, which the watchdog's own report makes visible.

The complexity router is the composition, not a runtime service: adding a new complexity tier means authoring a preset that composes existing capabilities, and the harness needs no router code to route. **Lyora Mobile (FUTURO — roadmap note only, not implemented):** the same factory composition is intended to project onto a mobile surface one day — the widget digest route already answers a phone-sized JSON contract — but no mobile client exists in this repository, and this note records the direction without committing any build order.

## Testing

Focused suites per fase, all green: the fabrica preset e2e (schedule wake-up round-trip), the apiproxy `fabrica.spec.ts` route suite (parsers, the four-file fold, the token projection, the rotator probe fold, 400/404/500 paths, HEAD mirroring — 18 tests), and the ui-fabrica client suites (panel behavior over a stubbed fetch, apply wiring, locale completeness in both maps, HMR collapse recovery, teardown disposal — 18 tests). `pnpm run test:gui` covers the client lanes.
