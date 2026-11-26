import { describe, expect, it } from 'vitest'
import type { DesktopControlAction } from '@deepseek-ai/dsh-desktop-control'
import {
  ADD_TYPE_SOURCE,
  buildActionScript,
  DESKTOP_COMMAND_ERROR,
  describeAction,
  parseCursorOutput,
  parseKeyCombo,
} from '@deepseek-ai/dsh-desktop-control-win/src/send-input-command.ts'

const bounds = { width: 1920, height: 1080 }

function scriptFor(action: DesktopControlAction): string {
  return buildActionScript(action, bounds)
}

describe('parseKeyCombo', () => {
  it('maps named keys, modifiers, letters, digits, and function keys', () => {
    expect(parseKeyCombo('enter')).toEqual([0x0d])
    expect(parseKeyCombo('ctrl+s')).toEqual([0x11, 0x53])
    expect(parseKeyCombo('ctrl+shift+t')).toEqual([0x11, 0x10, 0x54])
    expect(parseKeyCombo('alt+F4')).toEqual([0x12, 0x73])
    expect(parseKeyCombo('7')).toEqual([0x37])
    expect(parseKeyCombo('f5')).toEqual([0x74])
    expect(parseKeyCombo('win+r')).toEqual([0x5b, 0x52])
  })

  it('rejects empty combos and unknown tokens', () => {
    expect(() => parseKeyCombo('')).toThrow(`${DESKTOP_COMMAND_ERROR} key combo must be non-empty`)
    expect(() => parseKeyCombo('foo+a')).toThrow('unsupported modifier "foo"')
    expect(() => parseKeyCombo('ctrl+ß')).toThrow('unsupported key "ß"')
    expect(() => parseKeyCombo('ctrl+')).toThrow('unsupported key "ctrl"')
  })
})

describe('buildActionScript', () => {
  it('embeds the shared P/Invoke source in every script', () => {
    expect(ADD_TYPE_SOURCE).toContain('SendInput')
    expect(scriptFor({ kind: 'move', x: 1, y: 2 })).toContain('Add-Type -TypeDefinition')
  })

  it('moves the cursor with clamped absolute coordinates', () => {
    expect(scriptFor({ kind: 'move', x: 100, y: 50 })).toContain('SetCursorPos(100, 50)')
    expect(scriptFor({ kind: 'move', x: 5000, y: -3 })).toContain('SetCursorPos(1919, 0)')
  })

  it('clicks with an optional clamped move before the press and release', () => {
    const script = scriptFor({ kind: 'click', button: 'left', x: 10, y: 20 })
    expect(script).toContain('SetCursorPos(10, 20)')
    expect(script).toContain('Mouse(0, 0, 0, 2)')
    expect(script).toContain('Mouse(0, 0, 0, 4)')
    const rightless = scriptFor({ kind: 'click', button: 'right' })
    expect(rightless).not.toContain('::SetCursorPos(')
    expect(rightless).toContain('Mouse(0, 0, 0, 8)')
    expect(rightless).toContain('Mouse(0, 0, 0, 16)')
    expect(() => scriptFor({ kind: 'click', button: 'left', x: 10 })).toThrow('click needs both x and y')
    expect(() => scriptFor({ kind: 'click', button: 'left', y: 10 })).toThrow('click needs both x and y')
  })

  it('double-clicks as two full press-release pairs', () => {
    const script = scriptFor({ kind: 'double-click', x: 5, y: 6 })
    expect(script.match(/Mouse\(0, 0, 0, 2\)/g)).toHaveLength(2)
    expect(script.match(/Mouse\(0, 0, 0, 4\)/g)).toHaveLength(2)
    expect(script).toContain('SetCursorPos(5, 6)')
  })

  it('scrolls with wheel deltas encoded as unsigned 32-bit', () => {
    expect(scriptFor({ kind: 'scroll', deltaY: 120 })).toContain('Mouse(0, 0, 120, 2048)')
    expect(scriptFor({ kind: 'scroll', deltaY: -120 })).toContain('Mouse(0, 0, 4294967176, 2048)')
    const positioned = scriptFor({ kind: 'scroll', deltaY: -120, x: 3, y: 4 })
    expect(positioned).toContain('SetCursorPos(3, 4)')
    expect(() => scriptFor({ kind: 'scroll', deltaY: 0 })).toThrow('scroll deltaY must be non-zero')
    expect(() => scriptFor({ kind: 'scroll', deltaY: 1, x: 3 })).toThrow('scroll needs both x and y')
  })

  it('types text as unicode key events in press-release pairs', () => {
    const script = scriptFor({ kind: 'type', text: 'a😀' })
    expect(script).toContain('Keybd(0, 97, 4)')
    expect(script).toContain('Keybd(0, 97, 6)')
    expect(script).toContain('Keybd(0, 128512, 4)')
    expect(script).toContain('Keybd(0, 128512, 6)')
    expect(() => scriptFor({ kind: 'type', text: '' })).toThrow('type text must be non-empty')
  })

  it('plays key chords down then up in reverse order', () => {
    const script = scriptFor({ kind: 'key', combo: 'ctrl+s' })
    expect(script).toContain('[DshDesktop+Native]::Keybd(17, 0, 0)')
    expect(script).toContain('[DshDesktop+Native]::Keybd(83, 0, 0)')
    expect(script).toContain('[DshDesktop+Native]::Keybd(83, 0, 2)')
    expect(script).toContain('[DshDesktop+Native]::Keybd(17, 0, 2)')
    const single = scriptFor({ kind: 'key', combo: 'enter' })
    expect(single).toContain('Keybd(13, 0, 0)')
    expect(single).toContain('Keybd(13, 0, 2)')
    expect(single).not.toContain('Keybd(13, 0, 2), [DshDesktop+Native]::Keybd(')
  })

  it('submits every input batch through SendInput with a loud failure check', () => {
    const script = scriptFor({ kind: 'key', combo: 'enter' })
    expect(script).toContain('[DshDesktop+Native]::SendInput(')
    expect(script).toContain(`if ($sent -ne $inputs.Length) { Write-Error '${DESKTOP_COMMAND_ERROR} SendInput accepted '`)
  })

  it('reads the cursor position instead of submitting events', () => {
    const script = scriptFor({ kind: 'cursor' })
    expect(script).toContain('GetCursorPos([ref]$point)')
    expect(script).toContain('Write-Output "$($point.x),$($point.y)"')
    expect(script).not.toContain('[DshDesktop+Native]::SendInput(')
  })
})

describe('parseCursorOutput', () => {
  it('accepts one x,y line with surrounding whitespace', () => {
    expect(parseCursorOutput('10,20')).toEqual({ x: 10, y: 20 })
    expect(parseCursorOutput(' -5, 3\n')).toEqual({ x: -5, y: 3 })
  })

  it('rejects anything else', () => {
    expect(() => parseCursorOutput('oops')).toThrow(`${DESKTOP_COMMAND_ERROR} cursor output`)
    expect(() => parseCursorOutput('')).toThrow(`${DESKTOP_COMMAND_ERROR} cursor output`)
  })
})

describe('describeAction', () => {
  it('summarizes every action kind in Portuguese', () => {
    expect(describeAction({ kind: 'move', x: 1, y: 2 })).toBe('moveu o cursor para (1, 2)')
    expect(describeAction({ kind: 'click', button: 'left', x: 1, y: 2 })).toBe('clicou com o botão left em (1, 2)')
    expect(describeAction({ kind: 'click', button: 'right' })).toBe('clicou com o botão right')
    expect(describeAction({ kind: 'double-click', x: 1, y: 2 })).toBe('duplo clique em (1, 2)')
    expect(describeAction({ kind: 'scroll', deltaY: -1, x: 1, y: 2 })).toBe('rolou -1 unidades em (1, 2)')
    expect(describeAction({ kind: 'type', text: 'ab' })).toBe('digitou 2 caracteres')
    expect(describeAction({ kind: 'key', combo: 'ctrl+s' })).toBe('pressionou ctrl+s')
    expect(describeAction({ kind: 'cursor' })).toBe('leu a posição do cursor')
  })
})
