# Agent Note: A keyless REAL-composition test for the /plugins load path

Status: implemented

English | [中文](2026-10-12-command-plugins-real-composition-load.zh.md)

## Problem

The `/plugins` load and unload path shipped with unit-level coverage only: the extension table, the dependency-ordering loader, and the persistence of the tool mask were exercised against hand-built contexts. The README recorded the gap as a Known Limitation, and the REAL-composition test policy requires product-visible plugins to carry at least one test that boots a composition through the real Cordis Loader. The `commands` package had a `runLoaderSmoke`-based e2e precedent, but the `command-plugins` load path had never run through config resolution, include patches, and the fiber lifecycle that `/plugins load` exercises in production. Verifying durability was blocked twice over: the persisted session log is a zstd-framed container, and no existing test asserted durable `command/run` + `command/done` events after a subprocess boot.

## Decision

`packages/interaction/command-plugins/tests/plugins-load.e2e.ts` boots a test-only `cordis.yml` through the real Loader in a subprocess and drives `/plugins` through the real `commands` service. The fixture under `examples/headless-agent/tests/fixtures/interaction/command-plugins/` composes `cli-mock-llm`, `commands`, a base `desktop-control` service row, `command-plugins`, and an include of the headless example's own `cordis.yml` with patches; a fixture id that stops matching a row fails the boot loudly. The driver redirects `USERPROFILE` and `HOME` to a per-test `.dsh-home` before any logic runs, because the tool-mask persistence path resolves through `os.homedir()` and would otherwise touch the real owner profile; the same driver stays keyless by composing the mock LLM row. The fixture persona is deliberately not `super-autonomous`, so the autoload listener never fires and the first observed command is the test's own.

The spec asserts three planes. Command output: the six-step sequence (`ext`, `load jarvis`, roster, `ext`, `unload jarvis`, roster), the `[ ]` to `[x]` extension markers, and the exact load/unload lines including `Done. The agent can use the new tools from the next turn.`. Model visibility: a roster probe (`ctx.get('tools').schemas(agent)`) gains `screen_capture`, `site_explorer`, and `desktop_control` after load and loses them after unload. Durability: the persisted log is decoded frame by frame with `scanZstdFrames` and `decompressZstdFrame` from `@deepseek-ai/dsh-session-persistence-jsonl/src/zstd.ts`, and the spec pairs four `command/run` events with four `command/done` events by `commandId`, asserting the raw `args` remainders, the command name, and `kind: 'success'`.

Fixture and calibration facts that future tests should reuse:

- The driver runs in both launch modes through `DSH_EXAMPLE_MODE`: `src` boots through tsx transform (~42s on the dev Windows machine, so the process budget is 90s), while `lib` boots plain Node against built libs (~1.4s).
- `lib` mode requires built extension artifacts: `tsc -b packages/desktop/desktop-control/tsconfig.json` for `lib/types`, then the root tsdown build for runtime `lib/index.js`.
- Extension package resolution in `lib` mode is owned by the shipping composition: the five extension packages are devDependencies of the package whose code dynamic-imports them, and the shipping composition declares them at consumer level.
- The base `desktop-control` service row mirrors the fabrica preset: `tool-desktop-control` injects the `desktopControl` service, but the extension table declares no service entry, so on a composition without the base service the fiber mounts yet never applies while `/plugins` still reports `loaded.`. Reporting a per-extension waiting state is deferred work needing owner direction; the fixture provides the service so the extension applies for real.

## Alternatives considered

**Expand the hand-built-context unit tests.** They cannot reach the Loader, config resolution, include patches, or the fiber lifecycle, so the policy gap would remain and the load path would stay untested against the machinery production runs.

**Assert only the driver's stdout.** Output text alone cannot prove the model-visible roster changed or that the events persisted; the roster probe and the zstd-decoded event assertions are what make the test REAL rather than cosmetic.

**Decode the persisted log with a single `zstdDecompress`.** The session log is a concatenation of zstd frames written per flush, and `zstdDecompress` decodes only the first frame — the naive decode sees the header and reports the events missing. The frame scanner reads every frame and throws on a torn tail.

## Consequences

The README Known Limitation closes: both launch modes run keyless through the real composition in CI, and the package README pair documents the lib-mode resolution ownership and the deferred waiting-state reporting. The src-mode lane pays roughly 40s for the tsx transform of the full graph; the lib lane keeps the same assertions at ~1.4s. The multi-frame zstd decode is now a tested, importable path for any future durability assertion. The desktop-control waiting-state finding is documented in the package README as deferred work rather than silently absorbed into the fixture.
