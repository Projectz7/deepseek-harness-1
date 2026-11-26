# dsh-scope

English | [中文](README.zh.md)

Scoped registration primitive. `createScope(ctx, key)` creates a tagged Cordis context whose backing fiber owns every registration made through it. `scopeOf(ctx)` reads the tag, and `scopeTarget(base, key)` routes scoped events to listeners with the same key while leaving unscoped listeners global. Keys form an optional parent chain (`bindScopeParent`): registration views inherit DOWN it — a child scope sees its ancestors' layers, nearest shadowing farthest — and event admission extends UP it — a listener tagged with an ancestor receives a descendant key's events, never the reverse. The agent loop creates one scope per live agent and an agent preset's standing mount is a parent scope over its agents, but the mechanism is key-agnostic so lower-level packages can use it without depending on either.

## Model Experience

#### What the model sees

The model does not directly interact with the scope mechanism. Scope registrations are internal infrastructure that indirectly affect the model by controlling which tools, sections, and variables are visible in the system prompt and agent assembly. The model sees the consequences of scope filtering through the tools and variables that appear (or do not appear) in each prompt.

```markdown
Scope is an internal infrastructure layer. The model-visible result is the filtered set of tools and variables that appear in each system prompt — scope filtering determines visibility but is not itself model-visible.
```

#### Token effect

Scope operations have negligible direct token cost. The token impact is indirect: scope filtering controls which tool schemas and variable references appear in the system prompt, and token cost scales with the number of tools and variables that the model actually sees. A broader scope exposes more tools/variables and increases token usage; a narrower scope reduces it.

#### KV Cache effect

Append-only, prefix-stable. Scope registrations are stable within a session — adding or removing registrations does not affect prior events. Cache reuse of prior session state is preserved when the scope configuration is unchanged. Invalidation occurs when the scope is forked, recreated, or when registrations are added/removed across session boundaries.

## Known Limitations and Deferred Work

- **Only scope-aware APIs isolate state** — registries must file by `scopeOf()` and events must dispatch through `scopeTarget()`; an arbitrary Cordis service remains context-global merely because it is called through a scoped context.
- **A context carries one nearest scope key** — the hierarchy lives in the key-level parent relation, not in context tags; nested scope contexts still shadow to a single tag, and multi-membership policy sets remain unsupported.
- **Service reachability comes from the scope minter** — handing out `Scope.ctx` also hands out the minting plugin's injected services, so a broader minter cannot later be narrowed by the holder.