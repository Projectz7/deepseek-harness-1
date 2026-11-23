# Agent Note: Jarvis gap analysis — reuse-first roadmap for DSH

Status: proposal

English | [简体中文](2026-11-22-jarvis-gap-analysis-reuse-first.zh.md)

## Problem

The owner wants a Jarvis-class assistant: real-time voice conversation while deep work runs in the background, with live access to the web (inside the conversation tab), programs, and screens. The recurring risk is rebuilding things that already exist upstream. This note audits what DSH has today, what NVIDIA/OpenCode already ship, and proposes a reuse-first roadmap.

## What DSH already has (verified in tree)

- **Voice (cascaded, browser-native):** `ui-voice` (SpeechRecognition `pt-BR`, continuous + interim results, 5s silence hold, speak-digest loop, "Falar respostas" setting) and `ui-listen` (per-message read-aloud via `speechSynthesis`); optional neural TTS through the host `/api/voice.tts` route (Edge TTS patch).
- **Background work:** `tool-subagent` with `backgroundMode: continuable` in the fabrica preset, jobs registry, fabrica cycles, auto-approve.
- **Screen/VLM:** `screen_capture` (PowerShell GDI + VLM structured analysis via NVIDIA NIM, cropped region capture) and `machine_input` (real user32/SendKeys mouse/keyboard).
- **Web:** `browser` service + `tool-browser` (Site Explorer with Playwright/CDP attach: navigate/click/fill/snapshot/console/source/evaluate) and a `ui-browser-tab` client package kept **out of the shipped roster** because it injects host-only services. The favicon/URL-in-chat surface is not implemented.
- **Model routing:** NIM rotator v3 + census; 12 live models; OpenRouter provider with Kimi K3.

## What the upstream projects already solved

### NVIDIA Nemotron Voice Agent (build.nvidia.com + NVIDIA-AI-Blueprints/nemotron-voice-agent, Apache-2.0 + CC-BY-4.0)

- Cascaded voice pipeline: Nemotron ASR (streaming) -> LLM -> Magpie TTS, **sub-second E2E latency** with VAD/EOU turn-taking, interruption (barge-in), multilingual TTS, tool calling.
- **Frontend/Backend Agent pattern — exactly the Jarvis requirement.** A fast "Talker" LLM owns the conversation and exposes `call_backend` / `cancel_backend` as internal tools; it replies immediately ("Sure, I'll get on that"), keeps talking while a "Thinker" backend agent plans and runs tools. Cancel on "never mind", no stale results. Filler text after 0.3s, timeouts, retry limits. Pipecat's `LLMWithBackend` implements the same with a `delegate` tool (alpha).
- **Nemotron Omni subagents**: one multimodal model handles audio+video+webcam understanding while the voice loop stays responsive — a direct fit for the "IA que vê e trabalha" requirement.
- Agent skills (`nemotron-voice-agent-builder`, `-deploy`) and an **OpenAI Realtime-compatible gateway (`WS /v1/realtime`)** — external voice clients can attach.
- Reusable without NVIDIA hardware: the **architecture and prompts** are Apache-2.0; cloud profile runs on CPU with an NVIDIA API key (already in the rotator pool).

### OpenCode browser pane (anomalyco/opencode, PR #63002 + #46531)

- A Chromium pane **inside the conversation tab**: links open beside the chat, persistent signed-in profile, cookies import from Chrome/Edge/Firefox/Safari + 11 others, extensions, per-site permissions, dialogs/prompts rendered in-app, "open in default browser" manual escape hatch.
- Agent browser tools with explicit tab IDs and CDP: `tabs.open/list`, `snapshot` (AX tree), `find`, `evaluate`, `wait`, `network.get`, `reload`, screenshots. Permission gates deny per operation; page content treated as untrusted. `focus: false` keeps agent tabs in background.
- Architecture: server plugin -> authenticated RPC -> desktop Electron CDP; 5 MiB transfer caps. DSH already has the server-side half (`tool-browser` CDP attach) and the `ui-browser-tab` package — the missing piece is the embedded Chromium pane + link wiring + permission surface.

### NeMo Gym (NVIDIA-NeMo/Gym, Apache-2.0)

- `interactive_browser` environment: navigate/click/type/observe a live page with pluggable Playwright (local) or CDP (remote) backend, plus verifiers. Useful as a **test harness** for the Jarvis web-navigation loop, not as runtime code.

## Gap analysis — prioritized

| # | Gap | Reuse source | Risk/effort |
|---|-----|--------------|-------------|
| 1 | **Talker/Thinker split** — today a single agent blocks while working; the voice loop can't keep talking during a tool call | NVIDIA Frontend/Backend agent pattern + Pipecat `LLMWithBackend` (`delegate`/`call_backend`/`cancel_backend`) | Medium — biggest UX win; can be implemented with DSH's existing `tool-subagent` continuable as the backend and a small frontend prompt/tool pair |
| 2 | **Barge-in / VAD / EOU** — current loop uses a fixed 5s silence hold; no interruption | NVIDIA blueprint VAD/EOU config + Silero VAD strategy | Medium — browser SpeechRecognition has no raw audio for VAD; either keep the hold and add a "cancel" voice command, or move to a streaming WS transport |
| 3 | **Embedded browser pane** — DSH's `ui-browser-tab` is dormant; links don't open in-chat | OpenCode browser pane design (profile, tab model, permission gates, CDP RPC) | High — Electron/WebView surface; but `tool-browser` already does CDP attach, so start by activating a minimal pane |
| 4 | **Real-time gateway** — no WS `/v1/realtime`; voice goes through browser APIs only | NVIDIA OpenAI-Realtime-compatible gateway + Pipecat transport | Medium — only needed if barge-in/low latency require streaming audio |
| 5 | **Multimodal subagent** — VLM screenshot analysis is one-shot, not a live "vision companion" | Nemotron Omni subagents example | Medium — extend screen tools with a periodic/live camera + audio understanding subagent |
| 6 | **Filler text & progress reporting** — no spoken "estou working nisso" while backend runs | `THINKER_FILLER_THRESHOLD_SECONDS` pattern; DSH `turn-progress` readout | Low |
| 7 | **Task cancellation from voice** — "esquece isso" doesn't cancel background work | `cancel_backend` + DSH `interrupt_agent` / job_kill | Low |
| 8 | **Web-navigation test harness** — no automated eval for "browse a competitor site and report" | NeMo Gym `interactive_browser` + Playwright | Low-medium |

## Proposed roadmap (reuse-first)

1. **Talker/Thinker via existing subagent seam (weeks 1-2):** add a `delegate_task`/`cancel_task` tool pair to the voice-facing preset; the delegate spawns a `continuable` subagent, returns a fixed pt-BR acknowledgement, and posts results back as silent context the Talker can relay. Port the NVIDIA prompt rules (self-contained requests, cancel on topic switch, 2-attempt retry cap, filler text). No new transport.
2. **Filler + cancellation + progress (week 2):** speak a filler after 0.3s of pending backend work; wire "cancela/para/esquece" to `subagent.interrupt` / `job_kill`; reuse `turn-progress` for the visual readout.
3. **Activate the browser pane minimally (weeks 3-4):** register `ui-browser-tab` with an explicit opt-in, open CDP-backed tabs via `tool-browser`, render links in chat as tab opens; borrow OpenCode's permission-first tool contract and untrusted-page rule. No cookie import/extensions in v1.
4. **Consider a realtime transport (later):** only if barge-in proves impossible with SpeechRecognition; evaluate NVIDIA's WS gateway + Pipecat against DSH's SDK transport.
5. **Omni vision subagent + NeMo Gym evals (later):** reuse the multimodal subagent example; build 5-10 browser tasks as regression tests.



## Execution status (2026-11-22)

| # | Item | Status | Commit |
|---|------|--------|--------|
| 1 | Talker/Thinker | DONE — persona delegates to continuable subagent, relays report, cancels on stop | 6682e96dc5 |
| 2 | Filler + cancelamento por voz | DONE — contextual ack replaces the fixed filler; `para/chega` cancels via barge-in + `interrupt_agent` | a6dfb13110, d282b1826c |
| 3 | Painel de browser na conversa | DONE — host `browser.*` RPC domain, client browser face over RPC, `ui-browser-tab` boot row, and chat http(s) links opening in the attached CDP tab | f7dff93b05, abf77621c5, 4baadee3bf, c9543713e8 |
| 4 | Barge-in real | DONE — short-lived pt-BR recognizer watches for stop phrases while the digest speaks | d282b1826c |
| 5 | Visão companheira multimodal | DONE (prompt level) — desktop-app focus via screen_capture + VLM structured analysis + region zoom | ae2cf3194e |
| 6 | Testes de navegação | DONE (contract level) — first tool-browser suite pins site_explorer actions/scaffold explore report | ae2cf3194e |

### How item 3 was delivered

1. `browser.getTab` / `attachViaCdp` / `detach` / `navigate` added to the Host RPC domain (contract + zod schemas + carrier + `IApiClient`), backed by the host `BrowserService` (Playwright/CDP stays on the host).
2. `provideClientBrowser` in the client runtime binds `connection.api.browser` into the client fiber as `ctx.get('browser')`, so the widget resolves without importing the host service.
3. `ui-browser-tab` registered as a normal boot row; the patch comment now records that the bridge exists.
4. A document-level click listener in the widget claims only absolute http(s) anchors from chat (unmodified clicks) and calls `browser.navigate`; every other click keeps native behavior. Four jsdom specs pin the contract.
5. Full build green, verify-cordis-config 136, apiproxy 416/416, web boot smoke green (only the pre-existing svg assertion fails).

## Deferred by decision

The real-time WS `/v1/realtime` gateway (NVIDIA's OpenAI-Realtime-compatible transport) was listed as a conditional step — needed only if barge-in proved impossible with browser SpeechRecognition. Barge-in was delivered with a short-lived second recognizer watching for pt-BR stop phrases, so the gateway is not required. Revisit if the owner wants full-duplex streaming audio (speech and listening simultaneously) rather than the current turn-based loop with interruption.

## Decision

Prefer adapting NVIDIA's **Frontend/Backend agent pattern** and OpenCode's **permission-first browser tool contract** over inventing new protocols. DSH already supplies the seams (subagent continuable, tool-browser CDP, client slots, settings, credentials); the work is composition + prompts + one UI surface, not a rewrite.

## Consequences

- The Talker must never claim to have done work itself; the frontend/backend separation is a contract enforced by prompts and tool availability.
- Browser content remains untrusted; the agent sees AX snapshots, never executes page text as instructions.
- The pane must be opt-in until its permission model matches OpenCode's deny-per-operation behavior.
