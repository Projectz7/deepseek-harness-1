/**
 * Sidebar info bar: compact strip showing connection status, session preset,
 * and working directory. Registered in the sidebar footer action area.
 */
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './InfoBar.module.css'

export type InfoBarProps =
  { wide: boolean; useSessions: unknown }
  & PropsLocale<'sidebar-info'>

interface SessionRow {
  id: string
  title?: string
  displayTitle: string
  cwd?: string
  agentPreset?: string
  running: boolean
}

export function InfoBar({ wide, useSessions, t }: InfoBarProps) {
  if (!wide) return null
  // The slot-runtime `useSessions` hook takes a selector; passing none leaves
  // the selector undefined and crashes the render with "l is not a function".
  const snapshot = (useSessions as (selector: (state: unknown) => unknown) => unknown)((state: unknown) => state) as {
    sessions?: unknown
    activeSessionId?: unknown
    byId?: unknown
    current?: unknown
  }
  // The slot-runtime feed is keyed by `byId`/`current`; unit tests pass a
  // `sessions`/`activeSessionId` shape. Normalize so either resolves.
  const sessions = (snapshot.sessions instanceof Map
    ? snapshot.sessions
    : new Map(Object.entries((snapshot.byId as Record<string, unknown> | undefined) ?? {}))) as Map<string, SessionRow>
  const activeSessionId = (snapshot.activeSessionId ?? snapshot.current) as string | undefined
  const session = activeSessionId !== undefined ? sessions.get(activeSessionId) : undefined
  const connected = session !== undefined
  const shortDir = session?.cwd !== undefined
    ? session.cwd.split(/[\\/]/).pop() ?? session.cwd
    : undefined

  return (
    <div className={css.info}>
      <div className={css.row}>
        <StateDot state={connected ? 'done' : 'ongoing'} />
        <span className={css.label}>{t('status')}</span>
        <span className={css.value}>{connected ? t('online') : t('offline')}</span>
      </div>
      {session !== undefined && (
        <>
          <div className={css.row}>
            <span className={css.label}>{t('conversa')}</span>
            <span className={css.value}>{session.agentPreset ?? session.displayTitle}</span>
          </div>
          <div className={css.row}>
            <span className={css.label}>{t('cwd')}</span>
            <span className={css.value}>{shortDir ?? '—'}</span>
          </div>
        </>
      )}
    </div>
  )
}
