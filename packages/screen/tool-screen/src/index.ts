/**
 * Model-facing machine-power tools: real screen capture and auxiliary
 * mouse/keyboard control on Windows hosts.
 *
 * `screen_capture` returns the frame itself as a durable image attachment
 * (the `read_image` envelope); `machine_input` drives the mouse and keyboard
 * through user32/SendKeys. Both run the same zero-dependency PowerShell
 * bridge; each degrades to a plain model-visible error off Windows.
 * @module @deepseek-ai/dsh-tool-screen
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-attachment'
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-screen-capture'
import { runPowershell } from '@deepseek-ai/dsh-screen-capture'
import { assertImageCapableRoute, imageRefFromValue, type ImageReadValue } from '@deepseek-ai/dsh-tool-fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { GenericCallView } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const name = 'tool-screen'
export const inject = ['tools', 'screenCapture']

export interface Config {
  /** Maximum characters kept in one machine_input string result. */
  maxOutputChars?: number
}

export const Config: z<Config> = z.object({
  maxOutputChars: z.number().default(8000),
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
  '    \'mouse_move\' {',
  '        [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y)',
  '    }',
  '    \'mouse_click\' {',
  '        if ($payload.x -ne $null) { [void][DshUser32]::SetCursorPos([int]$payload.x, [int]$payload.y) }',
  '        $pair = switch ($payload.button) {',
  '            \'right\' { @(8, 16) }',
  '            \'middle\' { @(16, 32) }',
  '            default { @(2, 4) }',
  '        }',
  '        [DshUser32]::mouse_event([uint32]$pair[0], 0, 0, 0, [System.UIntPtr]::Zero)',
  '        Start-Sleep -Milliseconds 40',
  '        [DshUser32]::mouse_event([uint32]$pair[1], 0, 0, 0, [System.UIntPtr]::Zero)',
  '    }',
  '    \'mouse_scroll\' {',
  '        $dx = [int]$payload.dx % 4294967296; if ($dx -lt 0) { $dx += 4294967296 }',
  '        $dy = [int]$payload.dy % 4294967296; if ($dy -lt 0) { $dy += 4294967296 }',
  '        if ($dx -ne 0) { [DshUser32]::mouse_event(0x1000, 0, 0, [uint32]$dx, [System.UIntPtr]::Zero) }',
  '        if ($dy -ne 0) { [DshUser32]::mouse_event(0x0800, 0, 0, [uint32]$dy, [System.UIntPtr]::Zero) }',
  '    }',
  '    \'type_text\' {',
  '        $text = [string]$payload.text',
  "        $escaped = ($text.ToCharArray() | ForEach-Object { if ('+^%~()[]{}'.Contains([string]$_)) { '{' + $_ + '}' } else { [string]$_ } }) -join ''",
  '        [System.Windows.Forms.SendKeys]::SendWait($escaped)',
  '    }',
  '    \'press_keys\' {',
  '        [System.Windows.Forms.SendKeys]::SendWait([string]$payload.keys)',
  '    }',
  '}',
  'Write-Output (\'{"ok":true}\')',
].join('\n')

/** Structured outcome declared by the `screen_capture` output schema. */
export type ScreenCaptureValue = ImageReadValue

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

export function apply(ctx: Context, config: Config): void {
  const maxChars = config.maxOutputChars ?? 8000

  // The capture tool lives only beside a durable attachment store — its
  // image blocks must survive the turn. Execution re-checks for direct callers.
  ctx.inject(['attachments'], (actx) => {
    const attachments = actx.attachments
    const limits = attachments.imageLimits

    ctx.tools.register(defineTool({
      name: 'screen_capture',
      description: 'Capture one screenshot of the user\'s primary display and return the image itself for inspection. '
        + 'Oversized frames are downscaled before storage, so reasoning coordinates are measured against the returned image. '
        + 'Requires the current model to accept image input.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            path: { type: 'string', required: true },
            image: IMAGE_VALUE_SCHEMA,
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
      async execute(_args, exec) {
        // Gates before any capture: attachments mounted, deployment media
        // types, and the calling route's declared image input.
        if (!limits.mediaTypes.includes('image/png')) {
          throw new Error('screen_capture refused: this deployment does not accept image/png attachments')
        }
        await assertImageCapableRoute(ctx, exec, 'the live screen')
        const captured = await ctx.screenCapture.capture({ signal: exec.signal, maxSide: limits.maxImageDimension })
        let ref: ImageAttachmentRef
        try {
          ref = await attachments.saveImage({ data: captured.bytes, mediaType: 'image/png', name: pngName() })
        } catch (error: unknown) {
          if (!(error instanceof AttachmentError)) throw error
          // Dimension/byte refusals stay recoverable model errors; a full-screen
          // frame above the deployment limits carries its own instruction.
          throw new Error(`cannot store the captured screenshot: ${error.message}`, { cause: error })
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
  return [
    { type: 'text', text: `<path>${value.path}</path>\n<type>image</type>\n<content>${value.image.mediaType} image, ${value.image.width}x${value.image.height} px, ${value.image.bytes} bytes</content>` },
    { type: 'image', attachment: imageRefFromValue(value.image) },
  ]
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

/**
 * Validate one action argument set against its own field requirements and
 * encode the script's stdin record.
 * @param args - the model-supplied arguments.
 * @returns the JSON payload string.
 * @throws MachineInputError naming the offending field.
 */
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
}

/** The captured frame name; the stamp sorts chronologically in the rail. */
function pngName(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `screenshot-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`
}
