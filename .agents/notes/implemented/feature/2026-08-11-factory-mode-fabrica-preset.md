# Agent Note: Factory-mode fabrica tool and preset

Status: implemented

English | [中文](2026-08-11-factory-mode-fabrica-preset.zh.md)

## Problem

The harness offers same-session goals for one agent continuing a durable objective, Ralph for explicit fresh-agent iteration on an immutable objective, and the general workflow tool for model-written fan-out. None matches the factory pattern a direct human asks for with a one-time final-goal directive: the agent must assess the target state, persist a deductive plan, then repeat a cycle of executing exactly one plan step, verifying it, updating persisted state, and self-assessing — across sessions and fresh workers — until the directive is done, with human interaction reserved for three named cases instead of per-step confirmation.

Putting factory behavior into `dsh-agent-loop`, the goal driver, or Ralph would couple one policy to unrelated machinery: goals preserve one conversation, Ralph's contract is an explicitly requested loop over an immutable objective, and both lack the plan/state/report file protocol that lets independent fresh workers resume mid-run. A schema-only needs-human flag would also let a worker escalate anything; the factory contract names exactly three escalations and must fail loudly when a worker reports outside them.

## Decision

Add `@deepseek-ai/dsh-tool-fabrica` as a Consumer package under `packages/workflow/`, mirroring `tool-ralph`'s shape: it registers `fabrica({ directive, maxCycles? })`, owns a fixed workflow script, and depends only on `ctx.tools`, `ctx.systemPrompt`, `ctx.workflowEngine`, and `ctx.subagents`. A factory run is not a session goal and adds no branch to the concrete agent loop.

Each cycle starts one fresh structured worker through the configured `subagentProvider` (default `spawn`), reusing the per-run provider route and per-run child ceiling that Ralph introduced on `WorkflowStartRequest`. The worker receives the directive, its cycle number and cap, the factory-file protocol, and the previous structured handoff; it reads `FABRICA-PLANO.md` and `FABRICA-ESTADO.md`, executes exactly one unfinished plan step, verifies it, marks it `[x]`, updates the state file, and answers three self-assessment questions that produce its report.

### Cycle reports and stop policy

A `FabricaCycleReport` carries `status: continue | complete | needs-human | blocked`, `summary`, `evidence`, `nextSteps`, `humanReason`, and `blocker`. `continue` requires next steps and no blocker; `complete` requires evidence with no next steps; `needs-human` requires a non-empty `humanReason`; `blocked` requires a concrete blocker. The fixed script validates semantics and serialized size against `maxHandoffChars` before a report becomes the next handoff, and the consumer re-validates the terminal value across the workflow seam.

The three human cases — an ambiguous directive at a critical decision point, an architecture decision that changes the objective, or a destructive action outside the workspace — are prompt-enforced on both sides (system-prompt section and cycle prompt), while the schema only requires a non-empty `humanReason`. A worker escalating outside the three cases produces a `needs-human` terminal result whose reason the parent surfaces verbatim; the loop does not adjudicate the reason, because a schema cannot distinguish an architectural decision from a preference.

After a `continue` report at the last permitted cycle the fixed script returns `cycle-limited`; `complete`, `needs-human`, and `blocked` return immediately with the final report and cycle count. An ordinary worker failure yields a `cycle-failed` error naming the failed cycle with the last successful handoff when one exists. `maxCycles` defaults to `64` and doubles as the deployment ceiling for a call override.

### The fabrica preset

Ship the `fabrica` agent preset in `apps/cli/config/agent-presets/fabrica/`, mirroring the autonomous preset: its persona routes one-time final-goal directives to `fabrica`, its delegation group includes `tool-fabrica` without `tool-ralph`, and same-session goal tools stay out so a final-goal directive cannot split across two continuation systems. The preset is the composition answer to "zero per-step interaction": approval-free interaction means cycles never block on a prompt mid-run.

### Snapshot timeout headroom

The headless fabrica scenario boots three real sessions (parent plus two fresh children) through `binScript` child processes. Under vitest load the scenario exceeds the scenario harness's 30-second default `processTimeoutMs` even though the same stack completes in about 21 seconds when launched directly — a timing margin, not a row cost. An A/B run with `tool-fabrica` disabled proved the added row does not change the timing. Both the Ralph and fabrica headless snapshot tests now pass `processTimeoutMs: 60_000` with a 75-second vitest timeout, matching the Agent Teams precedent for multi-child scenarios.

## Testing

Unit and integration suites cover config and call-cap resolution, provider capability rejection, start-request routing and child ceiling, all successful terminal outcomes, worker-failure envelopes, malformed and oversized reports, exact result truncation, abort timing, disposal, render intent, prompt lifecycle, and namespace-plugin shape at per-file 100% coverage.

A keyless `fabrica-mode` headless snapshot boots the real `examples/headless-agent` composition with an overlay that inserts the replay provider and disables the live model row. The replayed children execute real filesystem tool calls in the scenario's temporary cwd: the first cycle writes `FABRICA-PLANO.md` and `hello.txt`, the second re-reads the factory files, completes the plan, and writes `FABRICA-RELATORIO.md`. The test asserts three persisted session logs, the parent calls only `fabrica`, the handoff marker from cycle one appears only in cycle two, the exact file contents on disk, and the terminal `complete` envelope with the report text. Because the fixed child prompt and system-prompt section are model-visible, the golden stream pins them with the positional replay fixture format.

## Alternatives considered

- **Extend the goal domain with a plan file** — rejected because goal rounds deliberately preserve one conversation and one agent; the factory contract requires independent fresh workers whose only shared state is the workspace, and coupling that to goal lifecycle would prevent resuming across sessions.
- **Parameterize Ralph with a protocol flag** — rejected because Ralph's contract is an explicitly requested loop over an immutable objective with its own report schema and stop policy; overloading one tool with two personalities would make both prompts and both schemas harder to route.
- **Add a factory mode to `agent-loop`** — rejected by the plugin rule: the loop would grow policy branches the plugins system already expresses as registration effects over `workflowEngine` and `subagents`.
- **Schema-enforce the three needs-human cases** — rejected because a JSON schema can require a non-empty reason but cannot classify one; enforcement belongs in the prompt the worker reads, with the loop surfacing rather than judging what comes back.
- **Generate the plan in the parent before starting the loop** — rejected because the parent would need a model turn with the directive's context, and the directive may outlive the parent session; cycle one owns planning exactly like every later cycle owns its step.

## Consequences

- Factory-mode is a first-class model tool implemented entirely as a removable plugin over existing seams, selectable by preset without composition surgery.
- The FABRICA-PLANO/ESTADO/RELATORIO files are the durable run state, so a resumed run needs only the workspace, and workers must verify files rather than trust narrative handoffs.
- The step granularity belongs to the plan the first cycle writes, not to the loop; the loop enforces one-step-per-cycle regardless of plan shape.
- Ralph and fabrica share the per-run provider route and child ceiling, so provider policy and runaway-child backstop stay consistent across both fixed loops.
- The same-session goal domain remains the tool for ordinary long-running objectives; fabrica exists for one-time final-goal directives that explicitly demand autonomous cycles.

## Known limitations and deferred work

- Completion is the worker's self-declaration backed by `FABRICA-RELATORIO.md`; an independent evaluator is deferred.
- The three needs-human cases are prompt-enforced; the loop surfaces a non-conforming `needs-human` reason instead of rejecting it.
- The loop does not validate factory-file contents beyond what the next worker reads; plan integrity checks are deferred.
- Runs are foreground and process-local; scheduling, background collection, and restart recovery are absent.
- Cycle count is the only aggregate budget; token, currency, and elapsed-time budgets are deferred.
