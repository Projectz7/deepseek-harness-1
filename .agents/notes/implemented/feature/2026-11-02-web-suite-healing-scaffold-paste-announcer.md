# Agent Note: Healing the web suite — scaffold closure, one paste, one announcer

Status: implemented

English | [中文](2026-11-02-web-suite-healing-scaffold-paste-announcer.zh.md)

## Problem

`pnpm run test:web` had been unbootable on this tree: the scaffold profile failed to import `@deepseek-ai/dsh-generation-pollinations` and `@deepseek-ai/dsh-client-ui-fabrica`, so 78 of 84 test files died at boot and nothing downstream could be trusted. With the scaffold healed, three real defects surfaced, two of them product bugs:

- **One paste produced two attachments.** The composer's React `onPaste` (delegated at the React root container) and `ui-attachment`'s native `document`-level paste listener both handled the same clipboard event — the DOM listener ignores `defaultPrevented`, so every pasted image entered the draft rail twice. The committed snapshot tests pinned one image and had not run since the native listener landed.
- **An always-rendered `role="status"` region.** The screen-power controls mounted an empty screen-reader live region even with no notice, colliding with the app's other live regions in `findByRole('status')` queries (the whole-page drop overlay test found two).
- **Windows seed fixtures stopped parsing.** `realizeSeedFixture` injected the workspace path raw into JSONL fixture text; on Windows the drive path's backslashes produce invalid JSON escapes, killing every `{{cwd}}`-carrying seed (chat-scroll contract, lifecycle chrome).

## Decision

- **The scaffold closure is the app manifest's job.** The profile module fallback heals by BFS over `apps/cli/package.json`'s dependency closure (the INSTALL_ANCHOR), and bundle manifests are not in that closure. The two new rows' packages joined `apps/cli` dependencies directly, matching how every other client row already resolves there.
- **The paste claim is enforced where it is made.** The composer already claims every paste it sees (file or text) by calling `preventDefault`; `ui-attachment`'s document listener now returns on `event.defaultPrevented`, so it keeps owning pastes outside the composer and never re-intakes a handled one. Order is structural: the delegated root-container listener runs before any `document` listener in the bubble path.
- **A live region exists only while it has something to say.** The screen-power announcer renders only when a notice is set — the notice and its region mount in the same render, and no empty status region sits in the tree.
- **Fixture substitution respects the JSON plane.** `{{cwd}}` is substituted with the JSON-escaped path (a JSONL seed carries every occurrence inside string literals); the parsed-cwd rewrite that follows stays a no-op on POSIX and only becomes meaningful where escapes exist.
- **The shipped-roster expectation follows the platform fold.** `EXPECTED_TOOLS` now composes the platform members: `pwsh` plus the machine-power pair on Windows, `bash` elsewhere, mirroring the preset rows' own `disabled: !!js` folding.

## Consequences

The web suite boots end to end on Windows again and the composer intake chain is single-add everywhere: React handler, document listener, file picker, and drop all funnel through one guarded entry point. The aria goldens were re-derived with the empty status region gone (one `DSH_SNAPSHOT=refresh` pass). Remaining red in the suite is classified and owned elsewhere: Windows shell folding (`bash`-driven scenarios), the turn-progress readout's interplay with the hung-stream wait, the cordis fixture runner, `hmr-live`'s `spawn pnpm ENOENT`, and the shell timeout default the plugin-config test still pins at `60000` against a `120_000` schema default that predates it.

## Testing

`command-image-envelope.snapshot.ts` and `image-display.snapshot.ts` are green (7/7) against the rebuilt bundles; the ui-screen-picker suite stays 8/8; ui-attachment, ui-screen-picker, and ui-conversation client suites run 536/537 with only the pre-existing input-bar caret test red.
