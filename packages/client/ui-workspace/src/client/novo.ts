/**
 * The `/novo` client command: clean-restart a conversation without leaving its
 * workspace. Archiving the current session and starting a fresh one in the
 * same workspace is a navigation act, not a model-visible command, so it rides
 * the client commandUi (popupSelect) rather than the logged host catalog.
 *
 * The handoff option additionally submits one seed message into the fresh
 * session: the new conversation re-hydrates lazily (it reads MEMORY.md and the
 * archived history with its own tools) instead of paying a summarizer over
 * the old context. Durable facts belong in the file; the archive keeps the
 * rest reachable.
 */

import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  CommandContribution, CommandUiContract, SelectConfirmation, SelectOption,
} from '@deepseek-ai/dsh-client-ui-commands/client'
import type { ClientSessionContext } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'

/** The narrow service face this command reads; apply passes the real ones. */
export type NovoDeps = Pick<ClientContext, 'sessions' | 'workspaces'>

/** The workspace a session belongs to. */
type WorkspaceListSnapshot = ReturnType<ClientContext['workspaces']['list']['getSnapshot']>
type WorkspaceId = WorkspaceListSnapshot['items'][number]['workspaceId']

/** The confirmation gate both options share: archiving is the risky half. */
const confirmationOf = (t: TranslateNS<'workspace'>): SelectConfirmation => ({
  title: t('novo.confirm.title'),
  description: t('novo.confirm.description'),
  acknowledgeLabel: t('novo.confirm.acknowledge'),
  cancelLabel: t('novo.confirm.cancel'),
  confirmLabel: t('novo.confirm.confirm'),
})

/**
 * Resolve the workspace a session belongs to, before anything archives it:
 * `startSession()` derives its target from the CURRENT session, which the
 * archive is about to remove from that workspace.
 * @param deps - the sessions and workspaces services.
 * @param sessionId - the session being restarted.
 * @returns the owning workspace id, or undefined when no workspace lists it.
 */
function workspaceOf(deps: NovoDeps, sessionId: SessionId): WorkspaceId | undefined {
  const state = deps.workspaces.list.getSnapshot()
  return state.items.find(item => item.sessionIds.includes(sessionId))?.workspaceId
}

/**
 * Watch the session list for the fresh session the restart lands on, then
 * submit the handoff seed into it. Best-effort by design: a navigation that
 * never lands (or a bind failure) leaves the user on a clean session with no
 * seed, never blocks the restart itself.
 * @param deps - the sessions and workspaces services.
 * @param archivedId - the session being left behind; its replacement differs.
 * @param seed - the first user message the new conversation receives.
 */
function armHandoffSeed(deps: NovoDeps, archivedId: SessionId, seed: string): void {
  const retire = (): void => {
    clearTimeout(timer)
    stopListWatch()
  }
  const timer = setTimeout(retire, 15000)
  const stopListWatch = deps.sessions.list.subscribe(() => {
    const state = deps.sessions.list.getSnapshot()
    const current = state.current
    if (current === undefined || current === archivedId) return
    retire()
    const binding = deps.sessions.binding(current)
    // The blank session's own prompt path owns the first-send flow; a bind
    // miss at this exact moment simply drops the seed.
    binding?.session.prompt([{ type: 'text', text: seed }], 'queue').catch(() => {})
  })
}

/**
 * Build the `/novo` contribution over the given services. Pure factory: apply
 * only wires registration, tests drive the returned contribution directly.
 * @param deps - the sessions and workspaces services.
 * @param t - the workspace locale lookup.
 * @returns the client command contribution.
 */
export function novoContribution(deps: NovoDeps, t: TranslateNS<'workspace'>): CommandContribution {
  const confirmation = (): SelectConfirmation => confirmationOf(t)
  const options = (): readonly SelectOption[] => [
    {
      id: 'clean',
      label: t('novo.clean.label'),
      detail: t('novo.clean.detail'),
      confirmation: confirmation(),
    },
    {
      id: 'handoff',
      label: t('novo.handoff.label'),
      detail: t('novo.handoff.detail'),
      confirmation: confirmation(),
    },
  ]
  return {
    name: 'novo',
    description: t('novo.description'),
    available: (session: ClientSessionContext): boolean => {
      if (deps.sessions.subagentAddress(session.sessionId) !== undefined) return false
      const state = deps.sessions.list.getSnapshot()
      const summary = state.byId[session.sessionId]
      // Nothing to leave behind on a blank session; a running one is mid-turn.
      return summary !== undefined && summary.blank === false && summary.running !== true
    },
    ui: {
      kind: 'popupSelect',
      options: async () => options(),
      onSelect: async (option, session) => {
        if (option.id !== 'clean' && option.id !== 'handoff') return
        const workspaceId = workspaceOf(deps, session.sessionId)
        if (workspaceId === undefined) return
        if (option.id === 'handoff') armHandoffSeed(deps, session.sessionId, t('novo.seed'))
        await deps.workspaces.archiveSession(session.sessionId)
        deps.workspaces.startSession(workspaceId)
      },
    },
  }
}

/**
 * Register `/novo` on the client command surface.
 * @param scope - the context carrying the commandUi service.
 * @param deps - the sessions and workspaces services.
 * @param t - the workspace locale lookup.
 * @returns the registration disposer.
 */
export function registerNovoCommand(
  scope: ClientContext,
  deps: NovoDeps,
  t: TranslateNS<'workspace'>,
): () => void {
  const command = scope.get('commandUi') as CommandUiContract
  return command.register(novoContribution(deps, t))
}
