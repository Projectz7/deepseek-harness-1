// @vitest-environment jsdom
/** Fixed composer action that opens an isolated Jarvis panel. */
import { useCallback, useEffect, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'
import { showProgress } from './preferences.ts'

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
  const [spoken, setSpoken] = useState<string | undefined>(undefined)
  const [progressEnabled, setProgressEnabled] = useState(showProgress)
  const [prompt, setPrompt] = useState('')
  const [generated, setGenerated] = useState<string | undefined>(undefined)
  const [genNote, setGenNote] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!open) return
    setProgressEnabled(showProgress())
    const controller = new AbortController()
    fetch(`/api/jarvis/fabrica?sessionId=${encodeURIComponent(String(sessionId))}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then((value: { spoken?: string }) => { setSpoken(value.spoken === undefined || value.spoken === '' ? undefined : value.spoken) })
      .catch(() => { setSpoken(undefined) })
    return () => { controller.abort() }
  }, [open, sessionId])
  return (
    <div className={css.root}>
      <button type="button" className={css.button} aria-expanded={open} aria-label={t('button')} onClick={toggle}>
        {t('title')}
      </button>
      {open && (
        <div className={css.panel} role="dialog" aria-label={t('panelTitle')}>
          <h4 className={css.title}>{t('panelTitle')}</h4>
          <p className={css.body}>{progressEnabled && spoken !== undefined ? spoken : t('panelBody')}</p>
          <input className={css.input} value={prompt} onChange={event => setPrompt(event.target.value)}
            placeholder={t('promptPlaceholder')} aria-label={t('promptPlaceholder')} />
          <button type="button" className={css.button} onClick={() => {
            if (prompt.trim() === '') return
            setGenNote(t('generating'))
            const query = new URLSearchParams({ prompt: prompt.trim(), width: '512', height: '512' })
            fetch(`/api/jarvis/image?${String(query)}`)
              .then(response => response.ok ? response.blob() : Promise.reject(new Error(String(response.status))))
              .then((blob) => { setGenerated(URL.createObjectURL(blob)); setGenNote(undefined) })
              .catch(() => { setGenNote(t('generationError')); setGenerated(undefined) })
          }}>{t('generateAction')}</button>
          {genNote !== undefined && <p className={css.body}>{genNote}</p>}
          {generated !== undefined && <img className={css.shot} src={generated} alt={prompt} />}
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
