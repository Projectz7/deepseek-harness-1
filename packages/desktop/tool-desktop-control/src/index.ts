/**
 * Model-facing Consumer of the `ctx.desktopControl` capability seam: the
 * `desktop_control` tool. One owner-confirmed lease guards every input action;
 * an idle window ends the lease automatically, owner disposal ends it exactly
 * once, and every action is one session-logged tool call, which is the audit.
 * Confirmation goes through `ctx.userQuestions`, never the approval
 * waterfall, so an `auto-approve` composition cannot grant desktop control.
 * @module @deepseek-ai/dsh-tool-desktop-control
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import '@deepseek-ai/dsh-user-questions'
import '@deepseek-ai/dsh-desktop-control'
import type { DesktopControlAction, DesktopLeaseSnapshot } from '@deepseek-ai/dsh-desktop-control'

export const name = 'tool-desktop-control'
export const inject = ['tools', 'desktopControl']

/** Tool config: registration switch and the inactivity window for live leases. */
export interface Config {
  /** Whether the desktop_control tool registers at all; false disables the tool entirely. */
  enabled?: boolean
  /** Inactivity window in milliseconds before a live lease self-releases; the service default applies when omitted. */
  idleReleaseMs?: number
}

export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
  idleReleaseMs: z.number(),
})

/** Refusal prefix shared by every denial result so the model can route on it. */
const REFUSED = 'desktop: recusado —'

/**
 * Ask the owner for one desktop-control lease.
 * @param ctx - plugin context carrying the optional user-questions service.
 * @param owner - live agent requesting the lease.
 * @param exec - tool execution carrying the cancellation signal.
 * @returns true when the owner explicitly allowed control.
 */
async function askForLease(ctx: Context, owner: Agent, exec: ToolExecution): Promise<boolean> {
  const questions = ctx.get('userQuestions')
  if (questions === undefined) {
    return false
  }
  const answer = await questions.ask({
    questions: [{
      id: 'desktop-lease',
      header: 'Controle do desktop',
      question: 'Permito que o agente controle mouse e teclado deste desktop nesta janela de trabalho? Cada ação fica registrada na sessão.',
      options: [
        { label: 'Permitir', description: 'O agente controla mouse e teclado enquanto trabalhar; sem uso, o controle se encerra sozinho.' },
        { label: 'Não permitir', description: 'O agente não recebe controle e segue por outro caminho.' },
      ],
    }],
    agent: owner,
    signal: exec.signal,
  })
  return answer.answers[0]?.selected.includes('Permitir') === true
}

/** Tool actions the schema enum admits besides `release`, which execute handles earlier. */
type InputAction = 'move' | 'click' | 'double-click' | 'scroll' | 'type' | 'key' | 'cursor'

/** Flat tool arguments as the schema enum and types already guarantee them. */
type ToolArguments = { action: 'release' } | {
  action: InputAction
  x?: number
  y?: number
  button?: 'left' | 'right'
  deltaY?: number
  text?: string
  combo?: string
}

/**
 * Resolve the flat tool args into one validated desktop action. Pairing rules
 * the flat schema cannot express are enforced here; the action and button
 * enums are already guaranteed by the schema parse.
 *
 * @param args - schema-validated tool arguments for a non-release action.
 * @returns the action, or a Portuguese refusal message.
 */
function resolveAction(args: Extract<ToolArguments, { action: InputAction }>): DesktopControlAction | string {
  const bothOrNeither = args.x !== undefined && args.y !== undefined
  switch (args.action) {
    case 'move': {
      if (args.x === undefined || args.y === undefined) return `${REFUSED} informe x e y para mover.`
      return { kind: 'move', x: args.x, y: args.y }
    }
    case 'click': {
      if (args.x !== undefined && !bothOrNeither) return `${REFUSED} informe x e y juntos, ou nenhum.`
      const button = args.button ?? 'left'
      return { kind: 'click', button, ...(bothOrNeither ? { x: args.x, y: args.y } : {}) }
    }
    case 'double-click': {
      if (args.x !== undefined && !bothOrNeither) return `${REFUSED} informe x e y juntos, ou nenhum.`
      return { kind: 'double-click', ...(bothOrNeither ? { x: args.x, y: args.y } : {}) }
    }
    case 'scroll': {
      if (args.deltaY === undefined || args.deltaY === 0) return `${REFUSED} informe deltaY diferente de zero.`
      if (args.x !== undefined && !bothOrNeither) return `${REFUSED} informe x e y juntos, ou nenhum.`
      return { kind: 'scroll', deltaY: args.deltaY, ...(bothOrNeither ? { x: args.x, y: args.y } : {}) }
    }
    case 'type': {
      if (args.text === undefined || args.text.length === 0) return `${REFUSED} informe text para digitar.`
      return { kind: 'type', text: args.text }
    }
    case 'key': {
      if (args.combo === undefined || args.combo.length === 0) return `${REFUSED} informe combo de teclas.`
      return { kind: 'key', combo: args.combo }
    }
    case 'cursor': {
      return { kind: 'cursor' }
    }
  }
}

/**
 * Format one lease snapshot as the confirmation echo.
 * @param lease - freshly acquired or live lease.
 * @returns Portuguese lease summary.
 */
function describeLease(lease: DesktopLeaseSnapshot): string {
  return `controle ativo (sessão ${lease.leaseId}, encerra sozinho após ${Math.round(lease.idleReleaseMs / 60_000)} min sem uso)`
}

export function apply(ctx: Context, config: Config = {}): void {
  if (config.enabled === false) return
  const leaseOptions = config.idleReleaseMs === undefined ? {} : { idleReleaseMs: config.idleReleaseMs }
  ctx.tools.register(defineTool({
    name: 'desktop_control',
    description: 'Control the mouse and keyboard of this Windows desktop: move, click, double-click, scroll, type text, press key combos, or read the cursor position. '
      + 'The owner confirms each work window once; an idle window self-releases and the owner can end control at any time. '
      + 'Use action "release" to hand control back when the task no longer needs it.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['move', 'click', 'double-click', 'scroll', 'type', 'key', 'cursor', 'release'],
        description: 'Input action to perform.',
      },
      x: { type: 'integer', description: 'Target x for move/click/double-click/scroll; give y together with x.' },
      y: { type: 'integer', description: 'Target y for move/click/double-click/scroll; give x together with y.' },
      button: { type: 'string', enum: ['left', 'right'], description: 'Mouse button for click; default left.' },
      deltaY: { type: 'integer', description: 'Scroll amount; negative scrolls up, positive scrolls down.' },
      text: { type: 'string', description: 'Text to type (Unicode).' },
      combo: { type: 'string', description: 'Key combo such as "ctrl+s", "enter", "win+r".' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args: ToolArguments, exec) {
      const service = ctx.desktopControl
      const owner = exec.agent
      if (owner === undefined) return `${REFUSED} sem agente responsável não há controle do desktop.`

      if (args.action === 'release') {
        const status = service.status(owner)
        const live = status !== undefined && status.endedReason === undefined
        await service.release(owner)
        return live ? 'desktop: controle devolvido ao dono.' : 'desktop: não havia controle ativo.'
      }

      const action = resolveAction(args)
      if (typeof action === 'string') return action

      const live = service.status(owner)
      let lease = live?.endedReason === undefined ? live : undefined
      if (lease === undefined) {
        let allowed: boolean
        try {
          allowed = await askForLease(ctx, owner, exec)
        } catch {
          // Fail closed: missing provider, delegated child agent, dead caller,
          // owner cancellation, and UI failures are all refusals, never grants.
          allowed = false
        }
        if (!allowed) {
          return `${REFUSED} o dono não confirmou o controle do desktop nesta sessão.`
        }
        lease = await service.acquire(owner, leaseOptions)
        ctx.logger.info(`desktop_control lease ${lease.leaseId} granted to ${owner.id}`)
      }

      ctx.logger.info(`desktop_control ${action.kind} by ${owner.id} under lease ${lease.leaseId}`)
      try {
        const result = await service.dispatch(owner, action, exec.signal)
        const cursor = result.cursor === undefined ? '' : `; cursor (${result.cursor.x}, ${result.cursor.y})`
        return `desktop: ${result.detail}${cursor} [${describeLease(lease)}]`
      } catch (error: unknown) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
        if (code === 'EXPIRED_LEASE') {
          return `${REFUSED} a janela de controle expirou por inatividade; peça nova confirmação ao dono.`
        }
        return `desktop: falha ao executar ${args.action} — ${error instanceof Error ? error.message : String(error)}.`
      }
    },
  }))
}
