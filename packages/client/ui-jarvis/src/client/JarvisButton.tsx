// @vitest-environment jsdom
/** Fixed composer action that opens an isolated Jarvis panel. */
import { useCallback, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'

export type JarvisButtonProps =
  & PropsRuntime<'conversation.input.right'>
  & PropsLocale<'jarvis'>

export function JarvisButton({ t, useSession, useWorkspaces }: JarvisButtonProps) {
  const [open, setOpen] = useState(false)
  const toggle = useCallback((): void => { setOpen(previous => !previous) }, [])
  const sessionId = useSession(state => state.sessionId)
  const running = useSession(state => state.running)
  const workspaces = useWorkspaces(state => state.items)
  const workspace = workspaces.find(item => item.sessionIds.includes(sessionId))
  return (
    <div className={css.root}>
      <button type="button" className={css.button} aria-expanded={open} aria-label={t('button')} onClick={toggle}>
        {t('title')}
      </button>
      {open && (
        <div className={css.panel} role="dialog" aria-label={t('panelTitle')}>
          <h4 className={css.title}>{t('panelTitle')}</h4>
          <p className={css.body}>{t('panelBody')}</p>
          <dl className={css.facts}>
            <dt>{t('workspace')}</dt>
            <dd>{workspace?.title ?? t('none')}</dd>
            <dt>{t('session')}</dt>
            <dd>{sessionId ?? t('none')}</dd>
            <dt>{t('state')}</dt>
            <dd>{running ? t('busy') : t('idle')}</dd>
          </dl>
        </div>
      )}
    </div>
  )
}
