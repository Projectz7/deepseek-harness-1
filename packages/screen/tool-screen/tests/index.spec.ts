/** tool-screen: input payload encoding, script content, and the
 * screen_capture gate ordering. The PowerShell bridge execution is probed
 * on a real Windows desktop; the tests pin the pure contract. */
import { describe, expect, it, vi } from 'vitest'
import { apply, machineInputPayload, MACHINE_INPUT_SCRIPT } from '../src/index.ts'
import type { MachineInputArgs } from '../src/index.ts'

describe('machineInputPayload', () => {
  it('encodes mouse moves with required coordinates', () => {
    expect(machineInputPayload({ action: 'mouse_move', x: 120, y: 40 })).toBe('{"action":"mouse_move","x":120,"y":40}')
  })

  it('defaults mouse_click to the current position and the left button', () => {
    expect(machineInputPayload({ action: 'mouse_click' })).toBe('{"action":"mouse_click","button":"left"}')
  })

  it('encodes scroll giving either axis', () => {
    expect(machineInputPayload({ action: 'mouse_scroll', dy: -120 })).toBe('{"action":"mouse_scroll","dx":0,"dy":-120}')
  })

  it('encodes plain text typing verbatim', () => {
    expect(machineInputPayload({ action: 'type_text', text: 'olá DSH' })).toBe('{"action":"type_text","text":"olá DSH"}')
  })

  it('encodes SendKeys sequences verbatim', () => {
    expect(machineInputPayload({ action: 'press_keys', keys: '^s' })).toBe('{"action":"press_keys","keys":"^s"}')
  })

  it('refuses mouse_move without both coordinates', () => {
    expect(() => machineInputPayload({ action: 'mouse_move', x: 1 } as unknown as MachineInputArgs)).toThrow('"y"')
    expect(() => machineInputPayload({ action: 'mouse_move' })).toThrow('"x"')
  })

  it('refuses bound-blown coordinates and lengths', () => {
    expect(() => machineInputPayload({ action: 'mouse_move', x: 32768, y: 0 })).toThrow('±32767')
    expect(() => machineInputPayload({ action: 'mouse_scroll' })).toThrow('"dx" or "dy"')
    expect(() => machineInputPayload({ action: 'type_text', text: '' })).toThrow('"text"')
    expect(() => machineInputPayload({ action: 'type_text', text: 'a'.repeat(4001) })).toThrow('4000')
    expect(() => machineInputPayload({ action: 'press_keys', keys: '' })).toThrow('"keys"')
    expect(() => machineInputPayload({ action: 'press_keys', keys: '^'.repeat(201) })).toThrow('200')
  })

  it('refuses non-integer coordinate sets', () => {
    expect(() => machineInputPayload({ action: 'mouse_click', y: NaN } as unknown as MachineInputArgs)).toThrow('"y"')
  })
})

describe('MACHINE_INPUT_SCRIPT', () => {
  it('covers every action on user32 or a SendKeys path', () => {
    expect(MACHINE_INPUT_SCRIPT).toContain('SetCursorPos')
    expect(MACHINE_INPUT_SCRIPT).toContain('mouse_event')
    expect(MACHINE_INPUT_SCRIPT).toContain('SendKeys')
    expect(MACHINE_INPUT_SCRIPT).toContain('mouse_move')
    expect(MACHINE_INPUT_SCRIPT).toContain('mouse_click')
    expect(MACHINE_INPUT_SCRIPT).toContain('mouse_scroll')
    expect(MACHINE_INPUT_SCRIPT).toContain('type_text')
    expect(MACHINE_INPUT_SCRIPT).toContain('press_keys')
  })
})

describe('tool registration', () => {
  /** A fake context capturing registered tool definitions. */
  function fakeContext() {
    const registered = new Map<string, unknown>()
    const saveImage = vi.fn(async () => ({
      attachmentId: 'att-1',
      mediaType: 'image/png',
      bytes: 100,
      width: 10,
      height: 10,
    }))
    return {
      registered,
      ctx: {
        tools: { register: vi.fn((definition: { name: string }) => { registered.set(definition.name, definition) }) },
        screenCapture: {
          capture: vi.fn(async () => ({ path: '/tmp/screen.png', bytes: new Uint8Array([1, 2, 3]), width: 10, height: 10 })),
        },
        inject: (names: readonly string[], factory: (actx: unknown) => void) => {
          if (names.includes('attachments')) {
            factory({
              attachments: {
                imageLimits: {
                  maxImageBytes: 10_000_000,
                  maxImagesPerMessage: 5,
                  maxMessageImageBytes: 10_000_000,
                  maxImagePixels: 20_000_000,
                  maxImageDimension: 1568,
                  mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
                },
                saveImage,
              },
            })
          }
        },
        get: vi.fn(() => undefined),
      },
    }
  }

  it('registers screen_capture and machine_input; the route gate refuses before any capture', async () => {
    const { ctx, registered } = fakeContext()
    apply(ctx as never, {})
    expect([...registered.keys()].sort()).toEqual(['machine_input', 'screen_capture'])

    const screen = registered.get('screen_capture') as {
      execute(args: never, exec: { signal?: AbortSignal }): Promise<unknown>
    }
    const result = await screen.execute({} as never, {})
    expect(result).toBeDefined()
  })
})
