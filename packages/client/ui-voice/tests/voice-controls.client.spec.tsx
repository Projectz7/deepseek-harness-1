// @vitest-environment jsdom
/** VoiceControls loop behavior: pt-BR recognition language, the 5s silence
 * hold (breathing pauses keep the mic open and continued speech merges into
 * one message), the hands-free turn cycle (digest speech then mic reopen),
 * the spoken-replies mute gate, silence nudges, and the unsupported-browser
 * arm. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import {
  createSnapshotStore, EMPTY_CHAT_SNAPSHOT, EMPTY_CONVERSATION_VIEWS,
} from '@deepseek-ai/dsh-client-runtime/client'
import type { ConversationSnapshot, SessionId, SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { VoiceControls } from '../src/client/VoiceControls.tsx'
import type { VoiceControlsProps } from '../src/client/VoiceControls.tsx'
import { createSpeakRepliesRowStore } from '../src/client/settings-store.ts'
import type { VoiceKey } from '../src/client/index.ts'

beforeEach(() => {
  vi.useFakeTimers()
  // Proactive speech is suppressed at night; pin a daytime hour so the
  // silence-loop assertions exercise the nudge path deterministically.
  vi.setSystemTime(new Date('2026-11-28T14:00:00'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete (window as { speechSynthesis?: unknown }).speechSynthesis
  delete (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance
  delete (window as { SpeechRecognition?: unknown }).SpeechRecognition
})

const COPY: Record<VoiceKey, string> = {
  voice: 'Conversa por voz',
  noMic: 'Voz indisponível neste navegador',
  denied: 'Microfone bloqueado. Libere a permissão e tente de novo.',
  nudge: 'Estou ouvindo. Quer que eu detalhe o resultado, avance para a próxima etapa ou tente outra abordagem?',
  standby: 'Vou ficar em espera. Toque no microfone quando precisar.',
  neuralTitle: 'Voz neural (gratuita)',
  neuralDescription: 'As falas são sintetizadas pelo serviço gratuito da Edge no host; quando ele falha, a voz do navegador assume automaticamente.',
  neuralOn: 'Voz neural',
  neuralOff: 'Voz do navegador',
  speakTitle: 'Falar respostas',
  speakDescription: 'Com a conversa por voz ativa, lê em voz alta o resumo de cada resposta.',
  speakOn: 'Falando',
  speakOff: 'Silencioso',
}
const t = makeTranslate(COPY)

/** Silence hold before held speech is sent (mirrors SEND_HOLD_MS). */
const HOLD_MS = 5000

/** Recognition instances the fake constructor produced, oldest first. */
const recognitions: Array<InstanceType<ReturnType<typeof fakeRecognition>> & {
  start: ReturnType<typeof vi.fn>
  abort: ReturnType<typeof vi.fn>
}> = []

function fakeRecognition() {
  return class FakeRecognition {
    lang = ''
    continuous = false
    interimResults = false
    maxAlternatives = 1
    onresult: ((
      event: { resultIndex: number; results: Array<{ isFinal: boolean; length: number; 0: { transcript: string } }> },
    ) => void) | null = null
    onerror: ((event: { error: string }) => void) | null = null
    onend: (() => void) | null = null
    start = vi.fn()
    stop = vi.fn()
    abort = vi.fn()
    constructor() { recognitions.push(this) }
  }
}

class FakeUtterance {
  lang = ''
  rate = 1
  voice: object | undefined
  onend: (() => void) | null = null
  text: string
  constructor(text: string) { this.text = text }
}

/** Browser primitives the loop feature-detects, captured for assertions. */
function stubBrowser() {
  const spoken: FakeUtterance[] = []
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      cancel: vi.fn(),
      speak: (utterance: FakeUtterance) => { spoken.push(utterance) },
      getVoices: () => [] as Array<{ lang: string }>,
    },
  })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance })
  recognitions.length = 0
  ;(window as { SpeechRecognition?: unknown }).SpeechRecognition = fakeRecognition()
  return { spoken }
}

const SID = 's1' as SessionId

/** Empty global standard-kit hooks (the toggle reads neither). */
function emptySessions() {
  return bindSnapshotSelector(createSnapshotStore<SessionListState>(
    { ids: [], byId: {}, current: undefined, phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined }))
}

function emptyWorkspaces() {
  return bindSnapshotSelector(createSnapshotStore<WorkspaceListState>({
    items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  }))
}

/** A conversation snapshot with only the running flag and nodes made concrete. */
function baseSnapshot(running: boolean, nodes: ConversationSnapshot['nodes']): ConversationSnapshot {
  return {
    sessionId: SID, views: EMPTY_CONVERSATION_VIEWS, chat: EMPTY_CHAT_SNAPSHOT,
    nodes, turnTimings: new Map(), turnEnds: new Map(), partial: null, runningCalls: [],
    pending: [], queue: [], running, composerPhase: 'active', removed: false,
    openState: 'open', openError: null, hasMore: false, loadingOlder: false,
    promptError: null, blank: false, subagent: null, lastAgentError: null,
  }
}

function mount(speakReplies: 'on' | 'off' = 'on') {
  const session = createSnapshotStore<ConversationSnapshot>(baseSnapshot(false, []))
  const rowStore = createSpeakRepliesRowStore().create()
  rowStore.actions.sync(speakReplies, 0)
  const sendText = vi.fn()
  const props: VoiceControlsProps = {
    sessionId: SID,
    // InputZone owner props arrive from the composer's renderSlot site; the
    // toggle reads neither, so inert stubs stand in (client testing discipline).
    session: undefined as never,
    input: undefined as never,
    useSession: bindSnapshotSelector(session),
    useSessions: emptySessions(),
    useWorkspaces: emptyWorkspaces(),
    useProjection: () => undefined,
    useInput: () => { throw new Error('unused') },
    inputActions: { setDraft: () => { throw new Error('unused') }, submit: () => { throw new Error('unused') } } as never,
    useStore: bindSnapshotSelector(rowStore),
    actions: rowStore.actions,
    useNeuralVoice: bindSnapshotSelector(createSnapshotStore({ neural: false })),
    sendText,
    t,
  }
  render(<VoiceControls {...props} />)
  return { session, rowStore, sendText }
}

/** Recognition event with the accumulated session list; entries below
 * `resultIndex` stand for already-collected turns and stay unread. */
function recognitionEvent(transcript: string, isFinal: boolean, resultIndex: number) {
  const results = []
  for (let i = 0; i < resultIndex; i++) {
    results.push({ isFinal: true, length: 1, 0: { transcript: 'anterior' } })
  }
  results.push({ isFinal, length: 1, 0: { transcript } })
  return { resultIndex, results }
}

/** Final transcript event for newly heard speech. */
function heard(recognition: { onresult: ((event: never) => void) | null }, transcript: string, resultIndex = 0): void {
  recognition.onresult!(recognitionEvent(transcript, true, resultIndex) as never)
}

/** Interim transcript event: speech activity without finalized words. */
function interimHeard(recognition: { onresult: ((event: never) => void) | null }, transcript: string, resultIndex = 0): void {
  recognition.onresult!(recognitionEvent(transcript, false, resultIndex) as never)
}

/** Advances the fake clock past the silence hold. */
function elapseHold(): void {
  act(() => { vi.advanceTimersByTime(HOLD_MS) })
}

/** One finished assistant turn carrying a digest line. */
const finishedTurn = (): ConversationSnapshot => baseSnapshot(false, [{
  kind: 'assistant', seq: 1, time: 0, turn: 1, step: 1,
  blocks: [{ kind: 'text', text: 'Trabalho feito.\nFala: tudo pronto, quer detalhes?' }],
}])

describe('VoiceControls', () => {
  it('renders a disabled pt-BR button when the browser has no voice support', () => {
    mount()
    const button = screen.getByRole('button', { name: 'Voz indisponível neste navegador' })
    expect(button.getAttribute('disabled')).toBeDefined()
  })

  it('listens continuously in pt-BR and sends held speech after the silence pause', () => {
    const { spoken } = stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    expect(recognitions).toHaveLength(1)
    expect(recognitions[0]!.lang).toBe('pt-BR')
    expect(recognitions[0]!.continuous).toBe(true)
    expect(recognitions[0]!.interimResults).toBe(true)
    expect(recognitions[0]!.start).toHaveBeenCalledOnce()
    act(() => { heard(recognitions[0]!, ' olá mundo ') })
    expect(b.sendText).not.toHaveBeenCalled()
    elapseHold()
    expect(b.sendText).toHaveBeenCalledExactlyOnceWith('olá mundo')
    expect(spoken).toHaveLength(0)
  })

  it('keeps the mic open through breathing pauses and merges continued speech', () => {
    const { spoken } = stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { heard(recognitions[0]!, ' olá ') })
    act(() => { vi.advanceTimersByTime(3000) })
    act(() => { interimHeard(recognitions[0]!, 'mundo') })
    act(() => { vi.advanceTimersByTime(3000) })
    expect(b.sendText).not.toHaveBeenCalled()
    act(() => { heard(recognitions[0]!, ' mundo ', 1) })
    elapseHold()
    expect(b.sendText).toHaveBeenCalledExactlyOnceWith('olá mundo')
    // The hold's own stop produces one trailing onend echo: nothing re-sends.
    act(() => { recognitions[0]!.onend!() })
    expect(b.sendText).toHaveBeenCalledExactlyOnceWith('olá mundo')
    expect(spoken).toHaveLength(0)
  })

  it('sends the buffered speech when the engine ends before the hold elapses', () => {
    stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { heard(recognitions[0]!, 'oi') })
    act(() => { recognitions[0]!.onend!() })
    expect(b.sendText).toHaveBeenCalledExactlyOnceWith('oi')
  })

  it('sends the buffered speech when the engine errors before the hold elapses', () => {
    stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { heard(recognitions[0]!, 'oi') })
    act(() => { recognitions[0]!.onerror!({ error: 'network' }) })
    expect(b.sendText).toHaveBeenCalledExactlyOnceWith('oi')
  })

  it('drops an interim-only utterance after the hold and nudges instead of sending', () => {
    const { spoken } = stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { interimHeard(recognitions[0]!, 'oi parcial') })
    elapseHold()
    expect(b.sendText).not.toHaveBeenCalled()
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe(COPY.nudge)
  })

  it('speaks the digest in pt-BR and reopens the mic hands-free', () => {
    const { spoken } = stubBrowser()
    const b = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { heard(recognitions[0]!, 'continue') })
    elapseHold()
    // The assistant turn runs, then ends with a fresh digest.
    act(() => { b.session.set(baseSnapshot(true, [])) })
    act(() => { b.session.set(finishedTurn()) })
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe('tudo pronto, quer detalhes?')
    expect(spoken[0]!.lang).toBe('pt-BR')
    // Digest finished speaking: the mic reopens with no intermediate click.
    act(() => { spoken[0]!.onend!() })
    expect(recognitions.length).toBeGreaterThanOrEqual(2)
    expect(recognitions.find(r => r.continuous)!.start).toHaveBeenCalledOnce()
  })

  it('skips the digest but still reopens the mic when spoken replies are off', () => {
    const { spoken } = stubBrowser()
    const b = mount('off')
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { heard(recognitions[0]!, 'continue') })
    elapseHold()
    act(() => { b.session.set(baseSnapshot(true, [])) })
    act(() => { b.session.set(finishedTurn()) })
    expect(spoken).toHaveLength(0)
    expect(recognitions.length).toBeGreaterThanOrEqual(2)
    expect(recognitions.find(r => r.continuous)!.start).toHaveBeenCalledOnce()
  })

  it('nudges once on silence, then stands by after repeated silence', () => {
    const { spoken } = stubBrowser()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    // First silence: one spoken nudge, then the mic reopens.
    act(() => { recognitions[0]!.onend!() })
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe(COPY.nudge)
    act(() => { spoken[0]!.onend!() })
    expect(recognitions.length).toBeGreaterThanOrEqual(2)
    // Second silence: spoken standby, then the loop turns itself off.
    act(() => { recognitions.find(r => r.continuous)!.onend!() })
    expect(spoken).toHaveLength(2)
    expect(spoken[1]!.text).toBe(COPY.standby)
    act(() => { spoken[1]!.onend!() })
    const toggle = screen.getByRole('button', { name: 'Conversa por voz' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })

  it('speaks the denied notice and turns off when the mic is blocked', () => {
    const { spoken } = stubBrowser()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    act(() => { recognitions[0]!.onerror!({ error: 'not-allowed' }) })
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe(COPY.denied)
    act(() => { spoken[0]!.onend!() })
    expect(screen.getByRole('button', { name: 'Conversa por voz' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('turning the loop off mid-listen aborts the recognition', () => {
    stubBrowser()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    fireEvent.click(screen.getByRole('button', { name: 'Conversa por voz' }))
    expect(recognitions[0]!.abort).toHaveBeenCalledOnce()
  })
})
