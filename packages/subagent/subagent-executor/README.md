# @deepseek-ai/dsh-subagent-executor

English | [中文](README.zh.md)

The model selection a background delegation runs on: the "executor brain" a delegation tool resolves for its children, absent for the child to inherit its calling agent's route. `SubagentExecutorConfig` provides `ctx.subagentExecutor`; `tool-subagent` is the consumer, resolving one override per delegation with the precedence an explicit per-call route > the composition's own `agentOptions` > this selection > inheritance.

The plugin config is `{ provider?, model? }` — an absent entry means "inherit". That composition entry is the base of the `subagent-executor` Settings section; a mounted settings provider layers the user's choice over it, and changes are visible on the next `currentSelection()` read. Either half alone reads as unset: `AgentOptions` cannot carry a partial route.

- `ctx.subagentExecutor.currentSelection()` returns a detached `{ provider, model }` route, or undefined for inheritance.
- `ctx.subagentExecutor.saveSelection(selection)` saves the complete user selection. Without a settings provider it is a no-op and the composition entry remains current.
- `ctx.subagentExecutor.clearSelection()` empties the user section back to the composition entry.

The service does not validate catalog membership, and deliberately carries no `reasoningEffort`: `AgentOptions` cannot carry one, so a saved effort would be silently dropped — the executor runs the provider's per-model default.

## Model Experience

Indirectly, through the provider/model selection supplied to a delegated child; the child's request assembly and adapters own the model-visible request.

#### KV Cache effect

Changing the executor affects only delegations dispatched afterwards. A running child keeps the route it was created with, so this service does not invalidate its established prefix.

## Known Limitations and Deferred Work

- The service owns one process-wide selection; per-session executor choice remains per-call route naming's responsibility.
- Without a settings provider, `saveSelection()` cannot retain a selection for a later delegation.
