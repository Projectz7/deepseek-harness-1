# @deepseek-ai/dsh-tool-desktop-control

English | [中文](README.zh.md)

Model-facing Consumer of the desktop-control seam: the `desktop_control` tool. One owner-confirmed lease guards every input action. Confirmation goes through `ctx.userQuestions`, never the approval waterfall, so an `auto-approve` composition cannot grant desktop control; a delegated child agent is denied structurally.

## Contract

- The tool registers `desktop_control` with actions `move`, `click`, `double-click`, `scroll`, `type`, `key`, `cursor`, and `release`; enum violations fail at the schema parse, and pairing rules the flat schema cannot express return explicit Portuguese refusals instead of dispatching.
- A fresh lease asks the owner once, in Portuguese, through `userQuestions`; anything other than an explicit `Permitir` — including a missing provider, a delegated caller, cancellation, or a UI failure — is a fail-closed refusal, never a grant.
- While the lease lives, further actions dispatch without re-asking; every accepted action re-arms the inactivity window, and `EXPIRED_LEASE` maps to a refusal that tells the model to request a fresh confirmation.
- `release` ends the lease and answers whether control was active; owner disposal and inactivity end the lease inside the service without model cooperation.
- Every action is one session-logged tool call with its arguments and result — the session log is the complete action audit; the tool adds one structured host log line per lease grant and per action.
- `Config.idleReleaseMs` overrides the service's inactivity window; `Config.enabled` unregisters the tool entirely.

## Model Experience

### Direct consumer

#### What the model sees

One `desktop_control` tool with a flat schema. Tool results are Portuguese strings: action outcomes carry the lease id and self-release window; refusals carry the stable prefix `desktop: recusado —` plus the exact reason.

#### Token effect

One tool call per action; result strings stay under one line, so a long desktop task costs one short call per input event.

#### KV Cache effect

The tool schema and description are static; result strings vary per call and append only in the assistant turn, so the request prefix stays cache-stable.

## Known Limitations and Deferred Work

- Confirmation is once per lease, not per action: within the inactivity window a confirmed agent acts without further prompts; the owner ends control by answering the ask, letting the lease idle out, or disposing the session.
- `ask` timing is unbounded from the tool side: `userQuestions` owns how long the owner has to answer; an unanswered ask keeps the tool call pending like any other blocking interaction.
- The full live walkthrough (real Windows input, real owner confirmation) is deferred to a signed-off owner session; unit coverage stops at the mounted-service seam.
