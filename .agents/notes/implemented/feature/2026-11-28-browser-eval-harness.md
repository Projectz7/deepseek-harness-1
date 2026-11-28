# Agent Note: Keyless browser navigation evaluation

Status: implemented

English | [中文](2026-11-28-browser-eval-harness.zh.md)

## Problem

Browser agent quality was asserted only by scaffold strings, with no way to distinguish a model that failed a task from a browser session that never started. NVIDIA NeMo Gym's web session lifecycle (Apache-2.0) separates those outcomes with `mask_sample` and failure kinds, but importing Gym would add a Python training stack to a TypeScript harness.

## Decision

`packages/browser/tool-browser/tests/browser-gym.ts` ports the scoring contract instead of the framework: fixed `BrowserTask` seeds, state-based verifiers over final page HTML, and `BrowserRun` results with `maskSample` plus `session_lost` / `verifier_failed` kinds. A lost session or a throwing verifier is masked; only a completed evaluation may produce a valid zero reward. The harness is keyless and runs from the tool package's unit lane.

## Consequences

Evaluations are reproducible and cheap, but they check DOM state rather than visual layout or pixel diffs. The three shipped tasks cover form discovery and visible price, not authentication flows, which would need real signed-in profiles. The result shape is deliberately compatible with batching into aggregate reward statistics that exclude masked rows.

## Alternatives considered

- Installing NeMo Gym and its Python workers: rejected because it adds an unrelated training dependency and cannot run in the browser tool's unit lane.
- Counting every failure as reward zero: rejected because it conflates infrastructure outages with model quality.

## Testing

`packages/browser/tool-browser/tests/browser-gym.spec.ts` pins the task set, valid success/failure, session masking and verifier masking. Typecheck 0, 11 tool-browser tests.
