# Agent Note: Fábrica IA status in the voice prompt

Status: implemented

English | [中文](2026-11-26-fabrica-ia-voice-context.zh.md)

## Problem

The voice persona speaks only what the model writes in its `Fala:` line. The Fábrica IA panel knows the current cycle, next step and running state, but that fact never reached the conversation brain or the Thinker, so the assistant could not say "etapa 3 de 7" without being told first. A prompt context cannot read files asynchronously and has no session until assembly, which ruled out a naive per-turn read inside the persona text.

## Decision

`packages/host/apiproxy/src/fabrica-ia-context.ts` folds the four fixed `FABRICA-*.md` files from the session cwd with synchronous reads, reusing the parsers in `fabrica-ia.ts`, and renders one bounded pt-BR line. `ApiProxyService` contributes it as `systemPrompt.context('fabrica-ia:status', order 105)` and takes the workspace root from `context.agent?.session.header.cwd`. Missing or unreadable files add nothing. The `fabrica` and `super-autonomous` personas now instruct the Talker to state the cycle in `Fala:` from that line and never invent numbers. The Thinker inherits the same snapshot when it delegates, because the context is assembled for every host agent.

## Consequences

The system-prompt service logs each materialized context as a runtime-context snapshot, so the model-visible fact needs no new session event. Four small files are read synchronously per assembly and excerpts are clipped, keeping the prompt bounded. Rotator health and token totals stay panel-only: they need async probes and carry no durable progress fact. Sessions without a cwd contribute nothing, so agentless diagnostics are unchanged.

## Alternatives considered

- Let the model read the files with its filesystem tool each turn: rejected because it depends on the model choosing to look, and would not give the Talker a spoken line before it answers.
- Extend the GET `/api/fabrica` response into the conversation payload: rejected because that carrier is browser-facing and the Thinker runs host-side without it.
- Register a per-agent prompt variable refreshed by a scheduled job: rejected because an extra owner and lifecycle would duplicate the synchronous snapshot the context already provides.

## Testing

`packages/host/apiproxy/tests/fabrica-ia-context.spec.ts` pins the rendered line, absent sections, clipping, the file fold and the no-workspace arm. Typecheck 0, 7 context tests, 136 cordis configs.
