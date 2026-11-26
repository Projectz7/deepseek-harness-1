// @vitest-environment jsdom
/** Speech primitives: pt-BR language pin, the `Fala:` digest protocol,
 * feature detection, and the browser-native synthesis path. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  VOICE_LANG,
  extractFalaLine,
  lastAssistantText,
  recognitionConstructor,
  speak,
  stopSpeaking,
  voiceSupported,
} from '../src/client/speech.ts'

/** jsdom ships neither speech API; these stubs stand in for both halves. */
class FakeUtterance {
  lang = ''
  rate = 1
  voice: object | undefined
  onend: (() => void) | null = null
  text: string
  constructor(text: string) { this.text = text }
}

function stubSynthesis(voices: Array<{ lang: string }> = []): { spoken: FakeUtterance[]; cancel: ReturnType<typeof vi.fn> } {
  const spoken: FakeUtterance[] = []
  const cancel = vi.fn()
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { cancel, speak: (u: FakeUtterance) => { spoken.push(u) }, getVoices: () => voices },
  })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance })
  return { spoken, cancel }
}

afterEach(() => {
  delete (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance
  delete (window as { speechSynthesis?: unknown }).speechSynthesis
  delete (window as { SpeechRecognition?: unknown }).SpeechRecognition
  delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
})

describe('VOICE_LANG', () => {
  it('pins both loop halves to the shipped pt-BR dictionaries', () => {
    expect(VOICE_LANG).toBe('pt-BR')
  })
})

describe('extractFalaLine', () => {
  it('takes the last Fala line, trimmed', () => {
    const text = 'Passeio pelo código.\nFala:  Pronto, segue o resumo.  \nDepois disso.'
    expect(extractFalaLine(text)).toBe('Pronto, segue o resumo.')
  })

  it('caps the digest at 400 characters', () => {
    expect(extractFalaLine(`Fala: ${'a'.repeat(500)}`)).toHaveLength(400)
  })

  it('returns undefined with no digest line', () => {
    expect(extractFalaLine('Only prose, nothing to speak.')).toBeUndefined()
    expect(extractFalaLine('Fala:   ')).toBeUndefined()
    expect(extractFalaLine('')).toBeUndefined()
  })
})

describe('lastAssistantText', () => {
  it('joins the text blocks of the most recent assistant node', () => {
    const nodes = [
      { kind: 'user', blocks: [{ kind: 'text', text: 'oi' }] },
      { kind: 'assistant', blocks: [{ kind: 'text', text: 'Fala: ' }, { kind: 'text', text: 'pronto' }] },
      { kind: 'assistant', blocks: [{ kind: 'reasoning', text: 'ignorada' }, { kind: 'text', text: 'Fala: fim' }] },
    ]
    expect(lastAssistantText(nodes)).toBe('Fala: fim')
  })

  it('returns empty text with no assistant node', () => {
    expect(lastAssistantText([{ kind: 'user' }])).toBe('')
    expect(lastAssistantText([])).toBe('')
  })
})

describe('feature detection', () => {
  it('reports no constructor or support on a bare window', () => {
    expect(recognitionConstructor()).toBeUndefined()
    expect(voiceSupported()).toBe(false)
  })

  it('supports the loop only with both halves present', () => {
    stubSynthesis()
    class FakeRecognition { lang = ''; start(): void {} stop(): void {} abort(): void {} }
    ;(window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRecognition
    expect(recognitionConstructor()).toBe(FakeRecognition)
    expect(voiceSupported()).toBe(true)
    delete (window as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    expect(voiceSupported()).toBe(false)
  })
})

describe('speak (browser-native path)', () => {
  it('speaks with the pinned language and fires onend once', () => {
    const { spoken } = stubSynthesis([{ lang: 'pt-BR' }])
    const onend = vi.fn()
    speak('Fala: pronto', onend)
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe('Fala: pronto')
    expect(spoken[0]!.lang).toBe(VOICE_LANG)
    expect(spoken[0]!.voice).toEqual({ lang: 'pt-BR' })
    spoken[0]!.onend!()
    expect(onend).toHaveBeenCalledExactlyOnceWith()
  })

  it('prefers any Portuguese voice, then the first available', () => {
    const voices = [{ lang: 'en-US' }, { lang: 'pt-PT' }]
    const { spoken } = stubSynthesis(voices)
    speak('oi', () => {})
    expect(spoken[0]!.voice).toEqual({ lang: 'pt-PT' })
  })

  it('stops by cancelling the platform synthesizer', () => {
    const { cancel } = stubSynthesis()
    stopSpeaking()
    expect(cancel).toHaveBeenCalledOnce()
  })
})
