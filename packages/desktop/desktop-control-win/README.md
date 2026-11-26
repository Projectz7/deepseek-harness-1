# @deepseek-ai/dsh-desktop-control-win

English | [中文](README.zh.md)

Windows SendInput provider for the desktop-control seam. Every action becomes one standalone PowerShell script that P/Invokes user32 through a C# `Add-Type`, runs in a fresh `powershell.exe` child process, and reports a Portuguese action summary plus the cursor position when read.

## Contract

- The provider registers driver type `win-send-input` and reads the virtual-screen size once per driver creation; a malformed probe fails loud with `BOUNDS_FAILED`.
- Each `dispatch` builds the complete script from pure builders (`send-input-command`), runs it with the caller's signal forwarded to the child process, and maps a missing `powershell.exe` to `RUN_FAILED` while rethrowing cancellation and every other runner failure unchanged.
- Input synthesis covers pixel-exact `SetCursorPos` moves clamped to the screen, left/right clicks with an optional move, double-clicks, wheel scroll with the delta encoded as an unsigned 32-bit value, Unicode text, and key chords played down then up in reverse order.
- The driver holds no persistent handle: each action is one waited child process, so `close()` is a documented no-op and there is no background input channel to leak.
- The seam contains no confirmation policy and no model-facing text; `@deepseek-ai/dsh-tool-desktop-control` owns the confirmation ask, and result details come from the shared `describeAction` builders so tool output stays Portuguese and deterministic.

## Model Experience

### Indirect consumer

#### What the model sees

Nothing directly. This package registers no prompt or tool; `@deepseek-ai/dsh-tool-desktop-control` owns the visible schema and confirmation.

#### Token effect

None directly. Scripts and child-process output never reach a model request.

#### KV Cache effect

No direct invalidation; the named consumer owns request-prefix changes.

## Known Limitations and Deferred Work

- A dead or wedged PowerShell action is bounded only by the tool executor's signal; the driver adds no second timeout so cancellation has one owner.
- SendInput injects into the active input stream and cannot target a specific window; the model aims by screen coordinates and focus.
- The live behavior needs a signed-off owner walkthrough on a real Windows session; unit coverage stops at script construction and runner mapping.
