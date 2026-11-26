import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createUserMessage, CallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import { STRUCTURED_OUTPUT_TOOL } from '@deepseek-ai/dsh-subagent-in-process-driver'
import * as spawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import WorkerThreadWorkflowEngine from '@deepseek-ai/dsh-workflow-worker-thread'
import { MockAdapter, maxTokensResponse, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as toolFabrica from '../src/index.ts'

type MockScript = ConstructorParameters<typeof MockAdapter>[0]
const testToolSignal = new AbortController().signal

/** Mount the shipped fabrica execution stack around one keyless model script. */
async function mountFabrica(script: MockScript, config: toolFabrica.Config) {
  const ctx = new Context()
  const adapter = new MockAdapter(script)
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(spawn, { providerName: 'spawn' })
  await ctx.plugin(WorkerThreadWorkflowEngine, {})
  await ctx.plugin(toolFabrica, config)
  ctx.llm.registerAdapter(['mock'], adapter)
  const parentHandle = await ctx.agents.create({
    sessionId: SessionId('fabrica-parent'),
    meta: { cwd: '/tmp/fabrica-shared-workspace' },
    agentOptions: { provider: 'mock', model: 'mock' },
  })
  return { ctx, adapter, parentHandle, parent: parentHandle.agent }
}

describe('dsh-tool-fabrica over the real spawn and worker-thread stack', () => {
  it('uses distinct empty-seed children, shared cwd, and only the prior bounded handoff', { timeout: 20_000 }, async () => {
    const firstReport = {
      status: 'continue',
      summary: 'CYCLE_ONE_HANDOFF',
      evidence: ['FABRICA-PLANO.md now lists the plan with step 1 checked.'],
      nextSteps: ['Write FABRICA-RELATORIO.md.'],
      humanReason: '',
      blocker: '',
    }
    const finalReport = {
      status: 'complete',
      summary: 'The directive is met.',
      evidence: ['FABRICA-RELATORIO.md exists at the workspace root.'],
      nextSteps: [],
      humanReason: '',
      blocker: '',
    }
    const ctx = new Context()
    const adapter = new MockAdapter([
      textResponse('PARENT_HISTORY_MARKER'),
      toolCallResponse('cycle-1', STRUCTURED_OUTPUT_TOOL, firstReport),
      toolCallResponse('cycle-2', STRUCTURED_OUTPUT_TOOL, finalReport),
    ])
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(spawn, { providerName: 'spawn' })
    await ctx.plugin(WorkerThreadWorkflowEngine, {})
    await ctx.plugin(toolFabrica, { maxCycles: 2 })
    ctx.llm.registerAdapter(['mock'], adapter)

    const parentHandle = await ctx.agents.create({
      sessionId: SessionId('fabrica-parent'),
      meta: { cwd: '/tmp/fabrica-shared-workspace' },
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    const parent = parentHandle.agent
    parent.followup(createUserMessage({ content: [{ type: 'text', text: 'PARENT_PROMPT_MARKER' }], source: { kind: 'user' } }))
    await parent.whenIdle()

    const children: Agent[] = []
    const phases: string[] = []
    ctx.on('workflow/phase', (_run, title) => { phases.push(title) })
    ctx.on('workflow/agent-start', (_run, child) => {
      const agent = ctx.agents.get(child.childId)
      expect(agent).toBeDefined()
      children.push(agent!)
    })
    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: CallId('fabrica-integration'),
      name: 'fabrica',
      arguments: { directive: 'Fix the pending TODO and conclude the run.', maxCycles: 2 },
      agent: parent,
    })

    expect(result.isError).toBe(false)
    expect((result.content[0] as { text: string }).text)
      .toContain('Factory loop reported completion after 2 cycles.')
    expect(phases).toEqual(['Factory cycles'])
    expect(children).toHaveLength(2)
    expect(new Set(children.map(child => child.id)).size).toBe(2)
    for (const child of children) {
      expect(child.session.header.cwd).toBe('/tmp/fabrica-shared-workspace')
      expect(child.session.header.parentSession).toBe(parent.session.header.id)
      expect(child.session.header.seedLength).toBeUndefined()
      expect(ctx.agents.get(child.id)).toBeUndefined()
    }

    expect(adapter.requests).toHaveLength(3)
    const firstChildRequest = JSON.stringify(adapter.requests[1]!.messages)
    const secondChildRequest = JSON.stringify(adapter.requests[2]!.messages)
    expect(firstChildRequest).not.toContain('PARENT_PROMPT_MARKER')
    expect(firstChildRequest).not.toContain('PARENT_HISTORY_MARKER')
    expect(firstChildRequest).not.toContain('CYCLE_ONE_HANDOFF')
    expect(secondChildRequest).not.toContain('PARENT_PROMPT_MARKER')
    expect(secondChildRequest).not.toContain('PARENT_HISTORY_MARKER')
    expect(secondChildRequest).toContain('CYCLE_ONE_HANDOFF')
    for (const request of [adapter.requests[1]!, adapter.requests[2]!]) {
      const childPrompt = JSON.stringify(request.messages)
      expect(childPrompt).toContain('Fix the pending TODO and conclude the run.')
      expect(childPrompt).toContain('FABRICA-PLANO.md')
      expect(childPrompt).toContain('Execute exactly ONE unfinished plan step')
      expect(childPrompt).toContain('three questions')
      expect(childPrompt).toContain('ambiguous at a critical decision point')
      expect(childPrompt).toContain('cross-workspace factory memory lives outside the workspace at')
      expect(childPrompt).toContain('FABRICA-MEMORIA.md')
    }

    await parentHandle.dispose()
  })

  it('reports the failed cycle and last good handoff when a child fails', { timeout: 20_000 }, async () => {
    const firstReport = {
      status: 'continue',
      summary: 'CYCLE_ONE_HANDOFF',
      evidence: ['FABRICA-PLANO.md now lists the plan with step 1 checked.'],
      nextSteps: ['Write FABRICA-RELATORIO.md.'],
      humanReason: '',
      blocker: '',
    }
    const { ctx, parent, parentHandle } = await mountFabrica([
      toolCallResponse('cycle-1', STRUCTURED_OUTPUT_TOOL, firstReport),
      maxTokensResponse('unfinished child output'),
    ], { maxCycles: 2 })
    const children: Agent[] = []
    ctx.on('workflow/agent-start', (_run, child) => {
      const agent = ctx.agents.get(child.childId)
      if (agent !== undefined) children.push(agent)
    })

    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: CallId('fabrica-child-failure'),
      name: 'fabrica',
      arguments: { directive: 'Fix the pending TODO and conclude the run.', maxCycles: 2 },
      agent: parent,
    })

    expect(result.isError).toBe(true)
    const text = (result.content[0] as { text: string }).text
    expect(text).toContain('Factory cycle 2 child failed before producing a structured report.')
    expect(text).toContain('Last successful handoff:')
    expect(text).toContain('CYCLE_ONE_HANDOFF')
    expect(children).toHaveLength(2)
    for (const child of children) expect(ctx.agents.get(child.id)).toBeUndefined()
    await parentHandle.dispose()
  })

  it.each([
    {
      name: 'needs-human',
      report: {
        status: 'needs-human',
        summary: 'A critical point is ambiguous.',
        evidence: ['FABRICA-PLANO.md records the open step.'],
        nextSteps: [],
        humanReason: 'The directive is ambiguous about whether to drop the legacy table.',
        blocker: '',
      },
      config: { maxCycles: 2 },
      expectedError: false,
      expectedText: 'Factory worker asked for human input after 1 cycle.',
    },
    {
      name: 'cycle-limited',
      report: {
        status: 'continue',
        summary: 'One plan step is complete.',
        evidence: ['The first focused test passes.'],
        nextSteps: ['Execute the remaining plan step.'],
        humanReason: '',
        blocker: '',
      },
      config: { maxCycles: 1 },
      expectedError: false,
      expectedText: 'Factory loop reached its 1 cycle limit; the worker reported work remaining.',
    },
    {
      name: 'unnormalized report',
      report: {
        status: 'continue',
        summary: ' padded summary ',
        evidence: ['A focused test passes.'],
        nextSteps: ['Continue implementation.'],
        humanReason: '',
        blocker: '',
      },
      config: { maxCycles: 1 },
      expectedError: true,
      expectedText: 'summary must be non-empty and normalized',
    },
    {
      name: 'invalid continuing report',
      report: {
        status: 'continue',
        summary: 'Work remains.',
        evidence: ['A focused test passes.'],
        nextSteps: [],
        humanReason: '',
        blocker: '',
      },
      config: { maxCycles: 1 },
      expectedError: true,
      expectedText: 'a continuing Factory report needs nextSteps with an empty humanReason and blocker',
    },
    {
      name: 'needs-human with any concrete reason',
      report: {
        status: 'needs-human',
        summary: 'The worker stopped at a decision it routes to the owner.',
        evidence: [],
        nextSteps: [],
        humanReason: 'ask the owner something routine',
        blocker: '',
      },
      config: { maxCycles: 1 },
      expectedError: false,
      expectedText: 'Factory worker asked for human input',
    },
    {
      name: 'oversized report',
      report: {
        status: 'continue',
        summary: 'x'.repeat(300),
        evidence: ['A focused test passes.'],
        nextSteps: ['Continue implementation.'],
        humanReason: '',
        blocker: '',
      },
      config: { maxCycles: 1, maxHandoffChars: 100 },
      expectedError: true,
      expectedText: 'Factory cycle report exceeds maxHandoffChars',
    },
  ])('enforces the fixed script for $name', async ({ report, config, expectedError, expectedText }) => {
    const { ctx, parent, parentHandle } = await mountFabrica([
      toolCallResponse('cycle-report', STRUCTURED_OUTPUT_TOOL, report),
    ], config)

    const result = await ctx.tools.execute({
      signal: testToolSignal,
      callId: CallId('fabrica-script-enforcement'),
      name: 'fabrica',
      arguments: { directive: 'Complete the scoped work.', maxCycles: config.maxCycles },
      agent: parent,
    })

    expect(result.isError).toBe(expectedError)
    expect((result.content[0] as { text: string }).text).toContain(expectedText)
    await parentHandle.dispose()
  })

  it('cancels the real worker and fresh child to quiescence', { timeout: 20_000 }, async () => {
    const { ctx, parent, parentHandle } = await mountFabrica(['hang'], { maxCycles: 2 })
    const children: Agent[] = []
    const outcomes: string[] = []
    let resolveChildStarted!: (child: Agent) => void
    const childStarted = new Promise<Agent>((resolve) => { resolveChildStarted = resolve })
    ctx.on('workflow/agent-start', (_run, child) => {
      const agent = ctx.agents.get(child.childId)
      if (agent !== undefined) {
        children.push(agent)
        resolveChildStarted(agent)
      }
    })
    ctx.on('workflow/agent-end', (_run, child) => { outcomes.push(child.outcome) })
    const controller = new AbortController()
    const pending = ctx.tools.execute({
      callId: CallId('fabrica-real-cancel'),
      name: 'fabrica',
      arguments: { directive: 'Keep working until cancelled.', maxCycles: 2 },
      agent: parent,
      signal: controller.signal,
    })
    await childStarted

    controller.abort()
    const result = await pending

    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain('Fabrica workflow was cancelled')
    expect(outcomes).toEqual(['cancelled'])
    expect(ctx.agents.get(children[0]!.id)).toBeUndefined()
    await parentHandle.dispose()
  })
})
