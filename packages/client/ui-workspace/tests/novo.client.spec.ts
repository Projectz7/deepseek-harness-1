/** The `/novo` contribution: availability gating and the restart flow. */

import { describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the workspace LocaleNamespaceMap merge so the bound
// translate's key union is the real one.
import type {} from '../src/client/index.ts'
import { novoContribution, type NovoDeps } from '../src/client/novo.ts'
import { en } from '../src/client/locales.ts'

const t = (key: string, _params?: Record<string, unknown>): string =>
  (en as Record<string, string>)[key] ?? key

/** One mutable list/workspaces pair driven by the tests. */
interface Bench {
  deps: NovoDeps
  archived: SessionId[]
  started: (string | undefined)[]
  prompts: string[]
}

function session(id: string, over: { blank?: boolean; running?: boolean } = {}): { id: SessionId; blank: boolean; running: boolean } {
  return { id: id as SessionId, blank: over.blank ?? false, running: over.running ?? false }
}

function bench(over: {
  current?: SessionId
  sessions?: { id: string; blank?: boolean; running?: boolean }[]
  workspaces?: { id: string; sessionIds: string[] }[]
  subagent?: boolean
} = {}): Bench {
  const sessions = (over.sessions ?? [session('s-old')]).map(s => session(s.id, s))
  const byId = Object.fromEntries(sessions.map(s => [s.id, s]))
  const list = {
    getSnapshot: () => ({ ids: sessions.map(s => s.id), byId, current: over.current ?? sessions[0]?.id }),
    subscribe: () => () => {},
  }
  const workspacesList = {
    getSnapshot: () => ({
      items: (over.workspaces ?? [{ id: 'ws-1', sessionIds: sessions.map(s => s.id) }])
        .map(w => ({ workspaceId: w.id, sessionIds: w.sessionIds as SessionId[] })),
    }),
  }
  const deps = {
    sessions: {
      list,
      subagentAddress: () => over.subagent === true ? ({ never: 'used' } as never) : undefined,
      binding: () => undefined,
    },
    workspaces: {
      list: workspacesList,
      archiveSession: vi.fn(async (id: SessionId) => { benchRef.archived.push(id) }),
      startSession: vi.fn((id?: unknown) => { benchRef.started.push(id as string) }),
    },
  } as unknown as NovoDeps
  const benchRef: Bench = { deps, archived: [], started: [], prompts: [] }
  return benchRef
}

const contextOf = (id: string): { sessionId: SessionId } => ({ sessionId: id as SessionId })

describe('/novo availability', () => {
  it('is offered for a non-blank, idle, workspace-listed session', async () => {
    const b = bench()
    const contribution = novoContribution(b.deps, t)
    expect(contribution.available(contextOf('s-old'))).toBe(true)
    const options = await contribution.ui.options(contextOf('s-old'), new AbortController().signal)
    expect(options.map(option => option.id)).toEqual(['clean', 'handoff'])
    // Both options gate the archive behind the shared confirmation.
    for (const option of options) expect(option.confirmation).toBeDefined()
  })

  it('is refused for a blank session, a running session, and an addressed subagent', () => {
    const blank = bench({ sessions: [{ id: 's-blank', blank: true }] })
    const running = bench({ sessions: [{ id: 's-run', running: true }] })
    const subagent = bench({ subagent: true })
    const contributionOf = (b: Bench) => novoContribution(b.deps, t)
    expect(contributionOf(blank).available(contextOf('s-blank'))).toBe(false)
    expect(contributionOf(running).available(contextOf('s-run'))).toBe(false)
    expect(contributionOf(subagent).available(contextOf('s-old'))).toBe(false)
  })
})

describe('/novo restart flow', () => {
  it('archives the current session and starts the next one in the SAME workspace', async () => {
    const b = bench({ workspaces: [{ id: 'ws-app', sessionIds: ['s-old'] }] })
    const contribution = novoContribution(b.deps, t)

    await contribution.ui.onSelect({ id: 'clean', label: 'clean' }, contextOf('s-old'))

    expect(b.archived).toEqual(['s-old' as SessionId])
    // The workspace id is captured BEFORE the archive removes the session from
    // it: startSession derives its target from the current session.
    expect(b.started).toEqual(['ws-app'])
  })

  it('does nothing for a session no workspace lists', async () => {
    const b = bench({ workspaces: [{ id: 'ws-other', sessionIds: ['s-else' as string] }] })
    const contribution = novoContribution(b.deps, t)

    await contribution.ui.onSelect({ id: 'clean', label: 'clean' }, contextOf('s-old'))

    expect(b.archived).toEqual([])
    expect(b.started).toEqual([])
  })

  it('ignores an option id it does not own', async () => {
    const b = bench()
    const contribution = novoContribution(b.deps, t)

    await contribution.ui.onSelect({ id: 'unrelated', label: 'unrelated' }, contextOf('s-old'))

    expect(b.archived).toEqual([])
    expect(b.started).toEqual([])
  })

  it('seeds the handoff into the session the restart lands on', async () => {
    const b = bench()
    let listState = { ids: ['s-old'], byId: { }, current: 's-old' }
    let listener: () => void = () => {}
    const prompts: string[] = []
    ;(b.deps as unknown as { sessions: unknown }).sessions = {
      list: {
        getSnapshot: () => listState,
        subscribe: (fn: () => void) => { listener = fn; return () => {} },
      },
      subagentAddress: () => undefined,
      binding: () => ({ session: { prompt: async (content: { type: string; text: string }[]) => { prompts.push(content[0]?.text ?? '') } } }),
    }
    const workspaces = (b.deps as unknown as { workspaces: { list: unknown; archiveSession: unknown; startSession: unknown } }).workspaces
    ;(workspaces.list as { getSnapshot: () => unknown }).getSnapshot = () => ({
      items: [{ workspaceId: 'ws-1', sessionIds: ['s-old' as SessionId] }],
    })
    const contribution = novoContribution(b.deps, t)

    await contribution.ui.onSelect({ id: 'handoff', label: 'handoff' }, contextOf('s-old'))
    // The list now lands on the fresh session the archive+start produced.
    listState = { ids: ['s-new'], byId: {}, current: 's-new' }
    listener()

    expect(prompts).toEqual([t('novo.seed')])
  })
})
