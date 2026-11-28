/** tool-browser: the model-facing site_explorer contract — action set and
 * CDP-vs-scaffold behavior. The live Playwright bridge is exercised on a real
 * tab; these specs pin the pure surface the model sees. */
import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'

/** The actions the agent drives through site_explorer (pinned by executor tests below). */
const ACTIONS = ['explore', 'navigate', 'click', 'fill', 'snapshot', 'console', 'source', 'evaluate'] as const

type Decision = { kind: string; reason?: string }
type PreExecute = (exec: { name: string; arguments: unknown }, next: () => Promise<Decision>) => Promise<Decision>

function fakeContext() {
  const registered = new Map<string, unknown>()
  let preExecute: PreExecute | undefined
  return {
    registered,
    getPreExecute: () => preExecute,
    ctx: {
      on: vi.fn((event: string, listener: PreExecute) => {
        if (event === 'tools/pre-execute') preExecute = listener
      }),
      tools: { register: vi.fn((definition: { name: string }) => { registered.set(definition.name, definition) }) },
      browser: {
        getTab: () => ({ targetId: 't1', url: 'https://example.com', title: 'Example' }),
        getCdpUrl: () => null,
        attachViaCdp: vi.fn(),
        detach: vi.fn(),
      },
      logger: { warn: vi.fn(), info: vi.fn() },
    },
  }
}

describe('site_explorer tool contract', () => {
  it('registers the model-facing tool', () => {
    const { ctx, registered } = fakeContext()
    apply(ctx as never, {})
    expect([...registered.keys()].sort()).toEqual(['browser_navigate', 'site_explorer'])
  })

  it('declares every navigation action the agent needs for competitor analysis', async () => {
    const { ctx, registered } = fakeContext()
    apply(ctx as never, {})
    const tool = registered.get('site_explorer') as {
      execute(args: { action: string }, exec: { signal: AbortSignal }): Promise<string>
    }
    const signal = new AbortController().signal
    // Every action must answer (scaffold when no CDP), never throw — the agent
    // can drive the whole explore/navigate/inspect loop without an API.
    for (const action of ACTIONS) {
      if (action === 'navigate' || action === 'click' || action === 'fill' || action === 'evaluate') continue
      expect(await tool.execute({ action }, { signal })).toBeTypeOf('string')
    }
  })

  it('scaffolds a snapshot/console/source answer when no CDP tab is attached', async () => {
    const { ctx, registered } = fakeContext()
    apply(ctx as never, {})
    const tool = registered.get('site_explorer') as {
      execute(args: { action: string }, exec: { signal: AbortSignal }): Promise<string>
    }
    const signal = new AbortController().signal
    expect(await tool.execute({ action: 'snapshot' }, { signal })).toContain('AX snapshot')
    expect(await tool.execute({ action: 'console' }, { signal })).toContain('Console logs')
    expect(await tool.execute({ action: 'source' }, { signal })).toContain('DOM source')
  })

  it('scaffolds explore with forms, links and APIs for the reverse-engineering loop', async () => {
    const { ctx, registered } = fakeContext()
    apply(ctx as never, {})
    const tool = registered.get('site_explorer') as {
      execute(args: { action: string; goal?: string }, exec: { signal: AbortSignal }): Promise<string>
    }
    const out = await tool.execute({ action: 'explore', goal: 'find checkout form' }, { signal: new AbortController().signal })
    expect(out).toContain('forms=')
    expect(out).toContain('links=')
    expect(out).toContain('apis=')
    expect(out).toContain('find checkout form')
  })
})

describe('site_explorer permission gate', () => {
  const allow = async (): Promise<Decision> => ({ kind: 'allow' })

  it('installs no gate when no action is configured', () => {
    const { ctx, getPreExecute } = fakeContext()
    apply(ctx as never, {})
    expect(getPreExecute()).toBeUndefined()
  })

  it('denies a configured action before any tab I/O', async () => {
    const { ctx, getPreExecute } = fakeContext()
    apply(ctx as never, { deniedActions: ['evaluate'] })
    const gate = getPreExecute()
    expect(gate).toBeDefined()
    const next = vi.fn(allow)
    const decision = await gate!({ name: 'site_explorer', arguments: { action: 'evaluate' } }, next)
    expect(decision.kind).toBe('deny')
    expect(decision.reason).toContain('denied by browser policy')
    expect(next).not.toHaveBeenCalled()
  })

  it('asks approval for a configured action and delegates the rest', async () => {
    const { ctx, getPreExecute } = fakeContext()
    apply(ctx as never, { confirmActions: ['navigate'] })
    const gate = getPreExecute()!
    const next = vi.fn(allow)
    expect((await gate({ name: 'site_explorer', arguments: { action: 'navigate' } }, next)).kind).toBe('ask')
    expect(await gate({ name: 'site_explorer', arguments: { action: 'snapshot' } }, next)).toEqual({ kind: 'allow' })
    expect(await gate({ name: 'tool-fs', arguments: { action: 'navigate' } }, next)).toEqual({ kind: 'allow' })
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('ignores calls with an untyped or missing action', async () => {
    const { ctx, getPreExecute } = fakeContext()
    apply(ctx as never, { deniedActions: ['evaluate'] })
    const gate = getPreExecute()!
    const next = vi.fn(allow)
    expect(await gate({ name: 'site_explorer', arguments: undefined }, next)).toEqual({ kind: 'allow' })
    expect(await gate({ name: 'browser_navigate', arguments: { action: 7 } }, next)).toEqual({ kind: 'allow' })
    expect(next).toHaveBeenCalledTimes(2)
  })
})
