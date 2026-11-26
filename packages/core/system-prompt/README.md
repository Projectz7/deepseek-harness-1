# dsh-system-prompt

English | [中文](README.zh.md)

Prompt and tool-schema assembly registry. This package owns the system prompt construction pipeline: it gathers tool schemas, agent selections, and context data to produce the final system prompt presented to the model at each turn.

## Service: `SystemPrompt` (ctx key: `systemPrompt`)

Assembles the system prompt from registered contributions: tool schemas, agent selections, and context data. The registry ensures that all required pieces are present and that the prompt conforms to the expected format for the active model provider.

### Config

```yaml
systemPrompt:
  includeHarnessIdentity: true   # true (default) | false
  includeRuntimeContext: true   # true (default) | false
  persona: ''   # global deployment-persona default; empty ⇒ section dropped at render
  toolOrder: —   # explicit model-facing tool order list with one '<unlisted-tools>' rest entry
```

### Model Experience

#### What the model sees

The model sees a system prompt that starts with the harness identity (`You are an AI agent powered by DeepSeek Harness`), followed by the configured persona and ordered plugin sections. Tool schemas are included by default, ordered by configuration or lexicographically. Agent-specific scope variables (`{{model}}`, `{{cwd}}`, etc.) are interpolated from registered variables. The prompt may also include dynamic contexts from context providers.

```markdown
The system prompt includes the harness identity, persona text, and ordered tool schemas with names and parameter descriptions. Agent scope variables are interpolated at render time. Dynamic contexts appear as sourced user-role snapshots.
```

#### Token effect

Identity is a fixed per-request cost when enabled. Persona and plugin text are repeated per request and scale with their rendered content. Tool schema tokens repeat on every request — each registered tool contributes its name, description, and parameter schema. Restricting or reordering tools changes the token footprint but not the semantic content.

#### KV Cache effect

Prefix-stable while identity, persona, variables, section text, and order render identically. Any change may invalidate cache reuse from the first changed system-prompt token. Registration, restriction, or reordering of tools or variables may further invalidate prior cache entries.

### Public API

- `ctx.systemPrompt.section(section: PromptSection): () => void` — contribute a section. The layer is the calling context's scope: `agent.ctx` contributes to that agent alone, shadowing a same-named global section. A `complete: true` section becomes the exact complete prompt after the assembly waterfall; more than one effective complete section rejects assembly. Duplicate names within one layer and non-finite orders throw. Disposed with the calling fiber.
- `ctx.systemPrompt.context(context: PromptContext): () => void` — contribute ordered dynamic context for the calling scope. Providers are evaluated for each eligible assembly and become a sourced runtime-context snapshot in model history under the shipped loop.
- `ctx.systemPrompt.suppressRuntimeContext(): () => void` — suppress every dynamic-context contribution for the calling scope. Multiple registrations compose independently; disposing the returned effect restores context when no suppressor remains.
- `ctx.systemPrompt.tools(provider: (context: AssembleContext) => ToolProviderResult): () => void` — contribute tool schemas, evaluated at each assembly with that assembly's context. `ToolProviderResult` = `{ schemas, knownNames? }`: `schemas` is the post-restriction visible set; `knownNames` is the pre-restriction universe used by `toolOrder`. A provider must not return a schema named `TOOL_ORDER_REST`. Scoped providers are consulted only for their scope's assemblies. Disposed with the calling fiber.
- `ctx.systemPrompt.variable(name: string, provider: (context) => string | undefined): () => void` — contribute a prompt variable, referenced from section text as `{{name}}`. Scoped variables shadow a same-named global for that agent. Duplicate-in-layer or unreferenceable names throw; `undefined` means "no value for this assembly". Disposed with the calling fiber.
- `ctx.systemPrompt.assemble(context?: AssembleContext): Promise<PromptAssembly>` — assemble the prompt for one caller: the global layer merged with `context.scope`'s layer, with tool schemas detached before the transform waterfall. Runs through the scope-filtered `system-prompt/assemble` waterfall, then restores an effective complete section as the sole prompt section and enforces any active runtime-context suppressor. An optional `context.signal` explicitly controls this assembly request; providers and listeners may cooperate with it but must not retain it for another turn. Rejects for multiple complete sections, when a configured `toolOrder` names a tool outside the providers' `knownNames` universe, or when a provider returns the reserved rest-entry name.

### Known Limitations and Deferred Work

- **Consumer-visible gap** — the system prompt does not include runtime tool execution results; those appear only in the user message history. No escape syntax exists for literal `{{…}}` braces — every complete group is interpolated against registered variables.
- **`toolOrder` misconfiguration surfaces at prompt assembly (the first turn)** — only shape violations throw at config load.
- **Sections sharing an `order` value tie-break by registration order** — a plugin-load artifact; determinism relies on the distinct-order band convention, unlike the canonicalized tool order.