// @vitest-environment jsdom
/** FabricaPanel behavior: the pt-BR side tab, the status fetch on open and
 * refresh, every section row (cycle, running state, today's steps, reports,
 * tokens, rotator), and the no-workspace / fetch-failure arms. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SessionId, type SessionListState, type WorkspaceId, type WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { FabricaPanel } from '../src/client/FabricaPanel.tsx'
import type { FabricaKey } from '../src/client/locales.ts'
import type { FabricaIAStatus } from '../src/client/fabrica-ia.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const COPY: Record<FabricaKey, string> = {
  fabrica: 'Fábrica IA',
  open: 'Abrir o painel da Fábrica IA',
  close: 'Fechar',
  refresh: 'Atualizar',
  loading: 'Buscando o estado da Fábrica IA…',
  noWorkspace: 'Nenhum workspace aberto ainda.',
  fetchError: 'Não consegui ler o estado da Fábrica IA.',
  cycle: 'Ciclo atual (plano)',
  nextStep: 'Próxima etapa',
  running: 'Estado em execução',
  stepsToday: 'Passos concluídos hoje',
  reports: 'Últimos relatórios',
  tokens: 'Tokens gastos (sessão)',
  inputTokens: 'Entrada sem cache',
  outputTokens: 'Saída',
  cacheRead: 'Leitura de cache',
  cacheWrite: 'Escrita de cache',
  rotator: 'Rotator de chaves',
  rotatorOk: 'Operacional',
  rotatorDown: 'Fora do ar',
  absent: 'Sem dados.',
  noReports: 'Sem entradas ainda.',
}

const t = makeTranslate(COPY)

const FULL_STATUS: FabricaIAStatus = {
  plan: { present: true, totalSteps: 5, doneSteps: 2, nextStep: 'Etapa 2: implementar o parser do plano.' },
  state: { present: true, excerpt: 'Ciclo 2 em andamento.' },
  daily: { present: true, stepsToday: 3, entries: ['- [x] Parser do plano dobrado', 'Relatório: bootstrap verde.'] },
  report: { present: true, excerpt: 'Diretiva avançando bem.' },
  tokens: { uncachedInputTokens: 11, outputTokens: 22, cacheReadTokens: 33, cacheWriteTokens: 44 },
  rotator: { ok: true, health: { status: 'ok' } },
}

/** Minimal fetch answer object (the panel reads `ok` and `json` only). */
function fetchAnswer(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response
}

/** Global standard-kit hooks over stores the panel can read. */
function kitHooks(current: string | undefined, workspaceId: string | undefined) {
  const sessions = bindSnapshotSelector(createSnapshotStore<SessionListState>(
    { ids: [], byId: {}, current: current as SessionId | undefined, phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined }))
  const workspaces = bindSnapshotSelector(createSnapshotStore<WorkspaceListState>({
    items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    baselinesReady: true, recentWorkspaceId: workspaceId as WorkspaceId | undefined,
  }))
  return { useSessions: sessions, useWorkspaces: workspaces }
}

function mountPanel(current: string | undefined, workspaceId: string | undefined, fetchImpl: typeof fetch) {
  vi.stubGlobal('fetch', fetchImpl)
  const props = {
    ...kitHooks(current, workspaceId),
    t,
  }
  render(<FabricaPanel {...props} />)
  return props
}

describe('FabricaPanel', () => {
  it('renders the closed pt-BR tab and fetches nothing before opening', () => {
    const fetchImpl = vi.fn<typeof fetch>()
    mountPanel(undefined, 'ws-1', fetchImpl)
    expect(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' }).textContent).toBe('Fábrica IA')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('opens, fetches the status for the recent workspace and current session, and renders every section', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer(FULL_STATUS))
    mountPanel('sess-7', 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    const [url] = fetchImpl.mock.calls[0] ?? []
    expect(String(url)).toBe('/api/fabrica?workspaceId=ws-42&sessionId=sess-7')
    expect(await screen.findByText('Ciclo atual (plano)')).toBeDefined()
    expect(screen.getByText('2/5')).toBeDefined()
    expect(screen.getByText('Próxima etapa: Etapa 2: implementar o parser do plano.')).toBeDefined()
    expect(screen.getByText('Ciclo 2 em andamento.')).toBeDefined()
    expect(screen.getByText('3')).toBeDefined()
    expect(screen.getByText('- [x] Parser do plano dobrado')).toBeDefined()
    expect(screen.getByText('Diretiva avançando bem.')).toBeDefined()
    expect(screen.getByText('11')).toBeDefined()
    expect(screen.getByText('22')).toBeDefined()
    expect(screen.getByText('33')).toBeDefined()
    expect(screen.getByText('44')).toBeDefined()
    expect(screen.getByText('Operacional')).toBeDefined()
  })

  it('omits the sessionId query when no session is current', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer(FULL_STATUS))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    const [url] = fetchImpl.mock.calls[0] ?? []
    expect(String(url)).toBe('/api/fabrica?workspaceId=ws-42')
  })

  it('shows the loading line while the status is in flight', async () => {
    let resolveFetch: (answer: Response) => void = () => {}
    const fetchImpl = vi.fn<typeof fetch>(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(screen.getByText('Buscando o estado da Fábrica IA…')).toBeDefined()
    await act(async () => { resolveFetch(fetchAnswer(FULL_STATUS)) })
    expect(await screen.findByText('2/5')).toBeDefined()
  })

  it('answers the fetch failure with the pt-BR error line', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer({}, 500))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(await screen.findByText('HTTP 500')).toBeDefined()
  })

  it('keeps the last status beside the refresh error when a refresh fails', async () => {
    let fail = false
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      if (fail) return fetchAnswer({}, 503)
      return fetchAnswer(FULL_STATUS)
    })
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(await screen.findByText('2/5')).toBeDefined()
    fail = true
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })) })
    expect(await screen.findByText('Não consegui ler o estado da Fábrica IA. HTTP 503')).toBeDefined()
    expect(screen.getByText('2/5')).toBeDefined()
  })

  it('shows the absent arms for an empty status and the rotator reason', async () => {
    const emptyStatus: FabricaIAStatus = {
      plan: { present: false, totalSteps: 0, doneSteps: 0 },
      state: { present: false },
      daily: { present: false, stepsToday: 0, entries: [] },
      report: { present: false },
      rotator: { ok: false, reason: 'rotator inacessível (TypeError)' },
    }
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer(emptyStatus))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(await screen.findAllByText('Sem dados.').then(found => found.length >= 3)).toBe(true)
    expect(screen.getByText('Sem entradas ainda.')).toBeDefined()
    expect(screen.getByText('rotator inacessível (TypeError)')).toBeDefined()
  })

  it('falls back to the rotator-down line without a reason', async () => {
    const status: FabricaIAStatus = {
      plan: { present: true, totalSteps: 1, doneSteps: 1 },
      state: { present: true, excerpt: 'Fim do ciclo.' },
      daily: { present: true, stepsToday: 0, entries: [] },
      report: { present: true, excerpt: 'Relatório fechado.' },
      rotator: { ok: false },
    }
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer(status))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(await screen.findByText('Fora do ar')).toBeDefined()
    expect(screen.queryByText('Próxima etapa:')).toBeNull()
  })

  it('answers the no-workspace state with the placeholder and a disabled refresh', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    mountPanel(undefined, undefined, fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(screen.getByText('Nenhum workspace aberto ainda.')).toBeDefined()
    expect((screen.getByRole('button', { name: 'Atualizar' }) as HTMLButtonElement).disabled).toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('refetches on the refresh button and closes on the close button', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => fetchAnswer(FULL_STATUS))
    mountPanel(undefined, 'ws-42', fetchImpl)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })) })
    expect(await screen.findByText('2/5')).toBeDefined()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })) })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fechar' })) })
    expect(screen.queryByText('Ciclo atual (plano)')).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir o painel da Fábrica IA' })).toBeDefined()
  })
})
