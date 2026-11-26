// @vitest-environment jsdom
/** ListenButton behavior: pt-BR read-aloud on click, toggle to stop, and
 * the null arm without browser speech synthesis. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import {
  createSnapshotStore, EMPTY_CHAT_SNAPSHOT, EMPTY_CONVERSATION_VIEWS,
} from '@deepseek-ai/dsh-client-runtime/client'
import type {
  AssistantBlock, ConversationSnapshot, SessionId, SessionListState, WorkspaceListState,
} from '@deepseek-ai/dsh-client-runtime/client'
import { ListenButton, type ListenButtonProps } from '../src/client/ListenButton.tsx'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  delete (window as { speechSynthesis?: unknown }).speechSynthesis
  delete (window as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance
})

const t = makeTranslate(en)

class FakeUtterance {
  lang = ''
  rate = 1
  voice: { lang: string } | null = null
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  text: string
  constructor(text: string) { this.text = text }
}

function stubSynthesis(voices: Array<{ lang: string }> = []) {
  const spoken: FakeUtterance[] = []
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      cancel: vi.fn(),
      speak: (utterance: FakeUtterance) => { spoken.push(utterance) },
      getVoices: () => voices,
    },
  })
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance })
  return { spoken }
}

const mid = (id: string) => id as ListenButtonProps['messageId']
const sid = (id: string) => id as SessionId

/** Empty global standard-kit hooks (the button reads neither). */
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

/** One finalized assistant message carrying `blocks`, as the conversation projection builds them. */
function assistantMessage(id: string, blocks: readonly AssistantBlock[]): ConversationSnapshot['nodes'][number] {
  return { kind: 'assistant', seq: 1, messageId: mid(id), time: 0, turn: 1, step: 1, blocks }
}

/** A conversation snapshot with only the nodes field made concrete. */
function conversationSnapshot(nodes: ConversationSnapshot['nodes']): ConversationSnapshot {
  return {
    sessionId: sid('s1'), views: EMPTY_CONVERSATION_VIEWS, chat: EMPTY_CHAT_SNAPSHOT,
    nodes, turnTimings: new Map(), turnEnds: new Map(), partial: null, runningCalls: [],
    pending: [], queue: [], running: false, composerPhase: 'active', removed: false,
    openState: 'open', openError: null, hasMore: false, loadingOlder: false,
    promptError: null, blank: false, subagent: null, lastAgentError: null,
  }
}

function mount(
  messageId = 'm1',
  nodes: ConversationSnapshot['nodes'] = [assistantMessage('m1', [{ kind: 'text', text: 'Olá, tudo bem?' }])],
) {
  const session = createSnapshotStore<ConversationSnapshot>(conversationSnapshot(nodes))
  // Framework standard-kit stubs: the button consumes only the session
  // snapshot and the locale seat; the composed props type mandates delivery
  // of the rest (plain stubs per the client testing discipline).
  render(
    <ListenButton
      messageId={mid(messageId)}
      sessionId={sid('s1')}
      useSession={bindSnapshotSelector(session)}
      useSessions={emptySessions()}
      useWorkspaces={emptyWorkspaces()}
      useProjection={() => undefined}
      useInput={() => { throw new Error('unused') }}
      inputActions={{ setDraft: () => { throw new Error('unused') }, submit: () => { throw new Error('unused') } } as never}
      t={t}
    />,
  )
  return { session }
}

describe('ListenButton', () => {
  it('renders nothing without browser speech synthesis', () => {
    mount()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reads the reply aloud in pt-BR and toggles to stop', () => {
    const { spoken } = stubSynthesis([{ lang: 'pt-BR' }])
    mount()
    const button = screen.getByRole('button', { name: 'Ouvir' })
    fireEvent.click(button)
    expect(spoken).toHaveLength(1)
    expect(spoken[0]!.text).toBe('Olá, tudo bem?')
    expect(spoken[0]!.lang).toBe('pt-BR')
    expect(screen.getByRole('button', { name: 'Parar' })).toBeDefined()
    // Second click stops: synthesis cancelled, idle label back.
    fireEvent.click(screen.getByRole('button', { name: 'Parar' }))
    expect(screen.getByRole('button', { name: 'Ouvir' })).toBeDefined()
  })

  it('falls back to the first voice when none is Portuguese', () => {
    const { spoken } = stubSynthesis([{ lang: 'en-US' }])
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ouvir' }))
    expect(spoken[0]!.voice).toEqual({ lang: 'en-US' })
    expect(spoken[0]!.lang).toBe('en-US')
  })

  it('stays idle when the message has no text', () => {
    stubSynthesis()
    mount('m2', [assistantMessage('m2', [])])
    fireEvent.click(screen.getByRole('button', { name: 'Ouvir' }))
    expect(screen.getByRole('button', { name: 'Ouvir' })).toBeDefined()
  })

  it('returns to idle when the utterance ends or errors', () => {
    const { spoken } = stubSynthesis()
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Ouvir' }))
    act(() => { spoken[0]!.onend!() })
    expect(screen.getByRole('button', { name: 'Ouvir' })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Ouvir' }))
    act(() => { spoken[1]!.onerror!() })
    expect(screen.getByRole('button', { name: 'Ouvir' })).toBeDefined()
  })
})
