import { afterEach, describe, expect, it, vi } from 'vitest'
import { join, resolve } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { CallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentCapabilities, SubagentProvider, SubagentRun, SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { TOOL_ABORTED_BEFORE_DISPATCH } from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { WorkflowRunId, WorkflowEngine } from '@deepseek-ai/dsh-workflow'
import type { WorkflowResult, WorkflowRun, WorkflowStartRequest } from '@deepseek-ai/dsh-workflow'
import * as toolFabrica from '../src/index.ts'

const testToolSignal = new AbortController().signal

class StubEngine extends WorkflowEngine {
  requests: WorkflowStartRequest[] = []
  cancels: string[] = []
  disposed = 0
  settle!: (result: WorkflowResult) => void
  startError: Error | undefined
  onStart: (() => void) | undefined

  start(request: WorkflowStartRequest): WorkflowRun {
    if (this.startError !== undefined) throw this.startError
    this.requests.push(request)
    const result = new Promise<WorkflowResult>((resolve) => { this.settle = resolve })
    this.onStart?.()
    return {
      id: WorkflowRunId(`fabrica-${this.requests.length}`),
      meta: request.meta,
      result,
      cancel: (reason?: string) => {
        this.cancels.push(reason ?? 'cancelled')
        this.settle({
          value: null,
          stopReason: 'cancelled',
          ...reason === undefined ? {} : { error: reason },
          agentsStarted: 0,
        })
      },
      dispose: () => {
        this.disposed += 1
        return Promise.resolve()
      },
    }
  }
}

class StubProvider implements SubagentProvider {
  readonly name = 'fresh'
  readonly capabilities: SubagentCapabilities
  readonly inheritsParentContext: boolean

  constructor(options?: { outputSchema?: boolean; inheritsParentContext?: boolean }) {
    this.capabilities = {
      outputSchema: options?.outputSchema ?? true,
      depthLimit: true,
      toolFilter: true,
      persona: true,
    }
    this.inheritsParentContext = options?.inheritsParentContext ?? false
  }

  start(_request: SubagentStartRequest): Promise<SubagentRun> {
    return Promise.reject(new Error('StubProvider.start must not be reached behind StubEngine'))
  }
}

interface SetupOptions {
  config?: toolFabrica.Config
  provider?: StubProvider | false
}

async function setup(options?: SetupOptions) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(SubagentRuntime)
  const provider = options?.provider === false ? undefined : options?.provider ?? new StubProvider()
  if (provider !== undefined) ctx.subagents.registerProvider(provider)
  await ctx.plugin(StubEngine)
  const config: toolFabrica.Config = { subagentProvider: 'fresh' }
  if (options?.config?.subagentProvider !== undefined) config.subagentProvider = options.config.subagentProvider
  if (options?.config?.maxCycles !== undefined) config.maxCycles = options.config.maxCycles
  if (options?.config?.maxHandoffChars !== undefined) config.maxHandoffChars = options.config.maxHandoffChars
  if (options?.config?.maxResultChars !== undefined) config.maxResultChars = options.config.maxResultChars
  if (options?.config?.memoryFile !== undefined) config.memoryFile = options.config.memoryFile
  const fiber = await ctx.plugin(toolFabrica, config)
  const parent = { id: SessionId('caller'), options: {} } as unknown as Agent
  return { ctx, engine: ctx.workflowEngine as StubEngine, parent, fiber }
}

function execute(
  ctx: Context,
  args: unknown,
  extra?: { agent?: Agent; signal?: AbortSignal },
): Promise<ToolExecutionResult> {
  return ctx.tools.execute({
    signal: extra?.signal ?? testToolSignal,
    callId: CallId('fabrica-call'),
    name: 'fabrica',
    arguments: args,
    ...extra?.agent === undefined ? {} : { agent: extra.agent },
  })
}

const CONTINUE = {
  status: 'continue',
  summary: 'Executed the first plan step.',
  evidence: ['Focused tests pass.'],
  nextSteps: ['Execute the second plan step.'],
  humanReason: '',
  blocker: '',
}

const COMPLETE = {
  status: 'complete',
  summary: 'The directive is met and the final report is written.',
  evidence: ['FABRICA-RELATORIO.md exists.'],
  nextSteps: [],
  humanReason: '',
  blocker: '',
}

const NEEDS_HUMAN = {
  status: 'needs-human',
  summary: 'A critical point is ambiguous.',
  evidence: ['FABRICA-PLANO.md records the open step.'],
  nextSteps: [],
  humanReason: 'The directive is ambiguous about whether to delete the legacy table.',
  blocker: '',
}

const BLOCKED = {
  status: 'blocked',
  summary: 'No local work can progress.',
  evidence: ['The required remote service is unavailable.'],
  nextSteps: ['Retry after service recovery.'],
  humanReason: '',
  blocker: 'The required remote service is unavailable.',
}

async function settleCompleted(
  engine: StubEngine,
  pending: Promise<ToolExecutionResult>,
  value: unknown,
  agentsStarted = 1,
): Promise<ToolExecutionResult> {
  await vi.waitFor(() => { expect(engine.requests.length).toBeGreaterThan(0) })
  engine.settle({ value, stopReason: 'completed', agentsStarted })
  return pending
}

describe('dsh-tool-fabrica', () => {
  afterEach(() => { vi.unstubAllEnvs() })

  it('starts the fixed workflow through the configured fresh provider and renders completion', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxCycles: 9, maxHandoffChars: 9000 } })
    const pending = execute(ctx, { directive: '  Ship the greeting app.  ', maxCycles: 4 }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    expect(engine.requests[0]).toMatchObject({
      meta: { name: 'fabrica-loop' },
      args: { directive: 'Ship the greeting app.', maxCycles: 4, maxHandoffChars: 9000 },
      subagentProvider: 'fresh',
      maxTotalAgents: 4,
      parent,
    })
    expect(engine.requests[0]!.script).toContain("status: 'cycle-limited'")
    expect(engine.requests[0]!.script).toContain('FABRICA-PLANO.md')
    const result = await settleCompleted(engine, pending, {
      status: 'complete',
      cyclesStarted: 1,
      report: COMPLETE,
    })
    expect(result.isError).toBe(false)
    if (result.isError) throw new Error('expected Fabrica success')
    expect(result.value).toEqual({
      runId: 'fabrica-1',
      agentsStarted: 1,
      result: { status: 'complete', cyclesStarted: 1, report: COMPLETE },
    })
    expect((result.content[0] as { text: string }).text)
      .toContain('Factory loop reported completion after 1 cycle.')
    expect((result.content[0] as { text: string }).text).toContain('FABRICA-RELATORIO.md exists.')
    expect(engine.disposed).toBe(1)
  })

  it('renders needs-human, blocked, and cycle-limited terminal outcomes as bounded successful results', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxCycles: 2 } })
    const human = execute(ctx, { directive: 'Ship it.' }, { agent: parent })
    const humanResult = await settleCompleted(engine, human, {
      status: 'needs-human',
      cyclesStarted: 1,
      report: NEEDS_HUMAN,
    })
    expect((humanResult.content[0] as { text: string }).text)
      .toContain('Factory worker asked for human input after 1 cycle.')

    const blocked = execute(ctx, { directive: 'Ship it.' }, { agent: parent })
    const blockedResult = await settleCompleted(engine, blocked, {
      status: 'blocked',
      cyclesStarted: 2,
      report: BLOCKED,
    }, 2)
    expect((blockedResult.content[0] as { text: string }).text)
      .toContain('Factory worker reported a blocker after 2 cycles.')

    const limited = execute(ctx, { directive: 'Ship it.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(3) })
    const limitedResult = await settleCompleted(engine, limited, {
      status: 'cycle-limited',
      cyclesStarted: 2,
      report: CONTINUE,
    }, 2)
    expect((limitedResult.content[0] as { text: string }).text)
      .toContain('Factory loop reached its 2 cycles limit; the worker reported work remaining.')
  })

  it('bounds the complete parent result and labels worker-reported completion', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxResultChars: 160 } })
    const pending = execute(ctx, { directive: 'Ship it.' }, { agent: parent })
    const result = await settleCompleted(engine, pending, {
      status: 'complete',
      cyclesStarted: 1,
      report: { ...COMPLETE, evidence: ['x'.repeat(500)] },
    })
    const text = (result.content[0] as { text: string }).text
    expect(text).toHaveLength(160)
    expect(text).toContain('Factory loop reported completion after 1 cycle.')
    expect(text).toMatch(/… \[truncated\]$/)
  })

  it('honors a result limit shorter than the truncation marker', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxResultChars: 5 } })
    const result = await settleCompleted(engine, execute(ctx, { directive: 'Ship it.' }, { agent: parent }), {
      status: 'complete',
      cyclesStarted: 1,
      report: COMPLETE,
    })
    expect((result.content[0] as { text: string }).text).toBe('\n… [t')
  })

  it('reports an ordinary child failure with the failed cycle and last durable handoff', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxCycles: 2 } })
    const first = execute(ctx, { directive: 'Ship it.', maxCycles: 2 }, { agent: parent })
    const firstResult = await settleCompleted(engine, first, {
      status: 'cycle-failed',
      cyclesStarted: 1,
      lastReport: null,
    })
    expect(firstResult.isError).toBe(true)
    expect((firstResult.content[0] as { text: string }).text).toContain('Factory cycle 1 child failed')
    expect((firstResult.content[0] as { text: string }).text).toContain('No previous handoff was available.')

    const later = execute(ctx, { directive: 'Ship it.', maxCycles: 2 }, { agent: parent })
    const laterResult = await settleCompleted(engine, later, {
      status: 'cycle-failed',
      cyclesStarted: 2,
      lastReport: CONTINUE,
    })
    expect(laterResult.isError).toBe(true)
    expect((laterResult.content[0] as { text: string }).text).toContain('Factory cycle 2 child failed')
    expect((laterResult.content[0] as { text: string }).text).toContain('Executed the first plan step.')
  })

  it('maps workflow error and cancellation reasons to tool errors and always disposes', async () => {
    const { ctx, engine, parent } = await setup()
    const failed = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    engine.settle({ value: null, stopReason: 'error', error: 'child report malformed', agentsStarted: 1 })
    expect(((await failed).content[0] as { text: string }).text)
      .toContain('Fabrica workflow failed: child report malformed')

    const unknown = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(2) })
    engine.settle({ value: null, stopReason: 'error', agentsStarted: 0 })
    expect(((await unknown).content[0] as { text: string }).text).toContain('unknown error')

    const cancelled = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(3) })
    engine.settle({ value: null, stopReason: 'cancelled', error: 'user stopped', agentsStarted: 0 })
    expect(((await cancelled).content[0] as { text: string }).text).toContain('cancelled (user stopped)')

    const bare = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(4) })
    engine.settle({ value: null, stopReason: 'cancelled', agentsStarted: 0 })
    expect(((await bare).content[0] as { text: string }).text).toMatch(/cancelled$/)
    expect(engine.disposed).toBe(4)
  })

  it('bridges mid-flight cancellation and skips dispatch for an already-aborted parent signal', async () => {
    const { ctx, engine, parent } = await setup()
    const controller = new AbortController()
    const pending = execute(ctx, { directive: 'Work.' }, { agent: parent, signal: controller.signal })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    controller.abort()
    expect((await pending).isError).toBe(true)

    const already = new AbortController()
    already.abort()
    const skipped = await execute(ctx, { directive: 'Work.' }, { agent: parent, signal: already.signal })
    expect(skipped.error?.info?.code).toBe(TOOL_ABORTED_BEFORE_DISPATCH)
    expect(engine.requests).toHaveLength(1)
    expect(engine.cancels).toEqual(['parent step aborted'])
    expect(engine.disposed).toBe(1)
  })

  it('bridges cancellation that arrives while the workflow is starting', async () => {
    const { ctx, engine, parent } = await setup()
    const controller = new AbortController()
    engine.onStart = () => { controller.abort() }

    const result = await execute(ctx, { directive: 'Work.' }, { agent: parent, signal: controller.signal })

    expect(result.isError).toBe(true)
    expect(engine.requests[0]?.signal).toBe(controller.signal)
    expect(engine.cancels).toEqual(['parent step aborted'])
    expect(engine.disposed).toBe(1)
  })

  it('rejects absent authority, empty directives, bad cycle caps, and schema-invalid calls before start', async () => {
    const { ctx, engine, parent } = await setup({ config: { maxCycles: 3 } })
    expect((await execute(ctx, { directive: 'Work.' })).isError).toBe(true)
    expect((await execute(ctx, { directive: '   ' }, { agent: parent })).isError).toBe(true)
    for (const maxCycles of [0, 1.5, Number.NaN, 4]) {
      expect((await execute(ctx, { directive: 'Work.', maxCycles }, { agent: parent })).isError).toBe(true)
    }
    const missing = await execute(ctx, {}, { agent: parent })
    expect(missing.error?.info?.code).toBe('INVALID_ARGS')
    expect(engine.requests).toHaveLength(0)
  })

  it('rejects missing, unstructured, and parent-context-inheriting provider routes', async () => {
    const missing = await setup({ provider: false })
    expect(((await execute(missing.ctx, { directive: 'Work.' }, { agent: missing.parent })).content[0] as { text: string }).text)
      .toContain('is not registered')
    expect(missing.engine.requests).toHaveLength(0)

    const unstructured = await setup({ provider: new StubProvider({ outputSchema: false }) })
    expect(((await execute(unstructured.ctx, { directive: 'Work.' }, { agent: unstructured.parent })).content[0] as { text: string }).text)
      .toContain('does not support structured output')

    const inherited = await setup({ provider: new StubProvider({ inheritsParentContext: true }) })
    expect(((await execute(inherited.ctx, { directive: 'Work.' }, { agent: inherited.parent })).content[0] as { text: string }).text)
      .toContain('inherits parent context')
  })

  it('rejects invalid direct-apply config before touching injected services', () => {
    expect(() => { toolFabrica.apply(new Context(), { subagentProvider: ' ' }) }).toThrow('non-empty normalized')
    expect(() => { toolFabrica.apply(new Context(), { maxCycles: 0 }) }).toThrow('positive safe integer')
    expect(() => { toolFabrica.apply(new Context(), { maxHandoffChars: 1.5 }) }).toThrow('positive safe integer')
    expect(() => { toolFabrica.apply(new Context(), { maxResultChars: 0 }) }).toThrow('positive safe integer')
    expect(() => { toolFabrica.apply(new Context(), { memoryFile: 'relative/FABRICA-MEMORIA.md' }) }).toThrow('absolute normalized path')
    expect(() => { toolFabrica.apply(new Context(), { memoryFile: ' /tmp/FABRICA-MEMORIA.md ' }) }).toThrow('absolute normalized path')
  })

  it('resolves the default factory memory into the harness home and threads it through the fixed script', async () => {
    vi.stubEnv('DSH_HOME', '/tmp/dsh-fabrica-home')
    const { ctx, engine, parent } = await setup()
    const pending = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    const memoryPath = join(resolveDshHome(), 'FABRICA-MEMORIA.md')
    expect(engine.requests[0]).toMatchObject({
      args: { directive: 'Work.', memoryFile: memoryPath },
    })
    expect(engine.requests[0]!.script).toContain('cross-workspace factory memory lives outside the workspace at ')
    expect(engine.requests[0]!.script).toContain('args.memoryFile === \'\' ? [] :')
    expect(engine.requests[0]!.script).toContain('never delete existing lines')
    await settleCompleted(engine, pending, { status: 'complete', cyclesStarted: 1, report: COMPLETE })
  })

  it('honors an explicit absolute memory file and disables the memory with the empty string', async () => {
    const explicitMemory = resolve('loja-memoria.md')
    const { ctx, engine, parent } = await setup({ config: { memoryFile: explicitMemory } })
    const pending = execute(ctx, { directive: 'Work.' }, { agent: parent })
    await vi.waitFor(() => { expect(engine.requests).toHaveLength(1) })
    expect(engine.requests[0]).toMatchObject({
      args: { memoryFile: explicitMemory },
    })
    await settleCompleted(engine, pending, { status: 'complete', cyclesStarted: 1, report: COMPLETE })

    const disabled = await setup({ config: { memoryFile: '' } })
    const disabledPending = execute(disabled.ctx, { directive: 'Work.' }, { agent: disabled.parent })
    await vi.waitFor(() => { expect(disabled.engine.requests).toHaveLength(1) })
    expect(disabled.engine.requests[0]).toMatchObject({ args: { memoryFile: '' } })
    expect(disabled.engine.requests[0]!.script).toContain('args.memoryFile === \'\' ? [] :')
    await settleCompleted(disabled.engine, disabledPending, { status: 'complete', cyclesStarted: 1, report: COMPLETE })
  })

  it('turns malformed fixed-workflow terminal values and reports into errors', async () => {
    const cases: { value: unknown; message: string; config?: toolFabrica.Config }[] = [
      { value: null, message: 'malformed terminal result' },
      { value: { status: 'complete', cyclesStarted: 0, report: COMPLETE }, message: 'malformed terminal result' },
      { value: { status: 'complete', cyclesStarted: 3, report: COMPLETE }, message: 'malformed terminal result', config: { maxCycles: 2 } },
      { value: { status: 'mystery', cyclesStarted: 1, report: COMPLETE }, message: 'unknown terminal status' },
      { value: { status: 'cycle-limited', cyclesStarted: 1, report: CONTINUE }, message: 'before the cycle limit', config: { maxCycles: 2 } },
      { value: { status: 'complete', cyclesStarted: 1, report: null }, message: 'malformed cycle report' },
      { value: { status: 'complete', cyclesStarted: 1, report: COMPLETE, extra: true }, message: 'malformed terminal result' },
      { value: { status: 'needs-human', cyclesStarted: 1, report: NEEDS_HUMAN, extra: true }, message: 'malformed terminal result' },
      { value: { status: 'cycle-limited', cyclesStarted: 1, report: CONTINUE, extra: true }, message: 'malformed terminal result', config: { maxCycles: 1 } },
      { value: { status: 'complete', cyclesStarted: 1, report: { ...COMPLETE, status: 'continue' } }, message: 'malformed cycle report' },
      { value: { status: 'cycle-limited', cyclesStarted: 1, report: { ...CONTINUE, nextSteps: [] } }, message: 'invalid continuing report', config: { maxCycles: 1 } },
      { value: { status: 'cycle-limited', cyclesStarted: 1, report: { ...CONTINUE, humanReason: 'decide now' } }, message: 'invalid continuing report', config: { maxCycles: 1 } },
      { value: { status: 'complete', cyclesStarted: 1, report: { ...COMPLETE, evidence: [] } }, message: 'invalid completion report' },
      { value: { status: 'needs-human', cyclesStarted: 1, report: { ...NEEDS_HUMAN, humanReason: '' } }, message: 'invalid needs-human report' },
      { value: { status: 'needs-human', cyclesStarted: 1, report: { ...NEEDS_HUMAN, blocker: 'still stuck' } }, message: 'invalid needs-human report' },
      { value: { status: 'blocked', cyclesStarted: 1, report: { ...BLOCKED, humanReason: 'decide now' } }, message: 'invalid blocked report' },
      { value: { status: 'blocked', cyclesStarted: 1, report: { ...BLOCKED, blocker: '' } }, message: 'invalid blocked report' },
      { value: { status: 'complete', cyclesStarted: 1, report: { ...COMPLETE, summary: 'x'.repeat(500) } }, message: 'oversized handoff', config: { maxHandoffChars: 100 } },
      { value: { status: 'cycle-failed', cyclesStarted: 1 }, message: 'malformed terminal result' },
      { value: { status: 'cycle-failed', cyclesStarted: 1, lastReport: CONTINUE }, message: 'invalid first-cycle failure' },
      { value: { status: 'cycle-failed', cyclesStarted: 2, lastReport: null }, message: 'without its last handoff', config: { maxCycles: 2 } },
      { value: { status: 'cycle-failed', cyclesStarted: 2, lastReport: { ...CONTINUE, nextSteps: [] } }, message: 'invalid continuing report', config: { maxCycles: 2 } },
    ]
    for (const testCase of cases) {
      const { ctx, engine, parent } = await setup(
        testCase.config === undefined ? undefined : { config: testCase.config },
      )
      const result = await settleCompleted(
        engine,
        execute(ctx, { directive: 'Work.', ...testCase.config?.maxCycles === undefined ? {} : { maxCycles: testCase.config.maxCycles } }, { agent: parent }),
        testCase.value,
      )
      expect(result.isError).toBe(true)
      expect((result.content[0] as { text: string }).text).toContain(testCase.message)
    }
  })

  it('surfaces a synchronous engine start failure without inventing a run', async () => {
    const { ctx, engine, parent } = await setup()
    engine.startError = new Error('engine refused fixed script')
    const result = await execute(ctx, { directive: 'Work.' }, { agent: parent })
    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('engine refused fixed script')
    expect(engine.disposed).toBe(0)
  })

  it('registers scoped guidance and pure replay-safe generic presentation', async () => {
    const { ctx, fiber } = await setup()
    const section = (await ctx.systemPrompt.assemble()).sections.find(candidate => candidate.name === 'tool:fabrica')
    expect(section?.text).toContain('one-time final-goal directive')
    expect(section?.text).toContain('Completion is the worker report backed by FABRICA-RELATORIO.md, not independent evaluation')
    const tool = ctx.tools.get('fabrica')!
    expect(tool.description).toContain('FABRICA-RELATORIO.md')
    expect(tool.presentCall!({ directive: 'Ship it.' })).toEqual({
      card: 'generic',
      title: 'fabrica',
      rawInput: 'Ship it.',
    })
    expect(tool.presentResult!({ directive: 'Ship it.' }, { content: [], isError: false })).toEqual({ card: 'generic' })
    expect(tool.presentCall!({ nope: true })).toBeUndefined()
    await fiber.dispose()
    expect(ctx.tools.get('fabrica')).toBeUndefined()
    expect((await ctx.systemPrompt.assemble()).sections.some(candidate => candidate.name === 'tool:fabrica')).toBe(false)
  })

  it('has the namespace-plugin export shape', () => {
    expect('default' in toolFabrica).toBe(false)
    expect(toolFabrica.name).toBe('tool-fabrica')
    expect(toolFabrica.inject).toEqual(['tools', 'workflowEngine', 'subagents', 'systemPrompt'])
    const loader = Object.create(Loader.prototype) as Loader
    const unwrapped = loader.unwrapExports(toolFabrica) as Record<string, unknown>
    expect(unwrapped).toBe(toolFabrica)
    expect(typeof unwrapped.apply).toBe('function')
  })
})
