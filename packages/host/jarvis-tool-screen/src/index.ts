/**
 * Additive model tools for machine power: `screen_capture` (with VLM analysis)
 * and `machine_input` (user32/SendKeys). Self-contained — no dependency on the
 * removed screen-capture service; the PowerShell bridge is inline.
 * @module @deepseek-ai/dsh-jarvis-tool-screen
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-attachment'
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const name = 'jarvis-tool-screen'
export const inject = ['tools']

export interface Config {
  /** Maximum characters kept in one machine_input string result. */
  maxOutputChars?: number
  /** Vision-language model used to describe captured frames. */
  visionModel?: string
  /** OpenAI-compatible endpoint serving the vision-language model. */
  visionBaseUrl?: string
  /** Whether captured frames are described through the vision-language model. */
  describe?: boolean
}

export const Config: z<Config> = z.object({
  maxOutputChars: z.number().default(8000),
  visionModel: z.string().default('meta/llama-3.2-11b-vision-instruct'),
  visionBaseUrl: z.string().default('https://integrate.api.nvidia.com/v1'),
  describe: z.boolean().default(true),
})

// ── PowerShell bridge ────────────────────────────────────────────────────────

async function runPowershell(script: string, options: { stdin?: string; signal?: AbortSignal } = {}): Promise<string> {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-EncodedCommand', encoded],
    { stdio: ['pipe', 'pipe', 'pipe'], signal: AbortSignal.any([AbortSignal.timeout(30_000), ...options.signal ? [options.signal] : []]) })
  return await new Promise((resolve, reject) => {
    let out = ''
    let err = ''
    child.stdout?.on('data', (chunk) => { out += String(chunk) })
    child.stderr?.on('data', (chunk) => { err += String(chunk) })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(`powershell exited ${code}: ${err.slice(0, 1200).trim() || 'no stderr'}`))
    })
    child.stdin?.on('error', () => {})
    if (options.stdin === undefined) child.stdin?.end()
    else { child.stdin?.write(options.stdin); child.stdin?.end() }
  })
}

export const MACHINE_INPUT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName System.Windows.Forms',
  "Add-Type @'",
  'using System; using System.Runtime.InteropServices;',
  'public static class DshUser32 {',
  '    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, System.UIntPtr extra);',
  '}',
  "'@",
  '$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json',
  'switch ($payload.action) {',
  "    'mouse_move' { [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y) }",
  "    'mouse_click' {",
  '        if ($payload.x -ne $null) { [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y) }',
  '        $pair = switch ($payload.button) { "right" { @(8, 16) } "middle" { @(16, 32) } default { @(2, 4) } }',
  '        [DshUser32]::mouse_event([uint32]$pair[0], 0, 0, 0, [System.UIntPtr]::Zero)',
  '        Start-Sleep -Milliseconds 40',
  '        [DshUser32]::mouse_event([uint32]$pair[1], 0, 0, 0, [System.UIntPtr]::Zero)',
  '    }',
  "    'mouse_scroll' {",
  '        $dx = [int]$payload.dx % 4294967296; if ($dx -lt 0) { $dx += 4294967296 }',
  '        $dy = [int]$payload.dy % 4294967296; if ($dy -lt 0) { $dy += 4294967296 }',
  '        if ($dx -ne 0) { [DshUser32]::mouse_event(0x1000, 0, 0, [uint32]$dx, [System.UIntPtr]::Zero) }',
  '        if ($dy -ne 0) { [DshUser32]::mouse_event(0x0800, 0, 0, [uint32]$dy, [System.UIntPtr]::Zero) }',
  '    }',
  "    'type_text' {",
  '        $text = [string]$payload.text',
  "        $escaped = ($text.ToCharArray() | ForEach-Object { if ('+^%~()[]{}'.Contains([string]$_)) { '{' + $_ + '}' } else { [string]$_ } }) -join ''",
  '        [System.Windows.Forms.SendKeys]::SendWait($escaped)',
  '    }',
  "    'press_keys' { [System.Windows.Forms.SendKeys]::SendWait([string]$payload.keys) }",
  '}',
  "Write-Output ('{\"ok\":true}')",
].join('\n')

// ── Screen capture ───────────────────────────────────────────────────────────

export interface ScreenCaptureOutcome {
  readonly path: string
  readonly width: number
  readonly height: number
  readonly bytes: Buffer
}

export interface ScreenCaptureRegion { x: number; y: number; width: number; height: number }

function parsePowerShellJson(stdout: string): Record<string, unknown> {
  const line = stdout.trim().split('\n').map(e => e.trim()).filter(e => e.startsWith('{')).pop()
  if (line === undefined) throw new Error('powershell produced no JSON record')
  return JSON.parse(line) as Record<string, unknown>
}

function screenshotScript(path: string, maxSide?: number, region?: ScreenCaptureRegion): string {
  const q = path.replace(/'/g, "''")
  const lines = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds',
    '$max = [int]' + String(maxSide ?? 1280),
    '$w = $b.Width; $h = $b.Height',
    ...(region === undefined
      ? []
      : [`$rx = [int]${region.x}; $ry = [int]${region.y}; $rw = [int]${region.width}; $rh = [int]${region.height}`,
        '$b = @{ X = $rx; Y = $ry; Width = $rw; Height = $rh }']),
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
    "Write-Output ('{ \"width\":' + $w + ', \"height\":' + $h + ' }')",
  ]
  return lines.join('\n')
}

async function capture(region?: ScreenCaptureRegion, maxSide?: number, signal?: AbortSignal): Promise<ScreenCaptureOutcome> {
  const path = join(tmpdir(), `dsh-jarvis-cap-${randomUUID()}.png`)
  const stdout = await runPowershell(screenshotScript(path, maxSide, region), signal === undefined ? {} : { signal })
  const meta = parsePowerShellJson(stdout)
  return { path, width: Number(meta.width ?? 0), height: Number(meta.height ?? 0), bytes: await readFile(path) }
}

// ── VLM analysis ─────────────────────────────────────────────────────────────

async function resolveNvidiaApiKey(): Promise<string | undefined> {
  if (process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.length > 0) return process.env.NVIDIA_API_KEY
  if (process.env.NVIDIA_API_KEYS && process.env.NVIDIA_API_KEYS.length > 0) return process.env.NVIDIA_API_KEYS.split(',')[0]?.trim()
  try {
    const { readFileSync } = await import('node:fs') as { readFileSync: (p: string, e?: BufferEncoding) => string }
    for (const envPath of ['.env', `${process.env.DSH_HOME ?? ''}/.env`]) {
      try {
        const text = readFileSync(envPath, 'utf8')
        for (const line of text.split(/\r?\n/)) {
          const m = line.match(/^NVIDIA_API_KEY\s*=\s*(.+)$/)
          if (m?.[1]) return m[1].trim()
          const m2 = line.match(/^NVIDIA_API_KEYS\s*=\s*(.+)$/)
          if (m2?.[1]) return m2[1].split(',')[0]?.trim()
        }
      } catch { /* continue */ }
    }
  } catch { /* continue */ }
  try {
    const raw = process.env.OPENCODE_FAILOVER_KEYS
    if (raw) {
      const parsed = JSON.parse(raw) as { nvidia?: string[] }
      if (Array.isArray(parsed.nvidia) && parsed.nvidia.length > 0) return parsed.nvidia[0]
    }
  } catch { /* continue */ }
  return undefined
}

async function describeScreen(
  imageBytes: Uint8Array, visionModel: string, baseUrl: string,
  apiKey: string | undefined, signal: AbortSignal,
): Promise<string> {
  if (apiKey === undefined || apiKey.length === 0) {
    return '(no NVIDIA API key for VLM description; set NVIDIA_API_KEY or NVIDIA_API_KEYS)'
  }
  const base64 = Buffer.from(imageBytes).toString('base64')
  const body = JSON.stringify({
    model: visionModel,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: 'Analyze this screenshot and return a structured report. Include: '
          + '1) PAGE: what page/screen this is and its purpose. '
          + '2) TEXT: all visible text (headings, labels, buttons, links, paragraphs). '
          + '3) ELEMENTS: list every interactive element with approximate (x,y) coordinates (origin top-left). '
          + '4) LAYOUT: header, sidebar, main content, footer. '
          + '5) STATE: loading, error, empty, populated, modal open. '
          + '6) ACTIONS: what actions are available to the user right now. '
          + 'Be precise with coordinates — the AI will use them to click/type via machine_input. '
          + 'Image dimensions in pixels are in the metadata; scale coordinates accordingly.' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
      ],
    }],
    max_tokens: 4096,
    temperature: 0.1,
  })
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body, signal,
    })
    if (!response.ok) {
      const err = await response.text()
      return `(VLM description failed: HTTP ${String(response.status)} — ${err.slice(0, 200)})`
    }
    const json = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    return json.choices?.[0]?.message?.content ?? '(VLM returned no description)'
  } catch (error: unknown) {
    return `(VLM description failed: ${error instanceof Error ? error.message : String(error)})`
  }
}

// ── Model-visible types ──────────────────────────────────────────────────────

/** Output schema of the attached image reference (mirrors ImageAttachmentRef). */
const IMAGE_VALUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: true,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
    originalDimensions: {
      type: 'object',
      additionalProperties: false,
      properties: {
        width: { type: 'integer', required: true },
        height: { type: 'integer', required: true },
      },
    },
  },
} as const

export type ScreenCaptureValue = {
  path: string
  image: ImageAttachmentRef
  description?: string
}

function captureContent(value: ScreenCaptureValue): ContentBlock[] {
  const blocks: ContentBlock[] = [
    { type: 'text', text: `<path>${value.path}</path>\n<type>image</type>\n<content>${value.image.mediaType} image, ${value.image.width}x${value.image.height} px</content>` },
  ]
  if (value.description !== undefined) {
    blocks.push({ type: 'text', text: `=== SCREEN ANALYSIS (VLM) ===\n${value.description}\n=== END ANALYSIS ===` })
  }
  blocks.push({ type: 'image', attachment: value.image })
  return blocks
}

class MachineInputError extends Error {}

export interface MachineInputArgs {
  readonly action: 'mouse_move' | 'mouse_click' | 'mouse_scroll' | 'type_text' | 'press_keys'
  readonly x?: number
  readonly y?: number
  readonly button?: 'left' | 'right' | 'middle'
  readonly dx?: number
  readonly dy?: number
  readonly text?: string
  readonly keys?: string
}

export function machineInputPayload(args: MachineInputArgs): string {
  const int = (name: 'x' | 'y' | 'dx' | 'dy', value: number | undefined, required: boolean): number | undefined => {
    if (value === undefined) {
      if (required) throw new MachineInputError(`"${name}" is required for action "${args.action}"`)
      return undefined
    }
    if (!Number.isInteger(value) || Math.abs(value) > 32767) {
      throw new MachineInputError(`"${name}" must be an integer within ±32767`)
    }
    return value
  }
  switch (args.action) {
    case 'mouse_move': return JSON.stringify({ action: args.action, x: int('x', args.x, true), y: int('y', args.y, true) })
    case 'mouse_click': return JSON.stringify({ action: args.action, button: args.button ?? 'left', x: int('x', args.x, false), y: int('y', args.y, false) })
    case 'mouse_scroll': return JSON.stringify({ action: args.action, dx: int('dx', args.dx, false), dy: int('dy', args.dy, false) })
    case 'type_text': return JSON.stringify({ action: args.action, text: args.text ?? '' })
    case 'press_keys': return JSON.stringify({ action: args.action, keys: args.keys ?? '' })
  }
}

function pngName(): string {
  return `jarvis-capture-${randomUUID()}.png`
}

// ── Plugin ───────────────────────────────────────────────────────────────────

export function apply(ctx: Context, config: Config): void {
  const maxChars = config.maxOutputChars ?? 8000
  const visionModel = config.visionModel ?? 'meta/llama-3.2-11b-vision-instruct'
  const visionBaseUrl = config.visionBaseUrl ?? 'https://integrate.api.nvidia.com/v1'
  const describe = config.describe ?? true

  ctx.inject(['attachments'], (actx) => {
    const attachments = actx.attachments
    const limits = attachments.imageLimits

    ctx.tools.register(defineTool({
      name: 'screen_capture',
      description: 'Capture one screenshot of the primary display and return a structured VLM analysis '
        + '(page purpose, all visible text, interactive elements with (x,y) coordinates, layout, state, actions) '
        + 'plus the image. Supports cropped capture for small areas.',
      parameters: {
        region: {
          type: 'object',
          description: 'Optional crop region in screen pixels.',
          additionalProperties: false,
          properties: {
            x: { type: 'integer', required: true, description: 'Left edge in screen pixels.' },
            y: { type: 'integer', required: true, description: 'Top edge in screen pixels.' },
            width: { type: 'integer', required: true, description: 'Width in pixels.' },
            height: { type: 'integer', required: true, description: 'Height in pixels.' },
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true },
            image: IMAGE_VALUE_SCHEMA,
            description: { type: 'string' },
          },
        },
        render: (_args, value: ScreenCaptureValue) => captureContent(value),
      },
      isConcurrencySafe: () => false,
      presentCall(): GenericCallView {
        return { card: 'generic', title: 'Capturar tela', kind: 'read' }
      },
      async execute(args, exec) {
        if (!limits.mediaTypes.includes('image/png')) {
          throw new Error('screen_capture refused: this deployment does not accept image/png attachments')
        }
        const regionArg = (args as { region?: { x: number; y: number; width: number; height: number } }).region
        const captured = await capture(regionArg, limits.maxImageDimension, exec.signal)
        let ref: ImageAttachmentRef
        try {
          ref = await attachments.saveImage({ data: captured.bytes, mediaType: 'image/png', name: pngName() })
        } catch (error: unknown) {
          if (!(error instanceof AttachmentError)) throw error
          throw new Error(`cannot store the captured screenshot: ${error.message}`, { cause: error })
        }
        let description: string | undefined
        if (describe) {
          const apiKey = await resolveNvidiaApiKey()
          description = await describeScreen(captured.bytes, visionModel, visionBaseUrl, apiKey, exec.signal)
        }
        return {
          path: captured.path,
          image: ref,
          ...(description === undefined ? {} : { description }),
        }
      },
    }))
  })

  ctx.tools.register(defineTool({
    name: 'machine_input',
    description: 'Auxiliary mouse and keyboard control on the Windows desktop. Complements screen_capture: capture to see, then move, click, scroll, or type.',
    parameters: {
      action: {
        type: 'string',
        enum: ['mouse_move', 'mouse_click', 'mouse_scroll', 'type_text', 'press_keys'],
        required: true,
        description: 'The operation to perform.',
      },
      x: { type: 'integer', description: 'Absolute screen x for mouse_move / mouse_click.' },
      y: { type: 'integer', description: 'Absolute screen y for mouse_move / mouse_click.' },
      button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'mouse_click button; defaults to left.' },
      dx: { type: 'integer', description: 'mouse_scroll horizontal wheel delta.' },
      dy: { type: 'integer', description: 'mouse_scroll vertical wheel delta (120 per notch).' },
      text: { type: 'string', description: 'type_text content.' },
      keys: { type: 'string', description: 'press_keys in SendKeys syntax (^s = Ctrl+S, {ENTER}, +{TAB}).' },
    },
    output: { schema: { type: 'string' }, render: (_args, value: string) => [{ type: 'text', text: value }] },
    isConcurrencySafe: () => false,
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Controle de máquina — ${String((args as { action?: string }).action)}`, kind: 'execute' }
    },
    async execute(args, exec) {
      if (process.platform !== 'win32') {
        throw new Error('machine_input requires a Windows host; this platform has no user32 input bridge')
      }
      const payload = machineInputPayload(args as MachineInputArgs)
      const stdout = await runPowershell(MACHINE_INPUT_SCRIPT, { stdin: payload, signal: exec.signal })
      const result = stdout.trim()
      return result.length > maxChars ? `${result.slice(0, maxChars)}…` : result
    },
  }))
}
