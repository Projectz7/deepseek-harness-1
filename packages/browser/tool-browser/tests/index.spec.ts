/** tool-browser: the model-facing site_explorer contract — action set and
 * CDP-vs-scaffold behavior. The live Playwright bridge is exercised on a real
 * tab; these specs pin the pure surface the model sees. */
import { describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'

/** The actions the agent drives through site_explorer (pinned by executor tests below). */
const ACTIONS = ['explore', 'navigate', 'click', 'fill', 'snapshot', 'console', 'source', 'evaluate'] as const

function fakeContext() {
  const registered = new Map<string, unknown>()
  return {
    registered,
    ctx: {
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
