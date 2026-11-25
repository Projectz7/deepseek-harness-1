/**
 * Fábrica panel: a right-edge side tab plus a floating panel that reads
 * the workspace factory cycle — plan progress (current cycle), the running
 * state excerpt, today's completed steps, the latest report lines, the
 * attached session's token totals, and the key-rotator health. The status
 * is fetched on open and on manual refresh; one AbortController owns each
 * in-flight request and cleanup drops it on unmount.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { fetchFabricaIAStatus, type FabricaIAStatus } from './fabrica-ia.ts'
import css from './FabricaPanel.module.css'

/** Panel props: root-slot runtime shares plus the `fabrica` locale face. */
export type FabricaPanelProps =
  & PropsRuntime<'shell.overlay'>
  & PropsLocale<'fabrica'>

/** Locale translate function bound to the `fabrica` namespace. */
type Translate = FabricaPanelProps['t']

export function FabricaPanel({ useSessions, useWorkspaces, t }: FabricaPanelProps) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<FabricaIAStatus | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const currentSessionId = useSessions(state => state.current)
  const workspaceId = useWorkspaces(state => state.recentWorkspaceId)
  const controllerRef = useRef<AbortController | undefined>(undefined)

  const refresh = useCallback((): void => {
    controllerRef.current?.abort()
    if (workspaceId === undefined) return
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    setError(undefined)
    fetchFabricaIAStatus(workspaceId, currentSessionId, controller.signal).then(
      (fetched) => {
        if (controller.signal.aborted) return
        controllerRef.current = undefined
        setStatus(fetched)
        setLoading(false)
      },
      (fetchError: unknown) => {
        if (controller.signal.aborted) return
        controllerRef.current = undefined
        setError(fetchError instanceof Error ? fetchError.message : JSON.stringify(fetchError))
        setLoading(false)
      },
    )
  }, [workspaceId, currentSessionId])

  // One effect per open run: fetch on open (and on workspace/session change
  // while open); the cleanup aborts the in-flight request on close/unmount.
  useEffect(() => {
    if (!open) return
    refresh()
    return () => {
      controllerRef.current?.abort()
      controllerRef.current = undefined
    }
  }, [open, refresh])

  const closePanel = useCallback((): void => {
    setOpen(false)
  }, [])

  const togglePanel = useCallback((): void => {
    setOpen(previous => !previous)
  }, [])

  const tabClass = [css.tab, open ? css.tabOpen : ''].join(' ').trim()
  return (
    <div className={css.root}>
      <button
        type="button"
        className={tabClass}
        aria-expanded={open}
        aria-label={t('open')}
        onClick={togglePanel}
      >
        {t('fabrica')}
      </button>
      {open && (
        <section className={css.panel} aria-label={t('fabrica')}>
          <header className={css.header}>
            <h3 className={css.title}>{t('fabrica')}</h3>
            <div className={css.actions}>
              <button
                type="button"
                className={css.button}
                disabled={loading || workspaceId === undefined}
                onClick={refresh}
              >
                {t('refresh')}
              </button>
              <button type="button" className={css.button} onClick={closePanel}>
                {t('close')}
              </button>
            </div>
          </header>
          {workspaceId === undefined
            ? <p className={css.muted}>{t('noWorkspace')}</p>
            : status === undefined
              ? <p className={css.muted}>{error ?? t('loading')}</p>
              : <FabricaIAView status={status} error={error} t={t} />}
        </section>
      )}
    </div>
  )
}

/** Fábrica IA status rows: one section per Fábrica file plus tokens and rotator health. */
function FabricaIAView({ status, error, t }: {
  status: FabricaIAStatus
  error: string | undefined
  t: Translate
}) {
  const tokens = status.tokens
  return (
    <div>
      {error !== undefined && <p className={css.muted}>{`${t('fetchError')} ${error}`}</p>}
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('cycle')}</h4>
        {status.plan.present
          ? <p className={css.value}>{`${String(status.plan.doneSteps)}/${String(status.plan.totalSteps)}`}</p>
          : <p className={css.muted}>{t('absent')}</p>}
        {status.plan.present && status.plan.nextStep !== undefined && (
          <p className={css.excerpt}>{`${t('nextStep')}: ${status.plan.nextStep}`}</p>
        )}
      </div>
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('running')}</h4>
        <p className={css.excerpt}>
          {status.state.present && status.state.excerpt !== undefined ? status.state.excerpt : t('absent')}
        </p>
      </div>
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('stepsToday')}</h4>
        <p className={css.value}>{`${String(status.daily.stepsToday)}`}</p>
      </div>
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('reports')}</h4>
        {status.daily.entries.length === 0
          ? <p className={css.muted}>{t('noReports')}</p>
          : <ul className={css.list}>
            {status.daily.entries.map((entry, index) => <li key={index} className={css.entry}>{entry}</li>)}
          </ul>}
        {status.report.present && status.report.excerpt !== undefined && (
          <p className={css.excerpt}>{status.report.excerpt}</p>
        )}
      </div>
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('tokens')}</h4>
        {tokens === undefined
          ? <p className={css.muted}>{t('absent')}</p>
          : <ul className={css.list}>
            <li className={css.tokenRow}>
              <span className={css.tokenLabel}>{t('inputTokens')}</span>
              <span className={css.value}>{String(tokens.uncachedInputTokens)}</span>
            </li>
            <li className={css.tokenRow}>
              <span className={css.tokenLabel}>{t('outputTokens')}</span>
              <span className={css.value}>{String(tokens.outputTokens)}</span>
            </li>
            <li className={css.tokenRow}>
              <span className={css.tokenLabel}>{t('cacheRead')}</span>
              <span className={css.value}>{String(tokens.cacheReadTokens)}</span>
            </li>
            <li className={css.tokenRow}>
              <span className={css.tokenLabel}>{t('cacheWrite')}</span>
              <span className={css.value}>{String(tokens.cacheWriteTokens)}</span>
            </li>
          </ul>}
      </div>
      <div className={css.section}>
        <h4 className={css.sectionTitle}>{t('rotator')}</h4>
        <p className={css.tokenRow}>
          <StateDot state={status.rotator.ok ? 'done' : 'error'} />
          <span className={status.rotator.ok ? css.statusOk : css.statusDown}>
            {status.rotator.ok ? t('rotatorOk') : status.rotator.reason ?? t('rotatorDown')}
          </span>
        </p>
      </div>
    </div>
  )
}
