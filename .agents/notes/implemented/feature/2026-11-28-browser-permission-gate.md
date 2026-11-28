# Agent Note: Deny-by-operation gate for site_explorer

Status: implemented

English | [中文](2026-11-28-browser-permission-gate.zh.md)

## Problem

The model-facing `site_explorer` tool drove a shared, signed-in browser tab with no permission check. Its log line called the access autonomous, but a configured `browser` deny could not refuse a call: the tool body ran before any approval seam, and `evaluate` could request arbitrary JavaScript on a page holding the user's credentials. The harness already has a monotonic denial point in `tools/pre-execute`, yet the browser tool never registered on it.

## Decision

`packages/browser/tool-browser/src/index.ts` now registers a `tools/pre-execute` waterfall listener for `site_explorer` and its legacy alias. Config adds `deniedActions` and `confirmActions`; a denied action returns `deny` and a confirm action returns `ask` before any tab I/O, while every other call delegates with `next()`. Enforcement stays in the executor gate so code-mode dispatch cannot bypass it. The `/plugins load navegador|jarvis` roster sets `deniedActions: ['evaluate']`; deployments can add operations or require approval without code changes. The repo reverts to its previous behavior when both lists are empty.

## Consequences

Read-only inspection (snapshot, source, console, explore, navigate) keeps working, and the JavaScript evaluation surface is refused by default. `ask` inherits the existing approval service, so presets with the auto-approve plugin still run unattended while read-only policies can refuse. The action is read from the frozen tool-call arguments with a narrow type guard; malformed calls delegate unchanged. The unsafeness of page content is a prompt concern and stays in the persona instructions, not in the gate.

## Alternatives considered

- Checking permission inside the tool body: rejected because model-side code dispatch reaches the body directly and can skip it.
- Denying every browser operation by default: rejected because it breaks the tab-sharing flow the Jarvis persona relies on.
- Importing the OpenCode browser pane wholesale: rejected because it needs Electron and a persistent encrypted profile; only the permission-first rule is applicable here.

## Testing

`packages/browser/tool-browser/tests/index.spec.ts` pins no-listener behavior, deny-before-I/O, ask delegation, and untyped-action passthrough. Typecheck 0, 8 tool-browser tests.
