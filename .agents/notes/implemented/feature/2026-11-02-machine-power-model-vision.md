# Agent Note: Machine power — the model sees and operates the Windows desktop

Status: implemented

English | [中文](2026-11-02-machine-power-model-vision.zh.md)

## Problem

The model could read the workspace but not the desktop: no screenshots, no pointer, no keyboard. The owner asked for a "power" surface — a screen-access button beside the composer's microphone that, once granted, also exposes the camera and an auxiliary keyboard/mouse the model can drive — so that a directive like "look at this window and close the dialog" becomes a closed loop: `screen_capture` to see, `machine_input` to act. The prior tool-screen package was a placeholder (a picker handle and no real capture), and nothing consumed the machine-input contract at all.

## Decision

One Windows bridge and two tools, composed per-agent. All model-visible copy is pt-BR; code comments stay English.

- **The bridge (`screen-capture`).** The service now runs real captures: `runPowershell()` spawns `powershell.exe -EncodedCommand` (System.Drawing `CopyFromScreen`, proportional downscale to the deployment's `maxImageDimension` with `HighQualityBicubic`, JSON record on stdout), abortable via `AbortSignal.any` with a 30 s ceiling, and input scripts feed an optional stdin channel. The legacy `ScreenHandle` face survives for `ui-screen-status`. Non-Windows hosts fail loud at the call.
- **`screen_capture` is real and model-facing.** It gates on the attachment route *before* capturing (mounted store, accepted `image/png`, the `read_image` capability route), captures with the bound, saves the frame through `attachments.saveImage`, and returns the `read_image` envelope — structured value plus an image block — so the frame rides the turn like any file the model reads. It is `isConcurrencySafe: false`. `tool-fs` now exports `assertImageCapableRoute` / `imageRefFromValue` / `imageMediaTypeForPath` / `ImageReadValue` for exactly this reuse.
- **`machine_input`.** One tool with five actions — `mouse_move`, `mouse_click` (left/right/middle, optional coordinates), `mouse_scroll` (dx/dy), `type_text` (verbatim, ≤ 4000 chars, SendKeys-special characters escaped), `press_keys` (SendKeys syntax, ≤ 200 chars) — all validated into one JSON record fed over stdin. Bounds fail before any desktop contact.
- **The composer button (`ui-screen-picker`, rewritten).** `ScreenControls.tsx` replaces the picker POC: the first click of the screen button opens a live `getDisplayMedia` share (pulse icon while live, mini × to stop, native revoke honored via the track's `ended` event); each later click frames the live stream into the composer draft rail. A second button takes a one-shot camera photo. Both files ride the sanctioned attachment route (`ctx.get('conversation')` → mint draft images → `input.for(scope).addImages`), and every failure class lands in fixed pt-BR copy registered in both locale maps (`screenControls`). The row joins `conversation.input.right` at order 6, beside the voice row.
- **Composition.** The `standard` and `fabrica` agent presets gain a `machine-power` group: an entry-local realm for `screenCapture` containing the service and `tool-screen` rows, each `disabled: !!js process.platform !== 'win32'`. On the web composition the extensions stay opt-in through the `/plugins` roster, as before.

## Alternatives considered

**A hand-carried stream pipe (Electron-style frame channel).** Rejected: the repo ships zero npm native dependencies for this seam and PowerShell already covers GDI capture, input, and JSON on every stock Windows.

**Mounting the service on the host plane.** Rejected: the bridge holds no cross-session fact, so host placement only widened the blast radius; the entry-local realm keeps sibling presets from paying for rows they did not choose ("Service rows must sit inside an isolate realm").

**Teaching the model raw SendKeys strings for everything.** Rejected for `type_text`: verbatim text would be either unescaped (injection into SendKeys Grammar) or double-escaped (literals typed wrong); the validation layer escapes, the model stays plain.

## Consequences

A `standard`/`fabrica` agent on Windows can see the primary display and act on it, behind the composer buttons the owner uses to see the same. The trade-offs: one full-primary-display frame per call (region cropping is deferred until a consumer drives multi-monitor selection); the machine powers the *real* desktop, and `machine_input` stays outside the presets' auto-approve discipline per the fabrica note — live clicks and typing were deliberately not exercised in probe scripts and validate in owner-approved use; and off-Windows both tools answer a plain model-visible error instead of degrading silently.

## Testing

16 package tests across `screen-capture` (script text, JSON record parsing, bound downscale) and `tool-screen` (payload encoding, action bounds, script content, the gate-before-capture ordering) — green. The ui-screen-picker suite (8 tests) covers open/capture/stop, the composer refusal notice, and every described copy class — green. A live machine probe (screenshot to a real PNG, pointer move, wheel scroll) passed on this host; click/type/press intentionally remain for owner-approved live use. `verify-cordis-config` passes (136 files). The client bundle was rebuilt. `test:gui` shows the same pre-existing unrelated red as before this change (ui-theme, ui-layout, ui-sidebar snapshot drift, ui-primitives highlight, one input-bar caret test — none imports any screen/capture module).
