# @deepseek-ai/dsh-tool-fabrica

English | [中文](README.zh.md)

The model-facing `fabrica` tool runs a fixed foreground workflow that cycles one one-time final-goal directive toward done. It demonstrates a specialized orchestration policy as an ordinary plugin over [`ctx.workflowEngine`](../workflow/README.md) and [`ctx.subagents`](../../subagent/subagent/README.md): no factory mode is added to `agent-loop`, and the same-session [goal domain](../../goal/goal/README.md) stays independent. The [factory-mode Agent Note](../../../.agents/notes/implemented/feature/2026-08-11-factory-mode-fabrica-preset.md) owns the policy, the `fabrica` preset, and deferred work.

## Contract

`fabrica({ directive, maxCycles? })` waits for the entire run. The deployment config's `maxCycles` is both the default and a ceiling on a call override. Every factory cycle starts one fresh child through `subagentProvider`; that provider must exist, support structured output, and report `inheritsParentContext: false`. The configured provider is carried as `WorkflowStartRequest.subagentProvider`, so the fixed script cannot inspect or change routing, and the resolved cycle cap is carried as `WorkflowStartRequest.maxTotalAgents`, coordinating the fixed loop with the engine's total-child backstop.

Each child receives only the directive, its cycle number and cap, the fixed factory-file protocol (`FABRICA-PLANO.md`, `FABRICA-ESTADO.md`, `FABRICA-RELATORIO.md` at the workspace root), the cross-workspace memory instruction, and the previous structured handoff. The worker reads the persisted plan and state, executes exactly one unfinished plan step, verifies it, marks it `[x]`, updates the state file, and answers three self-assessment questions that decide its report. The workspace is the directive's long-term memory; the parent conversation and prior worker sessions are never seeded.

Unless the deployment disables it, every worker also reads the cross-workspace factory memory file before planning and appends one dated line in Brazilian Portuguese when the cycle produced a durable lesson (an owner preference, an architecture decision, what worked or failed); existing lines are never deleted. `memoryFile: ''` disables that instruction, an unset value resolves to `FABRICA-MEMORIA.md` in the harness home, and an explicit value must be an absolute path.

Reports have `status: continue | complete | needs-human | blocked`, a non-empty summary, evidence, next steps, human reason, and blocker text. Status-specific semantics and the serialized `maxHandoffChars` ceiling are validated inside the fixed workflow and again at the consumer boundary. The needs-human escape hatch is prompt-enforced to three cases — an ambiguous directive at a critical decision point, an architecture decision that changes the objective, or a destructive action outside the workspace — while the schema only requires a non-empty `humanReason`. Invalid, missing, or oversized reports fail the workflow instead of being truncated or mistaken for cap exhaustion.

The successful terminal tool result is `complete`, `needs-human`, `blocked`, or `cycle-limited`, with the last bounded report and number of cycles started. The canonical envelope is `{ runId, agentsStarted, result }`; its renderer says the loop or worker reported the outcome, not that anything independently certified it. `maxResultChars` bounds only that rendered text including its truncation marker, without altering the validated report in the canonical value or the cross-cycle handoff.

An ordinary child failure produces an error naming the failed cycle and retaining the last successful handoff when one exists; the run does not retry that cycle. Fatal provider-start, transport, worker, or workflow failures remain workflow errors. Cancellation is also an error; partial output is never success.

## Lifecycle and cancellation

The caller's agent is the parent of every fresh worker, preserving cwd and lineage without copying its conversation. `exec.signal` enters the workflow engine and is bridged to `run.cancel()` for implementation independence. The tool awaits `run.result` and calls `run.dispose()` in `finally`, so a cancelled parent step waits for the engine's bounded termination and child quiescence before returning.

## Render intent

The pending call is a `generic` card titled `fabrica`; the directive is its `rawInput`. The result keeps the generic card. Both presentation functions depend only on tool arguments and the settled tool envelope.

## Config

| Key | Default | Meaning |
|---|---|---|
| `subagentProvider` | `spawn` | Fresh structured-output provider used for every cycle. |
| `maxCycles` | `64` | Default and deployment ceiling for one factory run. |
| `maxHandoffChars` | `16384` | Maximum serialized characters in one cycle report. |
| `maxResultChars` | `16384` | Maximum characters in the complete successful parent result. |
| `memoryFile` | `$DSH_HOME/FABRICA-MEMORIA.md` | Cross-workspace memory file workers read and append lessons to; `''` disables it; an explicit value must be absolute. |

All config values are normalized and validated when the plugin applies, including direct application outside Loader schema normalization. Provider capabilities are resolved immediately before each call because provider registration can change under plugin lifecycle and HMR.

## Model Experience

### System prompt

#### What the model sees

Every parent request in this plugin's registration scope receives the fixed routing guidance below.

##### Factory-mode guidance

```markdown
Use the fabrica tool when the direct human gives a one-time final-goal directive for the workspace and expects autonomous cycles to done, without per-step interaction. Each cycle starts a fresh worker that executes exactly one step of FABRICA-PLANO.md, verifies it, and updates FABRICA-ESTADO.md; FABRICA-RELATORIO.md concludes the run. Unless the deployment disables the factory memory, each worker also reads the cross-workspace memory file before planning and appends one dated line when the cycle produced a durable lesson. A worker may ask for human input only for an ambiguous directive at a critical point, an architecture decision that changes the objective, or a destructive action outside the workspace; anything else executes. Completion is the worker report backed by FABRICA-RELATORIO.md, not independent evaluation.
```

#### Token effect

Small fixed guidance cost per request while the plugin is active.

#### KV Cache effect

Prefix-stable while the plugin scope and guidance text are unchanged. Activation or disposal may invalidate reuse from this prompt section.

### Tool schema

#### What the model sees

The generated [`fabrica` schema](../../../docs/tool-catalog.md#deepseek-aidsh-tool-fabrica) exposes one required `directive` string and one optional `maxCycles` number. Provider choice, handoff size, report schema, workflow script, and orchestration behavior are deployment-owned and absent from the call schema.

#### Token effect

Small fixed schema cost on each request where the tool is visible.

#### KV Cache effect

Prefix-stable while the definition and visibility are unchanged.

### Child requests and parent result

#### What the model sees

Each worker sees the standalone fixed cycle prompt plus the structured-output capture contract; with the factory memory enabled that prompt also names the memory file path and the read-and-append instruction. The parent sees only the original call and one terminal result containing a worker-reported status, cycle count, and pretty-printed final report; intermediate worker messages, tool work, and handoffs do not enter the parent conversation. A failed worker instead yields an error with its cycle number and, after cycle one, the last successful handoff.

#### Token effect

Every cycle pays for a fresh worker context. `maxHandoffChars` bounds cross-cycle state and `maxResultChars` independently bounds the complete successful parent text; worker work remains outside the parent context.

#### KV Cache effect

Each fresh worker has an independent request cache. The parent result appends after the reusable request prefix.

## Known Limitations and Deferred Work

- **Completion is worker self-declaration** — `FABRICA-RELATORIO.md` and the final report are written by the worker; there is no independent evaluator deciding whether the directive is actually met.
- **The three needs-human cases are prompt-enforced, not schema-enforced** — the schema only requires a non-empty `humanReason`; a worker returning needs-human with a reason outside the three cases is a prompt-compliance failure the loop surfaces, not one the schema rejects.
- **Foreground only** — there is no job id, background collection, scheduler, or wall-clock start policy; the `fabrica` preset's auto-approve and approval-free persona exist so cycles never block on a prompt.
- **One cycle is one fresh worker executing one plan step** — there is no within-cycle fan-out, model/provider switching, or multi-step batches; the plan file, not the loop, decides step granularity.
- **Ordinary worker failure is terminal for the run** — the fixed script reports the failed cycle and last successful handoff but does not retry; fatal workflow infrastructure failures can end before that state is returned.
- **Factory files are workspace files** — the protocol trusts the worker's file writes; no integrity check validates FABRICA-PLANO/ESTADO/RELATORIO content beyond what the next cycle's worker reads.
