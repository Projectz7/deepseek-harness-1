/**
 * Screen capture service: real host-side screenshots on Windows via
 * PowerShell + System.Drawing (no npm native dependencies).
 * @module @deepseek-ai/dsh-screen-capture
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Service, type Context } from '@deepseek-ai/cordis'

/** The sharing-target record a UI picker may anchor on the service (legacy status face). */
export interface ScreenHandle {
  id: string
  label: string
  kind: 'tab' | 'window' | 'screen'
}

/** One real frame: file path, raster metadata, and the encoded bytes. */
export interface ScreenCaptureOutcome {
  /** Path of the written PNG frame (a temp file; leave the OS to reap it). */
  readonly path: string
  readonly width: number
  readonly height: number
  readonly bytes: Buffer
}

/** Host signature of the capture capability other consumers type against. */
export interface ScreenCaptureRegion { x: number; y: number; width: number; height: number }

export interface ScreenCapture {
  /** Capture one PNG frame of the primary display (full or cropped to a region). */
  capture(options?: { signal?: AbortSignal; maxSide?: number; region?: ScreenCaptureRegion }): Promise<ScreenCaptureOutcome>
}

/**
 * Spawn `powershell.exe` with one UTF-16LE-encoded script, resolving when the
 * process exits zero. `options.stdin` feeds the script's pipe before closing
 * it (the input script reads its payload there); stderr names the failure;
 * stdout is the script's own JSON record.
 * @param script - the PowerShell text to run.
 * @param options - optional stdin payload and cancellation signal.
 * @returns the process stdout.
 */
export async function runPowershell(
  script: string,
  options: { stdin?: string | undefined; signal?: AbortSignal | undefined } = {},
): Promise<string> {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const bounded = AbortSignal.any([AbortSignal.timeout(30_000), ...options.signal ? [options.signal] : []])
  const child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-EncodedCommand', encoded],
    { signal: bounded, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  return await new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr?.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) {
        resolve(stdout)
        return
      }
      reject(new Error(`powershell exited ${code}: ${stderr.slice(0, 1200).trim() || 'no stderr'}`))
    })
    if (options.stdin === undefined) {
      child.stdin?.end()
      return
    }
    child.stdin?.on('error', () => {}) // a script that closes its pipe must not crash the parent.
    child.stdin?.write(options.stdin)
    child.stdin?.end()
  })
}

/** Parse one JSON line out of a PowerShell stdout, tolerating BOM/whitespace noise. */
export function parsePowerShellJson(stdout: string): Record<string, unknown> {
  const line = stdout.trim().split('\n').map(entry => entry.trim()).filter(entry => entry.startsWith('{')).pop()
  if (line === undefined) throw new Error('powershell produced no JSON record')
  try {
    return JSON.parse(line) as Record<string, unknown>
  } catch (error: unknown) {
    throw new Error(`powershell JSON record was not valid JSON: ${String(error)}`)
  }
}

/** Read `name` as a required non-negative integer field of the JSON record. */
function requireNumber(record: Record<string, unknown>, name: string): number {
  const value = record[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`powershell JSON record field "${name}" is not a positive integer`)
  }
  return value
}

/**
 * The screenshot script: primary display bounds → System.Drawing bitmap →
 * (optional) proportional downscale → PNG. `CopyFromScreen` needs an
 * interactive desktop session; a non-desktop host refuses at the copy and
 * the process exits nonzero with the failure named on stderr.
 * @param path - the PNG output path (node-owned temp name).
 * @param maxSide - optional interior bound; the bitmap scales down proportionally when either side exceeds it.
 * @returns the script text.
 */
export function screenshotScript(path: string, maxSide?: number, region?: ScreenCaptureRegion): string {
  const quotedPath = path.replace(/'/g, "''")
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    ...(region === undefined
      ? [
        '$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
        '$outW = [int]$bounds.Width; $outH = [int]$bounds.Height',
        'try {',
        '  $raw = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height',
        '  $source = [System.Drawing.Graphics]::FromImage($raw)',
        '  try { $source.CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $raw.Size) } finally { $source.Dispose() }',
      ]
      : [
        `$rx = [int]${region.x}; $ry = [int]${region.y}; $rw = [int]${region.width}; $rh = [int]${region.height}`,
        '$outW = $rw; $outH = $rh',
        'try {',
        '  $raw = New-Object System.Drawing.Bitmap $rw, $rh',
        '  $source = [System.Drawing.Graphics]::FromImage($raw)',
        '  try { $source.CopyFromScreen($rx, $ry, 0, 0, $raw.Size) } finally { $source.Dispose() }',
      ]),
    ...(maxSide === undefined ? [] : [
      `  if ($outW -gt ${maxSide} -or $outH -gt ${maxSide}) {`,
      `    $outW = ${maxSide}`,
      '    $outH = [int][Math]::Ceiling($bounds.Height * ($outW / [double]$bounds.Width))',
      `    if ($outH -gt ${maxSide}) { $outH = ${maxSide}; $outW = [int][Math]::Ceiling($bounds.Width * ($outH / [double]$bounds.Height)) }`,
      '  }',
    ]),
    '  if ($outW -eq [int]$bounds.Width -and $outH -eq [int]$bounds.Height) {',
    '    $bitmap = $raw',
    '  } else {',
    '    $bitmap = New-Object System.Drawing.Bitmap $outW, $outH',
    '    $scaled = [System.Drawing.Graphics]::FromImage($bitmap)',
    '    try {',
    '      $scaled.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
    '      $scaled.DrawImage($raw, 0, 0, $outW, $outH)',
    '    } finally { $scaled.Dispose(); $raw.Dispose() }',
    '  }',
    `  $bitmap.Save('${quotedPath}', [System.Drawing.Imaging.ImageFormat]::Png)`,
    '  $bitmap.Dispose()',
    '} finally { }',
    `$frame = @{ path = '${quotedPath}'; width = $outW; height = $outH }`,
    'Write-Output ($frame | ConvertTo-Json -Compress)',
  ].join('\n')
}

/**
 * Holds the legacy UI-picker target record beside the real capture face.
 * Consumers: `tool-screen` calls `capture()` for model-visible frames;
 * `ui-screen-status` reads `getHandle()` for its status row.
 */
export class ScreenCaptureService extends Service implements ScreenCapture {
  private handle: ScreenHandle | null = null

  constructor(ctx: Context) {
    super(ctx, 'screenCapture')
  }

  /**
 * Capture one full-screen PNG frame of the primary display on Windows.
 * @param options - optional cancellation signal and interior-side bound (proportional downscale).
 * @returns the file path, raster metadata, and encoded bytes.
 * @throws a model-visible error when the host is not Windows or the capture failed.
 */
  async capture(options: { signal?: AbortSignal; maxSide?: number; region?: ScreenCaptureRegion } = {}): Promise<ScreenCaptureOutcome> {
    if (process.platform !== 'win32') {
      throw new Error('screen_capture requires a Windows host; this platform has no PowerShell screen capture')
    }
    const path = join(tmpdir(), `dsh-screen-${randomUUID()}.png`)
    const record = parsePowerShellJson(await runPowershell(
      screenshotScript(path, options.maxSide, options.region),
      { signal: options.signal },
    ))
    const [width, height] = [requireNumber(record, 'width'), requireNumber(record, 'height')]
    await stat(path) // fail loud if the script claimed success without writing
    return { path, width, height, bytes: await readFile(path) }
  }

  /**
   * Store the picked sharing target; null clears the current selection.
   * @param handle - the sharing target to store, or null to clear it.
   */
  setHandle(handle: ScreenHandle | null): void {
    this.handle = handle
  }

  /**
   * Return the picked sharing target, or null when nothing is selected.
   * @returns the stored sharing target, or null.
   */
  getHandle(): ScreenHandle | null {
    return this.handle
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    screenCapture: ScreenCaptureService
  }
}

/**
 * Service plugin entry. The default-exported Service self-provides
 * `screenCapture` from its constructor — no manual `ctx.provide()` in an
 * apply body (that registers the same name twice and fails boot).
 */
export default ScreenCaptureService
