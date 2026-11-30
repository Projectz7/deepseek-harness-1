/** Dedicated Settings page for Jarvis add-ons. */
import { useCallback, useEffect, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'
import { setShowProgress, showProgress } from './preferences.ts'

export type JarvisSectionProps =
  & PropsRuntime<'settings.section'>
  & PropsLocale<'jarvis'>

export function JarvisSection({ t, useSessions }: JarvisSectionProps) {
  const sessionId = useSessions(state => state.current)
  const [enabled, setEnabled] = useState(showProgress)
  const [cycle, setCycle] = useState<string | undefined>(undefined)
  const toggle = useCallback((): void => {
    setEnabled((previous) => {
      setShowProgress(!previous)
      return !previous
    })
  }, [sessionId])
  useEffect(() => {
    const controller = new AbortController()
    const query = sessionId === undefined ? '' : `?sessionId=${encodeURIComponent(String(sessionId))}`
    const load = (): Promise<void> => fetch(`/api/jarvis/fabrica${query}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then((value: { spoken?: string }) => {
        const line = value.spoken ?? ''
        setCycle(line === '' ? undefined : line)
        // The workspace may still be registering on the first frame.
        if (line === '') return new Promise<void>(resolve => setTimeout(resolve, 900)).then(load)
      })
      .catch(() => { setCycle(undefined) })
    void load()
    return () => { controller.abort() }
  }, [])
  return (
    <section className={css.section}>
      <h3 className={css.title}>{t('title')}</h3>
      <p className={css.body}>{t('settingsBody')}</p>
      <label className={css.row}>
        <input type="checkbox" checked={enabled} onChange={toggle} />
        <span>{t('showProgress')}</span>
      </label>
      <p className={css.body}>{t('cycleLabel')}: {cycle ?? t('noCycle')}</p>
    </section>
  )
}
