/**
 * Pure builders for the Windows SendInput driver: every {@link DesktopControlAction}
 * becomes one standalone PowerShell script that P/Invokes user32 through C#
 * helpers inside `Add-Type`, so the win provider owns no persistent state and
 * tests can assert the exact command text.
 * @module @deepseek-ai/dsh-desktop-control-win/send-input-command
 */

import type { DesktopControlAction, DesktopControlButton } from '@deepseek-ai/dsh-desktop-control'

/** Stable prefix of every thrown builder failure. */
export const DESKTOP_COMMAND_ERROR = 'DSH_DESKTOP_COMMAND_ERROR:'

/** Named keys accepted in a `key` combo, mapped to virtual-key codes. */
const VIRTUAL_KEYS: Record<string, number> = {
  backspace: 0x08, tab: 0x09, enter: 0x0d, return: 0x0d, esc: 0x1b, escape: 0x1b,
  space: 0x20, pageup: 0x21, pagedown: 0x22, end: 0x23, home: 0x24,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28,
  insert: 0x2d, delete: 0x2e,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, 0x70 + i])),
}

/** Modifier prefixes recognized at the head of a combo. */
const MODIFIERS: Record<string, number> = {
  ctrl: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, meta: 0x5b,
}

const MOUSEEVENTF = {
  move: 0x0001,
  leftDown: 0x0002,
  leftUp: 0x0004,
  rightDown: 0x0008,
  rightUp: 0x0010,
  wheel: 0x0800,
} as const

const KEYEVENTF_KEYUP = 0x0002
const KEYEVENTF_UNICODE = 0x0004

/** Shared C# definitions and helper constructors every script embeds. */
export const ADD_TYPE_SOURCE = `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace DshDesktop {
  public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MOUSEINPUT mi; [FieldOffset(8)] public KEYBDINPUT ki; [FieldOffset(8)] public HARDWAREINPUT hi; }
  public struct POINT { public int x; public int y; }
  public static class Native {
    [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
    public static INPUT Mouse(int dx, int dy, uint data, uint flags) {
      INPUT input = new INPUT(); input.type = 0;
      input.mi.dx = dx; input.mi.dy = dy; input.mi.mouseData = data; input.mi.dwFlags = flags;
      return input;
    }
    public static INPUT Keybd(ushort vk, ushort scan, uint flags) {
      INPUT input = new INPUT(); input.type = 1;
      input.ki.wVk = vk; input.ki.wScan = scan; input.ki.dwFlags = flags;
      return input;
    }
  }
}
'@
`

/**
 * Report a builder failure.
 * @param message - what the caller asked for that cannot be synthesized.
 */
function fail(message: string): never {
  throw new Error(`${DESKTOP_COMMAND_ERROR} ${message}`)
}

/**
 * Clamp one coordinate into the virtual screen.
 * @param value - requested coordinate.
 * @param max - exclusive screen bound for that axis.
 */
function clamp(value: number, max: number): number {
  return Math.max(0, Math.min(Math.trunc(value), max - 1))
}

/**
 * Parse a `key` combo into virtual-key codes: modifiers first, then the final key.
 * @param combo - combo such as `ctrl+s` or `enter`.
 * @returns modifier codes followed by the final key code.
 */
export function parseKeyCombo(combo: string): number[] {
  if (combo.length === 0) fail('key combo must be non-empty')
  const parts = combo.split('+').map(part => part.trim()).filter(part => part.length > 0)
  const codes: number[] = []
  for (const [index, part] of parts.entries()) {
    const lowered = part.toLowerCase()
    if (index < parts.length - 1) {
      const modifier = MODIFIERS[lowered]
      if (modifier === undefined) fail(`unsupported modifier "${part}" in key combo`)
      codes.push(modifier)
      continue
    }
    const named = VIRTUAL_KEYS[lowered]
    if (named !== undefined) {
      codes.push(named)
      continue
    }
    if (part.length === 1 && /[a-z0-9]/i.test(part)) {
      codes.push(part.toUpperCase().charCodeAt(0))
      continue
    }
    fail(`unsupported key "${part}" in key combo`)
  }
  return codes
}

/**
 * Wrap prepared statements and event expressions in one script. The SendInput
 * tail exists only when the action synthesizes events; a pure move is a single
 * guarded `SetCursorPos` call.
 *
 * @param prepare - statements to run before event submission.
 * @param events - C# `Native::Mouse`/`Native::Keybd` call expressions.
 * @returns complete script text.
 */
function actionScript(prepare: string[], events: string[]): string {
  const lines = [ADD_TYPE_SOURCE, ...prepare]
  if (events.length > 0) {
    const array = events.map(event => `[DshDesktop+Native]::${event}`).join(', ')
    lines.push(
      `$inputs = [DshDesktop+INPUT[]](${array})`,
      '$sent = [DshDesktop+Native]::SendInput([uint32]$inputs.Length, $inputs, [System.Runtime.InteropServices.Marshal]::SizeOf([type][DshDesktop+INPUT]))',
      `if ($sent -ne $inputs.Length) { Write-Error '${DESKTOP_COMMAND_ERROR} SendInput accepted ' + $sent + ' of ' + $inputs.Length + ' events'; exit 1 }`,
    )
  }
  return `${lines.join('\n')}\n`
}

/** Guarded absolute-pixel move statement, when both coordinates were given. */
function moveStatement(
  x: number | undefined,
  y: number | undefined,
  bounds: { width: number; height: number },
): string[] {
  if (x === undefined || y === undefined) return []
  return [`if (-not [DshDesktop+Native]::SetCursorPos(${clamp(x, bounds.width)}, ${clamp(y, bounds.height)})) { Write-Error '${DESKTOP_COMMAND_ERROR} SetCursorPos rejected the move'; exit 1 }`]
}

/** Event expressions for the press/release pairs of one or two clicks. */
function clickExpressions(button: DesktopControlButton, double: boolean): string[] {
  const down = button === 'left' ? MOUSEEVENTF.leftDown : MOUSEEVENTF.rightDown
  const up = button === 'left' ? MOUSEEVENTF.leftUp : MOUSEEVENTF.rightUp
  const presses = double ? 2 : 1
  const events: string[] = []
  for (let i = 0; i < presses; i += 1) {
    events.push(`Mouse(0, 0, 0, ${down})`)
    events.push(`Mouse(0, 0, 0, ${up})`)
  }
  return events
}

/**
 * Build the standalone PowerShell script for one action.
 *
 * @param action - validated input action.
 * @param bounds - virtual-screen bounds used to clamp coordinates.
 * @returns complete script text for `powershell -NoProfile -NonInteractive -Command`.
 */
export function buildActionScript(
  action: DesktopControlAction,
  bounds: { width: number; height: number },
): string {
  switch (action.kind) {
    case 'move': {
      return actionScript(moveStatement(action.x, action.y, bounds), [])
    }
    case 'click': {
      assertPaired(action.x, action.y, action.kind)
      return actionScript(moveStatement(action.x, action.y, bounds), clickExpressions(action.button, false))
    }
    case 'double-click': {
      assertPaired(action.x, action.y, action.kind)
      return actionScript(moveStatement(action.x, action.y, bounds), clickExpressions('left', true))
    }
    case 'scroll': {
      if (action.x === undefined && action.y !== undefined) fail('scroll needs both x and y')
      if (action.x !== undefined && action.y === undefined) fail('scroll needs both x and y')
      const delta = action.deltaY === 0 ? fail('scroll deltaY must be non-zero') : Math.trunc(action.deltaY)
      return actionScript(moveStatement(action.x, action.y, bounds), [
        `Mouse(0, 0, ${delta >>> 0}, ${MOUSEEVENTF.wheel})`,
      ])
    }
    case 'type': {
      if (action.text.length === 0) fail('type text must be non-empty')
      const events: string[] = []
      for (const char of action.text) {
        const codePoint = char.codePointAt(0)
        if (codePoint === undefined) fail('type text contains an unpaired surrogate')
        events.push(`Keybd(0, ${codePoint}, ${KEYEVENTF_UNICODE})`)
        events.push(`Keybd(0, ${codePoint}, ${KEYEVENTF_UNICODE | KEYEVENTF_KEYUP})`)
      }
      return actionScript([], events)
    }
    case 'key': {
      const codes = parseKeyCombo(action.combo)
      const events: string[] = codes.map(code => `Keybd(${code}, 0, 0)`)
      events.push(`Keybd(${codes[codes.length - 1]}, 0, ${KEYEVENTF_KEYUP})`)
      for (let i = codes.length - 2; i >= 0; i -= 1) {
        events.push(`Keybd(${codes[i]}, 0, ${KEYEVENTF_KEYUP})`)
      }
      return actionScript([], events)
    }
    case 'cursor': {
      return `${ADD_TYPE_SOURCE}
$point = New-Object 'DshDesktop+POINT'
[DshDesktop+Native]::GetCursorPos([ref]$point) | Out-Null
Write-Output "$($point.x),$($point.y)"
`
    }
  }
}

/**
 * Fail when only one coordinate of a move-with-click action was supplied.
 * @param x - horizontal target, when given.
 * @param y - vertical target, when given.
 * @param kind - action tag for the failure message.
 */
function assertPaired(x: number | undefined, y: number | undefined, kind: string): void {
  if (x === undefined && y !== undefined) fail(`${kind} needs both x and y`)
  if (x !== undefined && y === undefined) fail(`${kind} needs both x and y`)
}

/**
 * Parse the `x,y` stdout of a cursor action.
 *
 * @param stdout - script stdout, when the run produced output.
 * @returns cursor coordinates.
 */
export function parseCursorOutput(stdout: string): { x: number; y: number } {
  const match = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(stdout)
  if (match === null) fail(`cursor output is not "x,y": ${JSON.stringify(stdout)}`)
  return { x: Number(match[1]), y: Number(match[2]) }
}

/**
 * Human-readable Portuguese summary of one action for tool results.
 * @param action - validated input action.
 * @returns one-line Portuguese description of the action.
 */
export function describeAction(action: DesktopControlAction): string {
  switch (action.kind) {
    case 'move': return `moveu o cursor para (${action.x}, ${action.y})`
    case 'click': return `clicou com o botão ${action.button}${action.x !== undefined ? ` em (${action.x}, ${action.y})` : ''}`
    case 'double-click': return `duplo clique${action.x !== undefined ? ` em (${action.x}, ${action.y})` : ''}`
    case 'scroll': return `rolou ${action.deltaY} unidades${action.x !== undefined ? ` em (${action.x}, ${action.y})` : ''}`
    case 'type': return `digitou ${action.text.length} caracteres`
    case 'key': return `pressionou ${action.combo}`
    case 'cursor': return 'leu a posição do cursor'
  }
}
