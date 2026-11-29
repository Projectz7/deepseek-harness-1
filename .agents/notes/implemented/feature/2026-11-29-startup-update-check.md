# Agent Note: Startup update check

Status: implemented

English | [中文](2026-11-29-startup-update-check.zh.md)

## Problem

The harness was 45 commits ahead of its tracking branch and 1079 commits behind the repository's mainline without any signal at startup. Discovering this required a manual `git fetch` and `git rev-list`, so the deployment could stay stale indefinitely. An automatic merge is not acceptable: the mainline restructured packages, and a naive merge produced 108 conflicts and an un-installable workspace.

## Decision

`scripts/check-updates.mjs` runs on every startup from `abrir-hermes.bat`. It fetches with a bounded timeout, compares the current branch with its upstream and with the repository's default branch, and prints a short pt-BR report: new upstream commits, local commits awaiting push, and a mainline divergence warning. It never edits files. The optional `--apply` only fast-forwards when there are no local commits and the working tree is clean; a diverged branch always needs a human decision between merge and rebase. Network failures are advisory and do not block boot.

## Consequences

Startup stays fast because the fetch is bounded and failures are non-fatal. The report distinguishes "behind" from "diverged" so an automatically safe fast-forward is never confused with a migration. The check runs from the Windows startup script, not from the Cordis boot itself, so launches that bypass the script do not report.

## Alternatives considered

- Checking from a Cordis plugin during boot: rejected because it adds network latency and a service owner to every host, including tests.
- Auto-pulling or auto-rebasing: rejected because the mainline history rewrite would silently drop or conflict with local work.
- No check at all: rejected because a stale deployment is invisible to the owner.

## Testing

`node --check scripts/check-updates.mjs` passes; the script was run against the live repository and reported both the 45 local commits and the 1079-commit mainline divergence.
