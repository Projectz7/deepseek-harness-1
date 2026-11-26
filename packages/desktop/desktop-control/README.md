# @deepseek-ai/dsh-desktop-control

English | [中文](README.zh.md)

Owner-scoped desktop input control seam. `DesktopControlService` registers as `ctx.desktopControl`, mints opaque lease ids, routes driver creation through registered providers, fences every dispatch to the exact live `Agent`, and awaits driver quiescence when that agent or the service disposes. A lease is the unit of consent: it lives while the owner acts, auto-releases after inactivity, and ends exactly once.

## Contract

- Drivers register one stable `type` and return a driver whose `close()` runs exactly once per created instance; a close failure is reported, never re-opened, and never keeps the consent grant alive.
- One live lease exists per owner. A second `acquire` while the lease lives fails with `LEASE_EXISTS`; an ended lease does not block a fresh acquisition.
- `dispatch` accepts only the exact lease owner. Without a lease it fails with `NO_LEASE`; after the lease ended it fails with `EXPIRED_LEASE` so the consumer renews consent instead of retrying blind.
- Each dispatch attempt counts as activity and re-arms the `idleReleaseMs` inactivity window. Inactivity release, owner disposal, explicit release, and service disposal all end the lease through the same awaited teardown.
- `status()` reflects lease state after the commit point only; ended leases report their `endedReason` until the owner acquires a new lease.
- The service asserts owner liveness at acquisition (`OWNER_NOT_LIVE` for an agent the registry does not know) and keeps owner cleanup attached to the owner's scope, so agent disposal releases the driver without a manual step.
- The seam contains no confirmation prompt, tool schema, PowerShell policy, or input-synthesis code. The confirmation ask and model presentation live in `@deepseek-ai/dsh-tool-desktop-control`; platform input synthesis lives in providers such as `@deepseek-ai/dsh-desktop-control-win`.

## Model Experience

### Indirect consumer

#### What the model sees

Nothing directly. This package registers no prompt or tool; `@deepseek-ai/dsh-tool-desktop-control` owns visible schemas, the per-session confirmation, and result text.

#### Token effect

None directly. Lease state stays process-local until the consumer returns a bounded result.

#### KV Cache effect

No direct invalidation; the named consumer owns request-prefix changes.

## Known Limitations and Deferred Work

- Leases are process-local and are not restored after a harness restart.
- Cross-agent sharing is intentionally absent; a lease is bound to the exact live agent that requested it.
- The full per-action audit is the session log: every action is one logged tool call with its arguments and result, so this package keeps counters, not a second action journal.
