import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CallId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import type { AskUserQuestionRequest, UserQuestionProvider } from '@deepseek-ai/dsh-user-questions'
import DesktopControlService from '@deepseek-ai/dsh-desktop-control'
import type { DesktopControlDriver, DesktopControlDriverProvider } from '@deepseek-ai/dsh-desktop-control'
import * as ToolDesktopControl from '@deepseek-ai/dsh-tool-desktop-control'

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
    runMaintenance: job => job(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  ctx.agents.register(agent)
  return agent
}

class StubDriver implements DesktopControlDriver {
  readonly type = 'stub-desktop'
  readonly bounds = { width: 800, height: 600 }
  dispatchCount = 0
  rejectWith: { code: string } | undefined

  async dispatch() {
    this.dispatchCount += 1
    if (this.rejectWith !== undefined) throw this.rejectWith
    return { detail: 'stub ok', cursor: { x: 1, y: 2 } }
  }

  async close() {}
}

function stubProvider(): DesktopControlDriverProvider & { driver: StubDriver } {
  const driver = new StubDriver()
  return { type: 'stub-desktop', driver, async create() { return driver } }
}

type AnsweringProvider = UserQuestionProvider & { seen: AskUserQuestionRequest[] }

function answeringProvider(answer: string): AnsweringProvider {
  const seen: AskUserQuestionRequest[] = []
  return {
    seen,
    async ask(request) {
      seen.push(request)
      return { answers: [{ id: request.questions[0]?.id ?? 'missing', selected: [answer] }] }
    },
  }
}

async function mount(options: { config?: ToolDesktopControl.Config; provider?: AnsweringProvider } = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(UserQuestionService)
  const fiber = await ctx.plugin(DesktopControlService)
  const stub = stubProvider()
  ctx.desktopControl.registerDriver(stub)
  await ctx.plugin(ToolDesktopControl, options.config ?? {})
  if (options.provider !== undefined) ctx.userQuestions.registerProvider(options.provider)
  return { ctx, stub, agent: stubAgent(ctx, 'owner'), dispose: async () => { await fiber.dispose() } }
}

let callNumber = 0

function rawCall(ctx: Context, args: Record<string, unknown>, agent?: Agent) {
  return ctx.tools.execute({
    signal: new AbortController().signal,
    callId: CallId(`desktop-call-${++callNumber}`),
    name: 'desktop_control',
    arguments: args,
    ...agent !== undefined ? { agent } : {},
  })
}

async function call(ctx: Context, args: Record<string, unknown>, agent?: Agent): Promise<string> {
  const result = await rawCall(ctx, args, agent)
  expect(result).toMatchObject({ isError: false })
  return result.value as string
}

describe('desktop_control tool registration', () => {
  it('registers the tool unless disabled', async () => {
    const enabled = await mount()
    expect(enabled.ctx.tools.get('desktop_control')?.name).toBe('desktop_control')
    await enabled.dispose()
    const disabled = await mount({ config: { enabled: false } })
    expect(disabled.ctx.tools.get('desktop_control')).toBeUndefined()
  })
})

describe('desktop_control confirmation and dispatch', () => {
  it('asks the owner once per lease and rides the live lease afterwards', async () => {
    const provider = answeringProvider('Permitir')
    const { ctx, stub, agent, dispose } = await mount({ provider })
    const first = await call(ctx, { action: 'move', x: 10, y: 20 }, agent)
    expect(first).toContain('desktop: stub ok; cursor (1, 2)')
    expect(first).toContain('controle ativo (sessão desktop-1')
    expect(provider.seen).toHaveLength(1)
    expect(provider.seen[0]?.questions[0]?.id).toBe('desktop-lease')
    const second = await call(ctx, { action: 'cursor' }, agent)
    expect(second).toContain('desktop: stub ok')
    expect(provider.seen).toHaveLength(1)
    expect(stub.driver.dispatchCount).toBe(2)
    await dispose()
  })

  it('refuses when the owner answers anything other than Permitir', async () => {
    const provider = answeringProvider('Não permitir')
    const { ctx, agent, dispose } = await mount({ provider })
    const result = await call(ctx, { action: 'cursor' }, agent)
    expect(result).toContain('recusado')
    expect(result).toContain('não confirmou')
    expect(ctx.desktopControl.status(agent)).toBeUndefined()
    await dispose()
  })

  it('fails closed without a user-questions provider or without an owner agent', async () => {
    const { ctx, agent, dispose } = await mount()
    const noProvider = await call(ctx, { action: 'cursor' }, agent)
    expect(noProvider).toContain('não confirmou')
    const noOwner = await call(ctx, { action: 'cursor' })
    expect(noOwner).toContain('sem agente responsável')
    await dispose()
  })

  it('re-asks after the lease ends and maps driver failures to Portuguese', async () => {
    const provider = answeringProvider('Permitir')
    const { ctx, stub, agent, dispose } = await mount({ provider })
    await call(ctx, { action: 'cursor' }, agent)
    await ctx.desktopControl.release(agent)
    stub.driver.rejectWith = { code: 'EXPIRED_LEASE' }
    const expired = await call(ctx, { action: 'cursor' }, agent)
    expect(expired).toContain('expirou por inatividade')
    expect(provider.seen).toHaveLength(2)
    stub.driver.rejectWith = { code: 'UNEXPECTED' }
    const failure = await call(ctx, { action: 'cursor' }, agent)
    expect(failure).toContain('falha ao executar cursor')
    await dispose()
  })

  it('hands control back through the release action', async () => {
    const provider = answeringProvider('Permitir')
    const { ctx, agent, dispose } = await mount({ provider })
    const neverHeld = await call(ctx, { action: 'release' }, agent)
    expect(neverHeld).toContain('não havia controle ativo')
    await call(ctx, { action: 'cursor' }, agent)
    const released = await call(ctx, { action: 'release' }, agent)
    expect(released).toContain('controle devolvido ao dono')
    expect(ctx.desktopControl.status(agent)).toMatchObject({ endedReason: 'released' })
    const idle = await call(ctx, { action: 'release' }, agent)
    expect(idle).toContain('não havia controle ativo')
    await dispose()
  })

  it('rejects malformed actions with explicit Portuguese refusals', async () => {
    const provider = answeringProvider('Permitir')
    const { ctx, agent, dispose } = await mount({ provider })
    expect(await call(ctx, { action: 'move', x: 1 }, agent)).toContain('informe x e y para mover')
    expect(await call(ctx, { action: 'click', x: 1 }, agent)).toContain('informe x e y juntos')
    expect(await call(ctx, { action: 'scroll', deltaY: 0 }, agent)).toContain('deltaY diferente de zero')
    expect(await call(ctx, { action: 'type', text: '' }, agent)).toContain('informe text para digitar')
    expect(await call(ctx, { action: 'key' }, agent)).toContain('informe combo de teclas')
    const middle = await rawCall(ctx, { action: 'click', button: 'middle' }, agent)
    expect(middle).toMatchObject({ isError: true })
    const hover = await rawCall(ctx, { action: 'hover' }, agent)
    expect(hover).toMatchObject({ isError: true })
    expect(provider.seen).toHaveLength(0)
    await dispose()
  })
})
