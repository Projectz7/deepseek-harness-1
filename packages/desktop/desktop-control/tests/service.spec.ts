import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import DesktopControlService, { DEFAULT_IDLE_RELEASE_MS, DesktopControlError, DesktopLeaseId } from '@deepseek-ai/dsh-desktop-control'
import type { DesktopControlAction, DesktopControlDriver, DesktopControlDriverProvider, DesktopLeaseIdValue } from '@deepseek-ai/dsh-desktop-control'

const agentScopeDisposers = new WeakMap<Agent, () => Promise<void>>()
const serviceDisposers = new WeakMap<Context, () => Promise<void>>()

function stubAgent(ctx: Context, rawId: string): Agent {
  const id = SessionId(rawId)
  const scopeFiber = ctx.plugin(() => {})
  const session = Session.create(id)
  const agent: Agent = {
    id,
    options: {},
    session,
    inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle',
    ctx: scopeFiber.ctx,
    send: () => {},
    followup: () => {},
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel() {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  agentScopeDisposers.set(agent, async () => { await scopeFiber.dispose() })
  return agent
}

async function disposeAgentScope(agent: Agent): Promise<void> {
  const dispose = agentScopeDisposers.get(agent)
  if (dispose === undefined) throw new Error('missing agent scope')
  await dispose()
}

class StubDriver implements DesktopControlDriver {
  readonly type: string
  readonly bounds = { width: 1920, height: 1080 }
  readonly actions: { action: unknown; signal: AbortSignal | undefined }[] = []
  closed: string[] = []
  rejectDispatch: unknown
  rejectClose = false
  closeGate: PromiseWithResolvers<undefined> | undefined

  constructor(type: string) {
    this.type = type
  }

  async dispatch(action: DesktopControlAction, signal?: AbortSignal) {
    this.actions.push({ action, signal })
    if (this.rejectDispatch !== undefined) throw this.rejectDispatch
    return { detail: `did ${action.kind}`, cursor: { x: 10, y: 20 } }
  }

  async close(reason: string) {
    if (this.closeGate !== undefined) await this.closeGate.promise
    this.closed.push(reason)
    if (this.rejectClose) throw new Error('driver close failed')
  }
}

function driverProvider(type: string) {
  const driver = new StubDriver(type)
  const provider: DesktopControlDriverProvider = { type, create: async () => driver }
  return { provider, driver }
}

async function harness() {
  const ctx = new Context()
  await ctx.plugin(AgentRegistry)
  const fiber = await ctx.plugin(DesktopControlService)
  serviceDisposers.set(ctx, async () => { await fiber.dispose() })
  return ctx
}

async function disposeService(ctx: Context): Promise<void> {
  const dispose = serviceDisposers.get(ctx)
  if (dispose === undefined) throw new Error('missing desktop-control service fiber')
  await dispose()
}

afterEach(() => {
  vi.useRealTimers()
})

describe('DesktopControlService driver registry', () => {
  it('preserves the lease id brand and disposes exact driver contributions', async () => {
    expectTypeOf(DesktopLeaseId('desktop-1')).toEqualTypeOf<DesktopLeaseIdValue>()
    const ctx = await harness()
    const first = driverProvider('stub')
    const dispose = ctx.desktopControl.registerDriver(first.provider)
    expect(ctx.desktopControl.listDrivers()).toEqual(['stub'])
    expect(() => ctx.desktopControl.registerDriver(driverProvider('stub').provider)).toThrow(DesktopControlError)
    const internal = ctx.desktopControl as unknown as { providers: Map<string, DesktopControlDriverProvider> }
    internal.providers.set('stub', driverProvider('replacement').provider)
    dispose()
    expect(ctx.desktopControl.listDrivers()).toEqual(['stub'])
    internal.providers.clear()
    await disposeService(ctx)
  })

  it('rejects empty driver types', async () => {
    const ctx = await harness()
    expect(() => ctx.desktopControl.registerDriver(driverProvider('').provider)).toThrow('must be non-empty')
    await disposeService(ctx)
  })
})

describe('DesktopControlService lease lifecycle', () => {
  it('acquires only for live owners and fences one lease per owner', async () => {
    const ctx = await harness()
    const owner = stubAgent(ctx, 'owner')
    await expect(ctx.desktopControl.acquire(owner)).rejects.toMatchObject({ code: 'OWNER_NOT_LIVE' })
    ctx.agents.register(owner)
    await expect(ctx.desktopControl.acquire(owner)).rejects.toMatchObject({ code: 'NO_DRIVER' })
    const stub = driverProvider('stub')
    const win = driverProvider('win-send-input')
    ctx.desktopControl.registerDriver(stub.provider)
    ctx.desktopControl.registerDriver(win.provider)
    await expect(ctx.desktopControl.acquire(owner, { driver: 'missing' })).rejects.toMatchObject({ code: 'NO_DRIVER' })
    await expect(ctx.desktopControl.acquire(owner, { idleReleaseMs: 0 })).rejects.toThrow('idleReleaseMs')
    await expect(ctx.desktopControl.acquire(owner, { idleReleaseMs: 1.5 })).rejects.toThrow('idleReleaseMs')
    const lease = await ctx.desktopControl.acquire(owner)
    expect(lease).toMatchObject({ leaseId: 'desktop-1', actionCount: 0 })
    expect(lease.lastActivityAt).toBeGreaterThanOrEqual(lease.acquiredAt)
    await expect(ctx.desktopControl.acquire(owner)).rejects.toMatchObject({ code: 'LEASE_EXISTS' })
    await ctx.desktopControl.release(owner)
    const renewed = await ctx.desktopControl.acquire(owner, { driver: 'win-send-input' })
    expect(renewed).toMatchObject({ leaseId: 'desktop-2' })
    await disposeService(ctx)
    expect(win.driver.closed).toHaveLength(1)
  })

  it('defaults the idle window to the documented three minutes', async () => {
    expect(DEFAULT_IDLE_RELEASE_MS).toBe(180_000)
  })

  it('dispatches only under the exact owner lease and counts activity', async () => {
    const ctx = await harness()
    const stub = driverProvider('stub')
    ctx.desktopControl.registerDriver(stub.provider)
    const owner = stubAgent(ctx, 'owner')
    const foreign = stubAgent(ctx, 'foreign')
    ctx.agents.register(owner)
    ctx.agents.register(foreign)
    await expect(ctx.desktopControl.dispatch(foreign, { kind: 'move', x: 1, y: 2 })).rejects.toMatchObject({ code: 'NO_LEASE' })
    await ctx.desktopControl.acquire(owner)
    const signal = new AbortController().signal
    const result = await ctx.desktopControl.dispatch(owner, { kind: 'move', x: 1, y: 2 }, signal)
    expect(result).toEqual({ detail: 'did move', cursor: { x: 10, y: 20 } })
    expect(stub.driver.actions).toEqual([{ action: { kind: 'move', x: 1, y: 2 }, signal }])
    const status = ctx.desktopControl.status(owner)
    expect(status).toMatchObject({ actionCount: 1 })
    expect(status?.lastActivityAt).toBeGreaterThanOrEqual(status?.acquiredAt ?? 0)
    const aborted = new AbortController()
    const abortReason = new Error('dispatch aborted')
    aborted.abort(abortReason)
    await expect(ctx.desktopControl.dispatch(owner, { kind: 'cursor' }, aborted.signal)).rejects.toBe(abortReason)
    const failure = new Error('driver rejected')
    stub.driver.rejectDispatch = failure
    await expect(ctx.desktopControl.dispatch(owner, { kind: 'cursor' })).rejects.toBe(failure)
    await disposeService(ctx)
  })

  it('auto-releases after inactivity and demands a fresh confirmed lease', async () => {
    const ctx = await harness()
    const stub = driverProvider('stub')
    ctx.desktopControl.registerDriver(stub.provider)
    const owner = stubAgent(ctx, 'owner')
    ctx.agents.register(owner)
    await ctx.desktopControl.acquire(owner, { idleReleaseMs: 100 })
    vi.useFakeTimers()
    await ctx.desktopControl.dispatch(owner, { kind: 'move', x: 5, y: 5 })
    vi.advanceTimersByTime(99)
    expect(ctx.desktopControl.status(owner)?.endedReason).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect(ctx.desktopControl.status(owner)).toMatchObject({ endedReason: 'inactivity' })
    await expect(ctx.desktopControl.dispatch(owner, { kind: 'cursor' })).rejects.toMatchObject({ code: 'EXPIRED_LEASE' })
    await expect(ctx.desktopControl.release(owner)).resolves.toBeUndefined()
    vi.useRealTimers()
    const lease = await ctx.desktopControl.acquire(owner, { idleReleaseMs: 100 })
    expect(lease.leaseId).not.toBe('desktop-1')
    await disposeService(ctx)
  })

  it('self-terminates the lease when the owner disposes', async () => {
    const ctx = await harness()
    const stub = driverProvider('stub')
    ctx.desktopControl.registerDriver(stub.provider)
    const owner = stubAgent(ctx, 'owner')
    ctx.agents.register(owner)
    await ctx.desktopControl.acquire(owner)
    await disposeAgentScope(owner)
    expect(ctx.desktopControl.status(owner)).toMatchObject({ endedReason: 'owner-disposed' })
    expect(stub.driver.closed).toEqual([expect.stringContaining('owner-disposed')])
    await disposeService(ctx)
  })

  it('reuses one teardown for concurrent releases and tolerates driver close failures', async () => {
    const ctx = await harness()
    const stub = driverProvider('stub')
    ctx.desktopControl.registerDriver(stub.provider)
    const owner = stubAgent(ctx, 'owner')
    ctx.agents.register(owner)
    await ctx.desktopControl.acquire(owner)
    stub.driver.closeGate = Promise.withResolvers<undefined>()
    const first = ctx.desktopControl.release(owner)
    const second = ctx.desktopControl.release(owner)
    stub.driver.closeGate.resolve(undefined)
    await Promise.all([first, second])
    expect(stub.driver.closed).toHaveLength(1)
    const failure = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    await ctx.desktopControl.acquire(owner)
    stub.driver.rejectClose = true
    await ctx.desktopControl.release(owner)
    expect(failure).toHaveBeenCalledTimes(1)
    expect(failure.mock.calls[0]?.[0]).toContain('desktop driver close failed')
    failure.mockRestore()
    await disposeService(ctx)
  })

  it('refuses new work while disposing and ends live leases at service disposal', async () => {
    const ctx = await harness()
    const stub = driverProvider('stub')
    ctx.desktopControl.registerDriver(stub.provider)
    const owner = stubAgent(ctx, 'owner')
    ctx.agents.register(owner)
    await ctx.desktopControl.acquire(owner)
    stub.driver.closeGate = Promise.withResolvers<undefined>()
    const service = ctx.desktopControl
    const dispose = disposeService(ctx)
    await vi.waitFor(() => {
      expect(service.status(owner)).toMatchObject({ endedReason: 'service-disposed' })
    })
    await expect(service.acquire(owner)).rejects.toMatchObject({ code: 'SERVICE_DISPOSING' })
    await expect(service.dispatch(owner, { kind: 'cursor' })).rejects.toMatchObject({ code: 'SERVICE_DISPOSING' })
    stub.driver.closeGate.resolve(undefined)
    await dispose
    expect(stub.driver.closed).toHaveLength(1)
  })
})
