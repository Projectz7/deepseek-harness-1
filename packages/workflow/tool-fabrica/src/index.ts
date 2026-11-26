/**
 * Model-facing foreground factory loop over the workflow and subagent seams. A
 * fixed script starts one fresh structured-output child per cycle; the cycle
 * workers carry the owner's immutable directive toward done through the
 * FABRICA-PLANO/ESTADO/RELATORIO files in the workspace root.
 * @module @deepseek-ai/dsh-tool-fabrica
 */

import { isAbsolute, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { JsonValue } from '@deepseek-ai/dsh-session'
import type { SubagentProvider } from '@deepseek-ai/dsh-subagent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolCallView, ToolResultView } from '@deepseek-ai/dsh-tools'
import type { WorkflowResult, WorkflowRun } from '@deepseek-ai/dsh-workflow'
// Declaration merge only: makes ctx.systemPrompt visible for section registration.
import type {} from '@deepseek-ai/dsh-system-prompt'

export const name = 'tool-fabrica'
export const inject = ['tools', 'workflowEngine', 'subagents', 'systemPrompt']

/** Deployment policy for the fixed factory workflow. */
export interface Config {
  /** Fresh structured-output provider used for every cycle (default `spawn`). */
  subagentProvider?: string
  /** Default and deployment ceiling for one call's cycle count (default 64). */
  maxCycles?: number
  /** Maximum serialized characters in one structured handoff (default 16384). */
  maxHandoffChars?: number
  /** Maximum characters in a successful parent-facing terminal text (default 16384). */
  maxResultChars?: number
  /**
   * Cross-workspace memory file every worker reads and appends durable lessons
   * to. `''` disables it; an unset value resolves to `FABRICA-MEMORIA.md`
   * inside the harness home; an explicit value must be absolute.
   */
  memoryFile?: string
}

/** Schemastery configuration for the fabrica tool. */
export const Config: z<Config> = z.object({
  subagentProvider: z.string().default('spawn'),
  maxCycles: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(64),
  maxHandoffChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(16_384),
  maxResultChars: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER).default(16_384),
  memoryFile: z.string(),
})

interface ResolvedConfig {
  readonly subagentProvider: string
  readonly maxCycles: number
  readonly maxHandoffChars: number
  readonly maxResultChars: number
  readonly memoryFile: string
}

type FabricaCycleStatus = 'continue' | 'complete' | 'needs-human' | 'blocked'

interface FabricaCycleReport {
  readonly status: FabricaCycleStatus
  readonly summary: string
  readonly evidence: string[]
  readonly nextSteps: string[]
  readonly humanReason: string
  readonly blocker: string
}

type FabricaRunStatus = 'complete' | 'needs-human' | 'blocked' | 'cycle-limited'

interface FabricaRunResult {
  readonly status: FabricaRunStatus
  readonly cyclesStarted: number
  readonly report: FabricaCycleReport
}

interface FabricaCycleFailure {
  readonly status: 'cycle-failed'
  readonly cyclesStarted: number
  readonly lastReport?: FabricaCycleReport
}

type FabricaTerminalResult = FabricaRunResult | FabricaCycleFailure

interface FabricaCallArgs {
  directive: string
  maxCycles?: number
}

const FABRICA_META = {
  name: 'fabrica-loop',
  description: 'Cycle one directive toward done with a fresh worker and persisted plan, state, and report files.',
  phases: [{ title: 'Factory cycles', detail: 'One fresh worker per cycle over the persisted factory files.' }],
}

/**
 * Fixed, deployment-owned orchestration. The model supplies data only; it
 * cannot alter the loop, provider route, schema, or handoff validation.
 */
const FABRICA_SCRIPT = String.raw`
const reportSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['continue', 'complete', 'needs-human', 'blocked'] },
    summary: { type: 'string' },
    evidence: { type: 'array', items: { type: 'string' } },
    nextSteps: { type: 'array', items: { type: 'string' } },
    humanReason: { type: 'string' },
    blocker: { type: 'string' },
  },
  required: ['status', 'summary', 'evidence', 'nextSteps', 'humanReason', 'blocker'],
  additionalProperties: false,
}

function normalizedText(value) {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

function normalizedList(value) {
  return Array.isArray(value) && value.every(normalizedText)
}

function validateReport(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('Factory child returned no structured cycle report')
  }
  if (!normalizedText(report.summary)) {
    throw new Error('Factory cycle report summary must be non-empty and normalized')
  }
  if (!normalizedList(report.evidence) || !normalizedList(report.nextSteps)) {
    throw new Error('Factory cycle report evidence and nextSteps must contain only non-empty normalized strings')
  }
  if (typeof report.humanReason !== 'string' || report.humanReason !== report.humanReason.trim()) {
    throw new Error('Factory cycle report humanReason must be a normalized string')
  }
  if (typeof report.blocker !== 'string' || report.blocker !== report.blocker.trim()) {
    throw new Error('Factory cycle report blocker must be a normalized string')
  }
  switch (report.status) {
    case 'continue':
      if (report.nextSteps.length === 0 || report.humanReason !== '' || report.blocker !== '') {
        throw new Error('a continuing Factory report needs nextSteps with an empty humanReason and blocker')
      }
      break
    case 'complete':
      if (report.evidence.length === 0 || report.nextSteps.length !== 0 || report.humanReason !== '' || report.blocker !== '') {
        throw new Error('a complete Factory report needs evidence, no nextSteps, and an empty humanReason and blocker')
      }
      break
    case 'needs-human':
      if (!normalizedText(report.humanReason) || report.blocker !== '') {
        throw new Error('a needs-human Factory report needs a concrete humanReason and an empty blocker')
      }
      break
    case 'blocked':
      if (!normalizedText(report.blocker) || report.humanReason !== '') {
        throw new Error('a blocked Factory report needs a concrete blocker and an empty humanReason')
      }
      break
    default:
      throw new Error('Factory cycle report status is invalid')
  }
  const serialized = JSON.stringify(report)
  if (serialized.length > args.maxHandoffChars) {
    throw new Error('Factory cycle report exceeds maxHandoffChars (' + serialized.length + ' > ' + args.maxHandoffChars + ')')
  }
  return report
}

let previous
phase('Factory cycles')
for (let cycle = 1; cycle <= args.maxCycles; cycle += 1) {
  const prior = previous === undefined ? '(none — this is the first cycle)' : JSON.stringify(previous)
  const prompt = [
    'You are one fresh factory worker in a foreground loop. You receive no parent conversation and no prior worker session. Do not call the fabrica tool: this cycle already is its worker.',
    'Immutable owner directive:\n' + args.directive,
    'Factory cycle: ' + cycle + ' of ' + args.maxCycles + '.',
    'The workspace root holds the protocol state and is the directive\'s long-term memory; write its files in Brazilian Portuguese. FABRICA-PLANO.md carries the numbered deductive plan, one step per line with [ ] or [x] status. FABRICA-ESTADO.md carries what remains so a new session resumes alone. FABRICA-RELATORIO.md carries the final report and exists only once the directive is fully met.',
    ...(args.memoryFile === '' ? [] : ['A cross-workspace factory memory lives outside the workspace at ' + args.memoryFile + ': read it before planning and let its lessons inform your step; at the end of a cycle that produced a durable lesson (an owner preference, an architecture decision, what worked or failed), append one dated line in Brazilian Portuguese and never delete existing lines. It is memory, not protocol state: it never replaces the plan, state, or report files.']),
    'One cycle, in order: 1. Read FABRICA-PLANO.md and FABRICA-ESTADO.md; when no plan exists, first assess the target state (code, PLAN/TODO, tests, issues) and write the deductive plan. 2. Execute exactly ONE unfinished plan step, never a batch. 3. Verify what the step touched: typecheck, lint, focused tests, build when applicable. 4. Mark the step [x] in FABRICA-PLANO.md and update FABRICA-ESTADO.md. 5. Self-assess with three questions and let them decide the report: is it running well; does the directive cover a fix or improvement still missing; does the directive ask for an implementation that does not exist yet. 6. When every answer says the directive is met, write FABRICA-RELATORIO.md (what was done, which checks pass, what stayed unfinished and why, and suggestions exceeding the directive).',
    'Never ask the owner inside a cycle. Return status needs-human only with a concrete humanReason naming exactly one of three cases: the directive is ambiguous at a critical decision point, an architecture decision would change the objective, or the step needs a destructive action outside this workspace. Anything else executes.',
    'Previous structured handoff:\n' + prior,
    'Return one report with exact normalized strings. Use status continue with at least one nextSteps entry while plan steps remain; complete only with concrete evidence and FABRICA-RELATORIO.md written; needs-human only for one of the three cases; blocked only when no meaningful progress is possible without human input or an external-state change. humanReason and blocker must be empty unless their status uses them.',
  ].join('\n\n')
  const rawReport = await agent(prompt, {
    label: 'Factory cycle ' + cycle,
    phase: 'Factory cycles',
    schema: reportSchema,
  })
  if (rawReport === null) {
    return { status: 'cycle-failed', cyclesStarted: cycle, lastReport: previous ?? null }
  }
  const report = validateReport(rawReport)
  if (report.status === 'complete') return { status: 'complete', cyclesStarted: cycle, report }
  if (report.status === 'needs-human') return { status: 'needs-human', cyclesStarted: cycle, report }
  if (report.status === 'blocked') return { status: 'blocked', cyclesStarted: cycle, report }
  previous = report
}
return { status: 'cycle-limited', cyclesStarted: args.maxCycles, report: previous }
`

const DESCRIPTION = 'Run a foreground factory loop toward one final-goal directive. '
  + 'Use when the direct human gives a one-time directive for the workspace and expects autonomous '
  + 'cycles to done, without per-step interaction. Each cycle opens a fresh worker with no parent '
  + 'conversation or prior worker session; the worker maintains FABRICA-PLANO.md, FABRICA-ESTADO.md, and '
  + 'FABRICA-RELATORIO.md at the workspace root, executes exactly one plan step, and verifies it before '
  + 'reporting. A worker asks for human input only for an ambiguous directive at a critical point, an '
  + 'architecture decision that changes the objective, or a destructive action outside the workspace. The '
  + 'call returns when a worker reports completion, needs human input, or hits a concrete blocker, or at '
  + 'the cycle limit.'

/** Validate defaults even when a caller invokes apply() without Loader normalization. */
function resolveConfig(config: Config): ResolvedConfig {
  const subagentProvider = config.subagentProvider ?? 'spawn'
  const maxCycles = config.maxCycles ?? 64
  const maxHandoffChars = config.maxHandoffChars ?? 16_384
  const maxResultChars = config.maxResultChars ?? 16_384
  const memoryFile = resolveMemoryFile(config.memoryFile)
  if (subagentProvider.length === 0 || subagentProvider !== subagentProvider.trim()) {
    throw new TypeError('subagentProvider must be a non-empty normalized string')
  }
  if (!Number.isSafeInteger(maxCycles) || maxCycles < 1) {
    throw new TypeError('maxCycles must be a positive safe integer')
  }
  if (!Number.isSafeInteger(maxHandoffChars) || maxHandoffChars < 1) {
    throw new TypeError('maxHandoffChars must be a positive safe integer')
  }
  if (!Number.isSafeInteger(maxResultChars) || maxResultChars < 1) {
    throw new TypeError('maxResultChars must be a positive safe integer')
  }
  return { subagentProvider, maxCycles, maxHandoffChars, maxResultChars, memoryFile }
}

/**
 * Resolve the cross-workspace memory file: `''` disables it, an unset value
 * resolves to `FABRICA-MEMORIA.md` in the harness home, and an explicit value
 * must be an absolute normalized path.
 * @param configured - the raw `memoryFile` config value.
 * @returns the absolute memory file path, or `''` when disabled.
 */
function resolveMemoryFile(configured: string | undefined): string {
  if (configured === undefined) return join(resolveDshHome(), 'FABRICA-MEMORIA.md')
  if (configured === '') return ''
  if (!isAbsolute(configured) || configured !== configured.trim()) {
    throw new TypeError('memoryFile must be an absolute normalized path, or the empty string to disable the factory memory')
  }
  return configured
}

/** Resolve one model-selected cap against the deployment ceiling. */
function resolveMaxCycles(requested: number | undefined, ceiling: number): number {
  const value = requested ?? ceiling
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError('Fabrica maxCycles must be a positive safe integer')
  }
  if (value > ceiling) {
    throw new TypeError(`Fabrica maxCycles ${value} exceeds the deployment ceiling ${ceiling}`)
  }
  return value
}

/** Require the configured route to mean a genuinely fresh structured child. */
function requireFreshProvider(ctx: Context, name: string): SubagentProvider {
  const provider = ctx.subagents.getProvider(name)
  if (provider === undefined) {
    throw new Error(`Fabrica subagent provider "${name}" is not registered`)
  }
  if (!provider.capabilities.outputSchema) {
    throw new Error(`Fabrica subagent provider "${name}" does not support structured output`)
  }
  if (provider.inheritsParentContext) {
    throw new Error(`Fabrica subagent provider "${name}" inherits parent context; the factory loop requires a fresh provider`)
  }
  return provider
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizedText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
}

function normalizedList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(normalizedText)
}

/** Defensively decode the fixed script's report across a provider boundary. */
function readReport(value: unknown, expectedStatus: FabricaCycleStatus, maxChars: number): FabricaCycleReport {
  if (!isRecord(value)
    || Object.keys(value).sort().join(',') !== 'blocker,evidence,humanReason,nextSteps,status,summary'
    || value['status'] !== expectedStatus
    || !normalizedText(value['summary'])
    || !normalizedList(value['evidence'])
    || !normalizedList(value['nextSteps'])
    || typeof value['humanReason'] !== 'string'
    || value['humanReason'] !== value['humanReason'].trim()
    || typeof value['blocker'] !== 'string'
    || value['blocker'] !== value['blocker'].trim()) {
    throw new Error('Fabrica workflow returned a malformed cycle report')
  }
  const report: FabricaCycleReport = {
    status: expectedStatus,
    summary: value['summary'],
    evidence: value['evidence'],
    nextSteps: value['nextSteps'],
    humanReason: value['humanReason'],
    blocker: value['blocker'],
  }
  if (expectedStatus === 'continue'
    && (report.nextSteps.length === 0 || report.humanReason !== '' || report.blocker !== '')) {
    throw new Error('Fabrica workflow returned an invalid continuing report')
  }
  if (expectedStatus === 'complete'
    && (report.evidence.length === 0 || report.nextSteps.length !== 0
      || report.humanReason !== '' || report.blocker !== '')) {
    throw new Error('Fabrica workflow returned an invalid completion report')
  }
  if (expectedStatus === 'needs-human' && (!normalizedText(report.humanReason) || report.blocker !== '')) {
    throw new Error('Fabrica workflow returned an invalid needs-human report')
  }
  if (expectedStatus === 'blocked' && (!normalizedText(report.blocker) || report.humanReason !== '')) {
    throw new Error('Fabrica workflow returned an invalid blocked report')
  }
  const chars = JSON.stringify(report).length
  if (chars > maxChars) {
    throw new Error(`Fabrica workflow returned an oversized handoff (${chars} > ${maxChars})`)
  }
  return report
}

/** Defensively decode the fixed script's terminal value. */
function readRunResult(value: unknown, maxCycles: number, maxHandoffChars: number): FabricaTerminalResult {
  if (!isRecord(value)
    || typeof value['cyclesStarted'] !== 'number'
    || !Number.isSafeInteger(value['cyclesStarted'])
    || value['cyclesStarted'] < 1
    || value['cyclesStarted'] > maxCycles) {
    throw new Error('Fabrica workflow returned a malformed terminal result')
  }
  const cyclesStarted = value['cyclesStarted']
  const status = value['status']
  switch (status) {
    case 'complete':
    case 'needs-human':
    case 'blocked':
      if (Object.keys(value).sort().join(',') !== 'cyclesStarted,report,status') {
        throw new Error('Fabrica workflow returned a malformed terminal result')
      }
      return {
        status,
        cyclesStarted,
        report: readReport(value['report'], status, maxHandoffChars),
      }
    case 'cycle-limited':
      if (Object.keys(value).sort().join(',') !== 'cyclesStarted,report,status') {
        throw new Error('Fabrica workflow returned a malformed terminal result')
      }
      if (cyclesStarted !== maxCycles) {
        throw new Error('Fabrica workflow returned cycle-limited before the cycle limit')
      }
      return { status: 'cycle-limited', cyclesStarted, report: readReport(value['report'], 'continue', maxHandoffChars) }
    case 'cycle-failed': {
      if (Object.keys(value).sort().join(',') !== 'cyclesStarted,lastReport,status') {
        throw new Error('Fabrica workflow returned a malformed terminal result')
      }
      if (cyclesStarted === 1) {
        if (value['lastReport'] !== null) {
          throw new Error('Fabrica workflow returned an invalid first-cycle failure')
        }
        return { status: 'cycle-failed', cyclesStarted }
      }
      if (value['lastReport'] === null) {
        throw new Error('Fabrica workflow returned a cycle failure without its last handoff')
      }
      return {
        status: 'cycle-failed',
        cyclesStarted,
        lastReport: readReport(value['lastReport'], 'continue', maxHandoffChars),
      }
    }
    default:
      throw new Error('Fabrica workflow returned an unknown terminal status')
  }
}

/** A non-clean workflow finish is an error, never a partial factory success. */
function stopReasonError(result: WorkflowResult): string | undefined {
  switch (result.stopReason) {
    case 'completed':
      return undefined
    case 'cancelled':
      return `Fabrica workflow was cancelled${result.error === undefined ? '' : ` (${result.error})`}`
    case 'error':
      return `Fabrica workflow failed: ${result.error ?? 'unknown error'}`
    /* v8 ignore start -- WorkflowStopReason is closed; a future variant must fail loud here. */
    default:
      return `Fabrica workflow ended abnormally (${String(result.stopReason satisfies never)})`
    /* v8 ignore stop */
  }
}

const TRUNCATION_NOTICE = '\n… [truncated]'

/** Bound complete parent-facing text, including its envelope and truncation marker. */
function boundResult(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  if (maxChars <= TRUNCATION_NOTICE.length) return TRUNCATION_NOTICE.slice(0, maxChars)
  return `${text.slice(0, maxChars - TRUNCATION_NOTICE.length)}${TRUNCATION_NOTICE}`
}

/** Render the fixed terminal envelope without presenting self-report as certification. */
function renderResult(result: FabricaRunResult, maxChars: number): string {
  const cycles = `${result.cyclesStarted} cycle${result.cyclesStarted === 1 ? '' : 's'}`
  let text: string
  switch (result.status) {
    case 'complete':
      text = `Factory loop reported completion after ${cycles}.\nFinal report:\n${JSON.stringify(result.report, null, 2)}`
      break
    case 'needs-human':
      text = `Factory worker asked for human input after ${cycles}.\nFinal report:\n${JSON.stringify(result.report, null, 2)}`
      break
    case 'blocked':
      text = `Factory worker reported a blocker after ${cycles}.\nFinal report:\n${JSON.stringify(result.report, null, 2)}`
      break
    case 'cycle-limited':
      text = `Factory loop reached its ${cycles} limit; the worker reported work remaining.\nFinal report:\n${JSON.stringify(result.report, null, 2)}`
      break
  }
  return boundResult(text, maxChars)
}

/** Canonical Fabrica result fields shared by schema inference and rendering. */
const FABRICA_OUTPUT_PROPERTIES = {
  runId: { type: 'string', required: true },
  agentsStarted: { type: 'integer', required: true },
  result: { type: 'json', required: true },
} as const

/** Render an ordinary child failure with the most recent durable handoff. */
function renderCycleFailure(result: FabricaCycleFailure, maxChars: number): string {
  const header = `Factory cycle ${result.cyclesStarted} child failed before producing a structured report.`
  const text = result.lastReport === undefined
    ? `${header}\nNo previous handoff was available.`
    : `${header}\nLast successful handoff:\n${JSON.stringify(result.lastReport, null, 2)}`
  return boundResult(text, maxChars)
}

function presentCall(args: FabricaCallArgs): ToolCallView {
  return { card: 'generic', title: 'fabrica', rawInput: args.directive }
}

function presentResult(args: FabricaCallArgs, result: { content: ContentBlock[]; isError: boolean }): ToolResultView {
  void args
  void result
  return { card: 'generic' }
}

/** Register the fixed fabrica tool and its one-directive usage policy. */
export function apply(ctx: Context, config: Config): void {
  const resolved = resolveConfig(config)
  ctx.systemPrompt.section({
    name: 'tool:fabrica',
    order: 117,
    text: 'Use the fabrica tool when the direct human gives a one-time final-goal directive for the workspace and expects autonomous cycles to done, without per-step interaction. Each cycle starts a fresh worker that executes exactly one step of FABRICA-PLANO.md, verifies it, and updates FABRICA-ESTADO.md; FABRICA-RELATORIO.md concludes the run. Unless the deployment disables the factory memory, each worker also reads the cross-workspace memory file before planning and appends one dated line when the cycle produced a durable lesson. A worker may ask for human input only for an ambiguous directive at a critical point, an architecture decision that changes the objective, or a destructive action outside the workspace; anything else executes. Completion is the worker report backed by FABRICA-RELATORIO.md, not independent evaluation.',
  })
  ctx.tools.register(defineTool({
    name: 'fabrica',
    description: DESCRIPTION,
    parameters: {
      directive: {
        type: 'string',
        required: true,
        description: 'The one-time final-goal directive the factory loop cycles toward, verbatim.',
      },
      maxCycles: {
        type: 'number',
        description: 'Optional positive safe-integer cycle cap, bounded by the deployment ceiling.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: FABRICA_OUTPUT_PROPERTIES,
      },
      render: (_args, value) => [{
        type: 'text',
        text: renderResult(value.result as unknown as FabricaRunResult, resolved.maxResultChars),
      }],
    },
    async execute(args, exec) {
      const parent = exec.agent
      if (parent === undefined) {
        throw new Error('Fabrica tool requires a calling agent (exec.agent was undefined)')
      }
      const directive = args.directive.trim()
      if (directive.length === 0) throw new Error('Fabrica directive must be a non-empty string')
      const maxCycles = resolveMaxCycles(args.maxCycles, resolved.maxCycles)
      void requireFreshProvider(ctx, resolved.subagentProvider)

      const run: WorkflowRun = ctx.workflowEngine.start({
        script: FABRICA_SCRIPT,
        meta: FABRICA_META,
        args: { directive, maxCycles, maxHandoffChars: resolved.maxHandoffChars, memoryFile: resolved.memoryFile },
        subagentProvider: resolved.subagentProvider,
        maxTotalAgents: maxCycles,
        parent,
        signal: exec.signal,
      })
      const onAbort = (): void => { run.cancel('parent step aborted') }
      exec.signal.addEventListener('abort', onAbort, { once: true })
      if (exec.signal.aborted) run.cancel('parent step aborted')

      try {
        const settled = await run.result
        const error = stopReasonError(settled)
        if (error !== undefined) throw new Error(error)
        const value = readRunResult(settled.value, maxCycles, resolved.maxHandoffChars)
        if (value.status === 'cycle-failed') throw new Error(renderCycleFailure(value, resolved.maxResultChars))
        return {
          runId: run.id,
          agentsStarted: settled.agentsStarted,
          result: value as unknown as JsonValue,
        }
      } finally {
        exec.signal.removeEventListener('abort', onAbort)
        await run.dispose()
      }
    },
    presentCall,
    presentResult,
  }))
}
