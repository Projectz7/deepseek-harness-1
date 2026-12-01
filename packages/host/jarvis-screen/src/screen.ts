/**
 * Windows screen capture and desktop input through short-lived PowerShell,
 * with no native npm dependency. Additive helper: no harness service is
 * replaced or extended.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** One captured frame. */
export interface ScreenFrame {
  readonly path: string
  readonly width: number
  readonly height: number
  readonly bytes: Buffer
}

async function powershell(script: string): Promise<string> {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-EncodedCommand', encoded],
    { stdio: ['ignore', 'pipe', 'pipe'], signal: AbortSignal.timeout(30_000) })
  return await new Promise<string>((resolve, reject) => {
    let out = ''
    let err = ''
    child.stdout?.on('data', (chunk) => { out += String(chunk) })
    child.stderr?.on('data', (chunk) => { err += String(chunk) })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(`powershell exited ${code}: ${err.slice(0, 800) || 'no stderr'}`))
    })
  })
}

/** Capture one PNG of the primary display, optionally bounded in pixels. */
export async function captureScreen(maxSide = 1280): Promise<ScreenFrame> {
  const path = join(tmpdir(), `dsh-jarvis-${randomUUID()}.png`)
  const q = path.replace(/'/g, "''")
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
    `$max = [int]${Math.max(1, Math.floor(maxSide))}`,
    '$w = $b.Width; $h = $b.Height',
    'if ($w -gt $max -or $h -gt $max) { $scale = [Math]::Min($max / [double]$w, $max / [double]$h); $w = [int][Math]::Floor($w * $scale); $h = [int][Math]::Floor($h * $scale) }',
    '$raw = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '$g = [System.Drawing.Graphics]::FromImage($raw)',
    'try { $g.CopyFromScreen($b.X, $b.Y, 0, 0, $raw.Size) } finally { $g.Dispose() }',
    'if ($w -eq $b.Width -and $h -eq $b.Height) { $out = $raw } else {',
    '  $out = New-Object System.Drawing.Bitmap $w, $h',
    '  $s = [System.Drawing.Graphics]::FromImage($out)',
    '  try { $s.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $s.DrawImage($raw, 0, 0, $w, $h) } finally { $s.Dispose(); $raw.Dispose() }',
    '}',
    `try { $out.Save('${q}', [System.Drawing.Imaging.ImageFormat]::Png) } finally { $out.Dispose() }`,
    'Write-Output (\'{ \"width\":\' + $w + \', \"height\":\' + $h + \' }\')',
  ].join('\n')
  const stdout = await powershell(script)
  const line = stdout.split('\n').map(l => l.trim()).find(l => l.startsWith('{')) ?? '{}'
  const meta = JSON.parse(line) as { width?: number; height?: number }
  return { path, width: meta.width ?? 0, height: meta.height ?? 0, bytes: await readFile(path) }
}

/** One desktop input operation. */
export type InputAction =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'click'; x: number; y: number }
  | { kind: 'type'; text: string }
  | { kind: 'key'; key: string }

/** Dispatch one input operation through user32. */
export async function desktopInput(action: InputAction): Promise<void> {
  const q = (value: string): string => value.replace(/'/g, "''")
  const lines: string[] = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type @\"',
    'using System; using System.Runtime.InteropServices;',
    'public static class DshInput {',
    '  [DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int X, int Y);',
    '  [DllImport(\"user32.dll\")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);',
    '  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern void keybd_event(byte k, byte s, uint f, IntPtr e);',
    '  [DllImport(\"user32.dll\", CharSet=CharSet.Unicode)] public static extern uint SendInput(uint n, INPUT[] i, int s);',
    '  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public MOUSEINPUT mi; }',
    '  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }',
    '}',
    '\"@',
  ]
  if (action.kind === 'move' || action.kind === 'click') {
    lines.push(`[void][DshInput]::SetCursorPos(${Math.round(action.x)}, ${Math.round(action.y)})`)
    if (action.kind === 'click') {
      lines.push('[DshInput]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero)', '[DshInput]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero)')
    }
  } else if (action.kind === 'type') {
    lines.push(`[System.Windows.Forms.SendKeys]::SendWait('${q(action.text)}')`)
    lines.unshift('Add-Type -AssemblyName System.Windows.Forms')
  } else {
    lines.push(`[System.Windows.Forms.SendKeys]::SendWait('${q(action.key)}')`)
    lines.unshift('Add-Type -AssemblyName System.Windows.Forms')
  }
  await powershell(lines.join('\n'))
}
