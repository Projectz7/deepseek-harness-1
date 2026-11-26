# dsh-session

English | [中文](README.zh.md)

Event-sourced session log and in-memory store. A `Session` is the append-only source of truth for an agent's whole interaction history — the LLM message history is *derived* from it. A **surface** layer (an ordered projection of message-producing events) is maintained on top of the raw log for efficient derivation and compaction.

The optional `@deepseek-ai/dsh-session/invariant` companion registers this package's relational trace checks with `ctx.invariants`: monotonic sequence numbers, turn/step enclosure, and same-step tool call/result pairing. It replays existing sessions when loaded or reloaded; storage validation, snapshotting, freezing, cited source-event validation, and surface acceptance remain always-on responsibilities of the root session package.

## Service: `SessionStore` (ctx key: `sessions`)

Creates and holds event-sourced `Session` instances. Persistence is intentionally not implemented here — plugins subscribe to `session/event`, flush on `session/flush`, and may mirror the paired `session/created`/`session/disposed` lifecycle.

### Public API

- `ctx.sessions.create(id?, { seed?, meta? }?)` validates and detaches durable seed/header data, fills the version and id, defaults `createdAt` to now, publishes the session, and binds it to the calling fiber. Persisted reconstruction supplies its original `createdAt`, `seedLength`, and `delegationDepth`.
- `ctx.sessions.flush(session)` dispatches the awaited parallel durability checkpoint through the session's captured scope. Every listener starts and the call waits for all to settle before reporting failure; unpublished, detached, and stale objects reject.
- `ctx.sessions.fork(source, boundary?, childSessionId?): Session` — Resolve a live session object or id, select a seed through the inclusive `boundary` event seq (default: current last event), require that prefix to end outside an open turn, and create a live child session with lineage metadata.
- `ctx.sessions.get(id: SessionId): Session | undefined`
- `ctx.sessions.list(): Session[]`

#### Advanced: ordered-teardown lifecycle primitives

Use the split lifecycle only when teardown must be ordered with another resource:

- `prepare(id?, options?)` validates and constructs without publication.
- `enter(session)` performs the collision check, publishes without announcing, and returns an entry-bound idempotent detach. Concurrent same-id preparations are allowed, but only one entry succeeds; a stale detach cannot remove its replacement.
- `announce(session)` emits the single creation edge and rejects repeat or reentrant announcements. Detach during that dispatch is deferred and later emits the paired disposal edge; an unannounced entry emits neither lifecycle edge.

`dsh-agent-loop` uses this split so final loop flush precedes session detach; see the [ownership Agent Note](../../../.agents/notes/implemented/architecture/2026-06-18-agent-lifecycle-and-ownership-contracts.md).

### Live service events

The store pairs announced creation with disposal, publishes post-commit append notifications with per-listener containment, and provides an awaited durability checkpoint. Exact signatures and scope behavior live in the generated region of [session.md](../../../docs/subsystems/session.md#cordis-surface); payloads live in the [persistence catalog](../../../docs/persistence-catalog.md).

### Class: `Session`

Plain class (not a Cordis Service). Create live sessions through `ctx.sessions.create()` and detached replay or inspection sessions through `Session.create()`; the detached factory does not publish lifecycle events or bind the session to a fiber.

- `session.append(type, data, opts?)` snapshots and freezes durable data and surface metadata, validates marker shape, cited source-event seqs, complete turn-step enclosure, and correct event-type/value pairing. Fails if the new event would violate turn-step nesting, if `data` contains malformed markers, or if cited source events are missing or out of order. Returns the appended event id.
- `session.prepend(type, data, opts?)` is like `append` but inserts at position 0 of the event list, shifting all later events. Fails if the new event would violate turn-step nesting, if `data` contains malformed markers, or if cited source events are missing or out of order. Returns the prepended event id.
- `session.replace(oldSeq, newEvent)` replaces the event at `oldSeq` with `newEvent`. Fails if `oldSeq` is out of range, if the replacement would violate turn-step enclosure, or if cited source events are broken. Returns the replaced event id.
- `session.remove(seq)` removes the event at `seq`. Fails if `seq` is out of range or if removal would break turn-step enclosure. Returns the removed event id.
- `session.freeze()` makes the session immutable — no further events may be appended, prepended, replaced, or removed. Once frozen, all prior events remain visible and valid. Returns the frozen session id.
- `session.thaw()` reverses `freeze()` — re-enables mutation. Returns the thawed session id.
- `session.getContext()` returns the per-event context map keyed by seq, containing `{ type, data, turn, step, cited }` for each event.
- `session.snapshot()` returns a JSON-serializable copy of the session state, including all events, their data, and derived metadata.

## Model Experience

#### What the model sees

The model sees the session events as a structured log of `session/event` emissions. Each event carries a `type` (e.g., `turn/start`, `turn/end`, `tool/code-dispatch-start`, `tool/code-dispatch`, `tool/result`), a monotonically increasing `seq`, and `data` with turn/step context. The model can reconstruct the complete interaction history from the session log. Verbatim system-prompt prose from tool execution or agent decisions is captured through `tool/result` content fields.

```markdown
Session events form the complete interaction trail: turn start/end boundaries, tool dispatch boundaries with root/parent/sub call IDs, and tool result outputs. The model's context is derived from this log — no message history exists independently.
```

#### Token effect

The session log itself has a bounded token footprint per event — each event carries a small, fixed set of fields (type, seq, time, data). Token growth is linear with the number of turns and tool calls. Replay and compaction operations may temporarily increase token usage during processing, but the persisted state remains bounded.

#### KV Cache effect

Append-only, prefix-stable. New events are appended to the session log and are stable once committed; the surface projection may compact or prune events, but the raw log retains all events. Cache reuse of prior session state is preserved across replays when the event sequence is unchanged. Invalidation occurs only when the session is forked, branched, or externally disposed.

## Known Limitations and Deferred Work

- **Consumer-visible gap** — turn-step nesting enforcement depends on correct `cited` source-event sequences; malformed or missing citations may be accepted in permissive modes. The `ignorable` marker on event types limits invariant strictness for backward compatibility.