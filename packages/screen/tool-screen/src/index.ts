/**
 * Model-facing machine-power tools: real screen capture and auxiliary
 * mouse/keyboard control on Windows hosts.
 *
 * `screen_capture` captures one frame and, when the calling route cannot
 * inspect images itself, runs it through a Vision-Language Model (VLM) so
 * every model — text-only or vision — receives a detailed description of
 * what is on screen. `machine_input` drives the mouse and keyboard through
 * user32/SendKeys. Both run the same zero-dependency PowerShell bridge; each
 * degrades to a plain model-visible error off Windows.
 * @module @deepseek-ai/dsh-tool-screen
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-attachment'
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-screen-capture'
import { runPowershell } from '@deepseek-ai/dsh-screen-capture'
import { imageRefFromValue, type ImageReadValue } from '@deepseek-ai/dsh-tool-fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const name = 'tool-screen'
export const inject = ['tools', 'screenCapture']

export interface Config {
  /** Maximum characters kept in one machine_input string result. */
  maxOutputChars?: number
  /** VLM model used to describe screenshots for text-only routes. */
  visionModel?: string
  /** VLM endpoint (OpenAI-compatible). */
  visionBaseUrl?: string
  /** Whether to describe screenshots via VLM (default true). */
  describe?: boolean
}

export const Config: z<Config> = z.object({
  maxOutputChars: z.number().default(8000),
  visionModel: z.string().default('meta/llama-3.2-11b-vision-instruct'),
  visionBaseUrl: z.string().default('https://integrate.api.nvidia.com/v1'),
  describe: z.boolean().default(true),
})

/** The machine-input script: reads one JSON payload on stdin, maps the action
 * to user32 (SetCursorPos / mouse_event) or a SendKeys call, and answers with
 * the success record only. */
export const MACHINE_INPUT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName System.Windows.Forms',
  'Add-Type @\'',
  'using System; using System.Runtime.InteropServices;',
  'public static class DshUser32 {',
  '    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
  '    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, System.UIntPtr extra);',
  '}',
  '\'@',
  '$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json',
  'switch ($payload.action) {',
  "    'mouse_move' {",
  '        [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y)',
  '    }',
  "    'mouse_click' {",
  '        if ($payload.x -ne $null) { [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y) }',
  '        $pair = switch ($payload.button) {',
  "            'right' { @(8, 16) }",
  "            'middle' { @(16, 32) }",
  '            default { @(2, 4) }',
  '        }',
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
  "    'press_keys' {",
  '        [System.Windows.Forms.SendKeys]::SendWait([string]$payload.keys)',
  '    }',
  '}',
  "Write-Output ('{\"ok\":true}')",
].join('\n')

/** Structured outcome declared by the `screen_capture` output schema. */
export type ScreenCaptureValue = ImageReadValue & { description?: string }

/** The image part of the outcome rides the adjacent image block (read_image envelope). */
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

/**
 * Resolve an NVIDIA API key from the environment or .env files. Tries
 * NVIDIA_API_KEY first, then the first key from NVIDIA_API_KEYS (comma-
 * separated), then the first nvidia entry in OPENCODE_FAILOVER_KEYS.
 */
async function resolveNvidiaApiKey(): Promise<string | undefined> {
  // 1. Process environment.
  if (process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.length > 0) {
    return process.env.NVIDIA_API_KEY
  }
  // 2. NVIDIA_API_KEYS (comma-separated).
  if (process.env.NVIDIA_API_KEYS && process.env.NVIDIA_API_KEYS.length > 0) {
    return process.env.NVIDIA_API_KEYS.split(',')[0]?.trim()
  }
  // 3. Try .env files.
  try {
    const { readFileSync } = await import('node:fs') as { readFileSync: (p: string, e: string) => string }
    for (const envPath of ['.env', `${process.env.DSH_HOME ?? ''}/.env`]) {
      try {
        const text = readFileSync(envPath, 'utf8')
        for (const line of text.split(/\r?\n/)) {
          const m = line.match(/^NVIDIA_API_KEY\s*=\s*(.+)$/)
          if (m?.[1]) return m[1].trim()
          const m2 = line.match(/^NVIDIA_API_KEYS\s*=\s*(.+)$/)
          if (m2?.[1]) return m2[1].split(',')[0]?.trim()
        }
      } catch {
        // File not found; continue.
      }
    }
  } catch {
    // fs unavailable; continue.
  }
  // 4. OPENCODE_FAILOVER_KEYS.
  try {
    const raw = process.env.OPENCODE_FAILOVER_KEYS
    if (raw) {
      const parsed = JSON.parse(raw) as { nvidia?: string[] }
      if (Array.isArray(parsed.nvidia) && parsed.nvidia.length > 0) {
        return parsed.nvidia[0]
      }
    }
  } catch {
    // Parse failure; continue.
  }
  return undefined
}

/**
 * Describe a screenshot via a Vision-Language Model. Returns a detailed
 * text description of what is on screen, enabling any model — text-only or
 * vision — to reason about the UI.
 */
async function describeScreen(
  imageBytes: Uint8Array,
  visionModel: string,
  baseUrl: string,
  apiKey: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  if (apiKey === undefined || apiKey.length === 0) {
    return '(no NVIDIA API key available for VLM description; set NVIDIA_API_KEY or NVIDIA_API_KEYS)'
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
          + '3) ELEMENTS: list every interactive element (buttons, inputs, links, menus, tabs) with their approximate position as (x,y) coordinates on the image (origin top-left). '
          + '4) LAYOUT: describe the layout structure (header, sidebar, main content, footer). '
          + '5) STATE: current state (loading, error, empty, populated, modal open, etc.). '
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
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body,
      signal,
    })
    if (!response.ok) {
      const err = await response.text()
      return `(VLM description failed: HTTP ${response.status} — ${err.slice(0, 200)})`
    }
    const json = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
    return json.choices?.[0]?.message?.content ?? '(VLM returned no description)'
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error)
    return `(VLM description failed: ${msg})`
  }
}

export function apply(ctx: Context, config: Config): void {
  const maxChars = config.maxOutputChars ?? 8000
  const visionModel = config.visionModel ?? 'meta/llama-3.2-11b-vision-instruct'
  const visionBaseUrl = config.visionBaseUrl ?? 'https://integrate.api.nvidia.com/v1'
  const describe = config.describe ?? true

  // The capture tool lives only beside a durable attachment store — its
  // image blocks must survive the turn. Execution re-checks for direct callers.
  ctx.inject(['attachments'], (actx) => {
    const attachments = actx.attachments
    const limits = attachments.imageLimits

    ctx.tools.register(defineTool({
      name: 'screen_capture',
      description: 'Capture one screenshot of the user\'s primary display and return a detailed structured analysis '
        + '(page purpose, all visible text, interactive elements with (x,y) coordinates, layout, state, available actions) '
        + 'plus the image itself. Use this to see the UI, read text, identify clickable elements and their positions, '
        + 'and navigate. Supports cropped capture for high-resolution inspection of small areas '
        + '(DevTools panels, console, network tab). The VLM analysis works with any model. Oversized frames are downscaled before storage.',
      parameters: {
        region: {
          type: 'object',
          description: 'Optional crop region for higher-resolution capture of a specific area (e.g., DevTools panel). Coordinates in screen pixels.',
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
      // Non-safe deliberately: a frame is time-sensitive and repeated rapid
      // captures waste turn budget; serialize.
      isConcurrencySafe: () => false,
      presentCall(): GenericCallView {
        return { card: 'generic', title: 'Capturar tela', kind: 'read' }
      },
      async execute(args, exec) {
        if (!limits.mediaTypes.includes('image/png')) {
          throw new Error('screen_capture refused: this deployment does not accept image/png attachments')
        }
        const regionArg = (args as { region?: { x: number; y: number; width: number; height: number } }).region
        const region = regionArg === undefined ? undefined : regionArg
        const captureOpts = region === undefined
          ? { signal: exec.signal, maxSide: limits.maxImageDimension }
          : { signal: exec.signal, maxSide: limits.maxImageDimension, region }
        const captured = await ctx.screenCapture.capture(captureOpts)
        let ref: ImageAttachmentRef
        try {
          ref = await attachments.saveImage({ data: captured.bytes, mediaType: 'image/png', name: pngName() })
        } catch (error: unknown) {
          if (!(error instanceof AttachmentError)) throw error
          // Dimension/byte refusals stay recoverable model errors; a full-screen
          // frame above the deployment limits carries its own instruction.
          throw new Error(`cannot store the captured screenshot: ${error.message}`, { cause: error })
        }
        // VLM description (robust: works for any model).
        let description: string | undefined
        if (describe) {
          const apiKey = await resolveNvidiaApiKey()
          description = await describeScreen(captured.bytes, visionModel, visionBaseUrl, apiKey, exec.signal)
        }
        const value: ScreenCaptureValue = {
          path: captured.path,
          image: {
            attachmentId: ref.attachmentId,
            mediaType: ref.mediaType,
            bytes: ref.bytes,
            width: ref.width,
            height: ref.height,
            ...(ref.name === undefined ? {} : { name: ref.name }),
            ...(ref.originalDimensions === undefined ? {} : { originalDimensions: { ...ref.originalDimensions } }),
          },
          ...(description === undefined ? {} : { description }),
        }
        return value
      },
    }))
  })

  // machine_input needs no attachment store; it lives on the plain registry.
  ctx.tools.register(defineTool({
    name: 'machine_input',
    description: 'Auxiliary mouse and keyboard control on the user\'s Windows desktop. Complements screen_capture: '
      + 'capture to see, then move the pointer, click, scroll, or type. The user granted this permission deliberately.',
    parameters: {
      action: {
        type: 'string',
        enum: ['mouse_move', 'mouse_click', 'mouse_scroll', 'type_text', 'press_keys'],
        required: true,
        description: 'The operation to perform.',
      },
      x: { type: 'integer', description: 'Absolute screen x coordinate for mouse_move / mouse_click.' },
      y: { type: 'integer', description: 'Absolute screen y coordinate for mouse_move / mouse_click.' },
      button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'mouse_click button; defaults to left. Without coordinates, clicks at the current pointer position.' },
      dx: { type: 'integer', description: 'mouse_scroll horizontal wheel delta (positive = right).' },
      dy: { type: 'integer', description: 'mouse_scroll vertical wheel delta (positive = forward/away; 120 per notch).' },
      text: { type: 'string', description: 'type_text content typed verbatim as plain text; special keys go through press_keys.' },
      keys: { type: 'string', description: 'press_keys sequence in SendKeys syntax, e.g. ^s for Ctrl+S, {ENTER} for Enter, +{TAB} for Shift+Tab.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value: string) => [{ type: 'text', text: value }],
    },
    isConcurrencySafe: () => false,
    presentCall(args): GenericCallView {
      return { card: 'generic', title: `Controle de máquina — ${args.action}`, kind: 'execute' }
    },
    async execute(args, exec) {
      if (process.platform !== 'win32') {
        throw new Error('machine_input requires a Windows host; this platform has no user32 input bridge')
      }
      const payload = machineInputPayload(args)
      const stdout = await runPowershell(MACHINE_INPUT_SCRIPT, { stdin: payload, signal: exec.signal })
      const result = stdout.trim()
      return result.length > maxChars ? `${result.slice(0, maxChars)}…` : result
    },
  }))
}

/** Project one capture outcome into its envelope + image blocks. */
function captureContent(value: ScreenCaptureValue): ContentBlock[] {
  const blocks: ContentBlock[] = [
    { type: 'text', text: `<path>${value.path}</path>\n<type>image</type>\n<content>${value.image.mediaType} image, ${value.image.width}x${value.image.height} px, ${value.image.bytes} bytes</content>` },
  ]
  if (value.description !== undefined) {
    blocks.push({ type: 'text', text: `=== SCREEN ANALYSIS (VLM) ===\n${value.description}\n=== END ANALYSIS ===` })
  }
  blocks.push({ type: 'image', attachment: imageRefFromValue(value.image) })
  return blocks
}

/** One invalid machine_input argument. */
class MachineInputError extends Error {}

/** Argument set accepted by `machine_input`. */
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

/** Validate and normalize one `machine_input` argument set. */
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
    case 'mouse_move': {
      const x = int('x', args.x, true)
      const y = int('y', args.y, true)
      return JSON.stringify({ action: args.action, x, y })
    }
    case 'mouse_click': {
      const button = args.button ?? 'left'
      return JSON.stringify({ action: args.action, button, x: int('x', args.x, false), y: int('y', args.y, false) })
    }
    case 'mouse_scroll': {
      const dx = int('dx', args.dx, false)
      const dy = int('dy', args.dy, false)
      if (dx === undefined && dy === undefined) throw new MachineInputError('mouse_scroll needs "dx" or "dy"')
      return JSON.stringify({ action: args.action, dx: dx ?? 0, dy: dy ?? 0 })
    }
    case 'type_text': {
      const text = args.text
      if (text === undefined || text.length === 0) throw new MachineInputError('"text" must be a non-empty string for type_text')
      if (text.length > 4000) throw new MachineInputError('"text" exceeds the 4000-character bound; split the text into parts')
      return JSON.stringify({ action: args.action, text })
    }
    case 'press_keys': {
      const keys = args.keys
      if (keys === undefined || keys.length === 0) throw new MachineInputError('"keys" must be a non-empty SendKeys sequence')
      if (keys.length > 200) throw new MachineInputError('"keys" exceeds the 200-character bound')
      return JSON.stringify({ action: args.action, keys })
    }
  }
  throw new MachineInputError(`unknown action: ${args.action}`)
}

/** Base file name for a stored screenshot. */
function pngName(): string {
  return `captura-${Date.now()}.png`
}
