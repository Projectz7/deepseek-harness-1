# Agent Note: turn stream progress readout

Status: implemented

English | [中文](2026-10-14-turn-stream-progress-readout.zh.md)

## Problem

The owner runs long agent turns and had no sense of how far along a response is: the only running signal was a shimmering "Deep diving..." label plus an elapsed clock. Long decode phases look frozen, and a stalled stream is indistinguishable from a slow one. The ask is a download-bar experience for the conversation: a percentage, the tokens emitted so far, the current decode rate, and a remaining-time estimate.

## Decision

The `ChatView` turn readout (`TurnStatus`) gains a streaming phase. A new pure module, `chat/turn-progress.ts`, owns the math; the component owns only sampling and display.

- **Reading the stream**: `runningAssistantChars(order, nodes)` scans at most the trailing eight order keys for the newest `assistant-step` node and, when its `data.status` is `running`, sums generated chars over its `text` and `reasoning` blocks. Between steps (first-token wait, tool execution) it returns 0 and the readout falls back to the existing shimmer label. The scan is bounded and returns a primitive, so the uSES selector stays stable across frames.
- **Progress math**: `streamProgress` derives `tokensSoFar` (chars ÷ 4), `tokensPerSecond` (chars delta over the oldest sample still inside a rolling 10s window, requiring at least a 2s span), `percent` (tokens against the 16,384-token output ceiling, clamped to 0–99 while the stream is open), and `etaMs` (remaining tokens ÷ rolling rate; null while unmeasurable or at the ceiling).
- **Display**: once tokens are non-zero the readout renders the bar (`turnProgressTrack`/`turnProgressFill`, fill width = percent) plus `{percent}% · {tokens}/{ceiling} tok · {rate} tok/s · ~{eta}` and, past the 15s gate, the elapsed clock. Labels ride the new `turn.progress.running` locale key (the formerly hardcoded "Deep diving..." copy), so zh and en both carry it.
- **Estimation honesty**: the client has no per-model `maxTokens` channel, so `OUTPUT_CEILING_TOKENS` is a display ceiling, not a provider fact; the durable token-meter projections stay the authority for settled steps. When the response ends early the bar simply stops below 100% and the settled StatsLine shows the real figures.

Component sampling state (mirror ref + sample array) stays local to `TurnStatus`; no store, no new slot, no public export leaves the package.

## Alternatives considered

**A server-side projection carrying live usage.** Rejected: the session snapshot already streams the partial blocks; a new host projection for display-only numbers violates "publish state only at its commit point" for a fact the client can derive.

**Percent against historical turn size.** Rejected: the first turn of a session has no history, and an adaptive denominator makes the bar lie. The output ceiling is a hard provider limit the stream actually stops at.

**Removing the idle watchdog instead.** Rejected: unrelated to this readout; the stall signal belongs to the LLM adapter configuration, and the readout makes a slow-but-alive stream visually distinct from a dead one.

## Testing

`turn-progress.client.spec.ts` covers every branch of the math (char sums over mixed blocks, the settled/interrupted/missing-node reads, the eight-key bound, window anchoring, char regression, ceiling clamps, token rounding) and the component case in `chat-view.client.spec.tsx` drives the full readout under fake timers: bar width mirrors the percent, the rate and ETA appear once the window fills, the clock joins past the 15s gate, and the idle stream drops rate and ETA while tokens remain. The three former "Deep diving..." text asserts now pin the zh locale string. Typecheck and the package suites are green.

## Consequences

A running turn now reads like a download: how much has been produced, how fast, and roughly how long until it ends. The estimate is only as good as its window — a model that pauses mid-reasoning shows a rate of zero and loses its ETA until tokens resume, which is the honest reading of that state. If a per-model `maxTokens` ever reaches the snapshot contract, `OUTPUT_CEILING_TOKENS` should be replaced by it.
