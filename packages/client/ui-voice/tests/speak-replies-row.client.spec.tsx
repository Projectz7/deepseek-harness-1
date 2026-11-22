// @vitest-environment jsdom
/** SpeakRepliesRow behavior: pt-BR copy, the selector menu with both
 * choices, and clicks driving the persisted write. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SessionListState, type WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { SpeakRepliesRow } from '../src/client/SpeakRepliesRow.tsx'
import type { SpeakRepliesRowComponentProps } from '../src/client/SpeakRepliesRow.tsx'
import { createSpeakRepliesRowStore } from '../src/client/settings-store.ts'
import type { VoiceKey } from '../src/client/index.ts'

afterEach(cleanup)

const COPY: Record<VoiceKey, string> = {
  voice: 'Conversa por voz',
  noMic: 'Voz indisponível neste navegador',
  denied: 'Microfone bloqueado. Libere a permissão e tente de novo.',
  nudge: 'Estou ouvindo. Quer que eu detalhe o resultado, avance para a próxima etapa ou tente outra abordagem?',
  standby: 'Vou ficar em espera. Toque no microfone quando precisar.',
  working: 'Entendi, vou cuidar disso.',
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

/** Empty global standard-kit hooks (the row reads neither). */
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

function mount(speakReplies: 'on' | 'off') {
  const store = createSpeakRepliesRowStore().create()
  store.actions.sync(speakReplies, 0)
  const setSpeakReplies = vi.fn()
  const props: SpeakRepliesRowComponentProps = {
    useSessions: emptySessions(),
    useWorkspaces: emptyWorkspaces(),
    useStore: bindSnapshotSelector(store),
    actions: store.actions,
    t,
    setSpeakReplies,
  }
  render(<SpeakRepliesRow {...props} />)
  return { store, setSpeakReplies }
}

describe('SpeakRepliesRow', () => {
  it('renders the pt-BR copy with the current choice on the anchor', () => {
    mount('on')
    expect(screen.getByText('Falar respostas')).toBeDefined()
    expect(screen.getByText('Com a conversa por voz ativa, lê em voz alta o resumo de cada resposta.')).toBeDefined()
    expect(screen.getByRole('button', { name: /Falando/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('selects Silencioso and follows later store changes', () => {
    const b = mount('on')
    fireEvent.click(screen.getByRole('button', { name: /Falando/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Silencioso' }))
    expect(b.setSpeakReplies).toHaveBeenCalledExactlyOnceWith('off')
    // Menu closed on pick; the anchor keeps the old label until the scope mirror moves.
    expect(screen.queryByRole('menuitem', { name: 'Silencioso' })).toBeNull()
    expect(screen.getByRole('button', { name: /Falando/ })).toBeDefined()
    act(() => { b.store.actions.sync('off', 1) })
    expect(screen.getByRole('button', { name: /Silencioso/ })).toBeDefined()
  })

  it('opens from the off choice and picks Falando back', () => {
    const b = mount('off')
    fireEvent.click(screen.getByRole('button', { name: /Silencioso/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Falando' }))
    expect(b.setSpeakReplies).toHaveBeenCalledExactlyOnceWith('on')
    // The menu closes on pick; the anchor follows the store, not the click.
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(screen.getByRole('button', { name: /Silencioso/ })).toBeDefined()
  })
})
