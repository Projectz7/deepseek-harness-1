// @vitest-environment jsdom
/** Fixed composer action that opens an isolated Jarvis panel. */
import { useCallback, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'

export type JarvisButtonProps =
  & PropsRuntime<'conversation.input.right'>
  & PropsLocale<'jarvis'>

export function JarvisButton({ t }: JarvisButtonProps) {
  const [open, setOpen] = useState(false)
  const toggle = useCallback((): void => { setOpen(previous => !previous) }, [])
  return (
    <div className={css.root}>
      <button type="button" className={css.button} aria-expanded={open} aria-label={t('button')} onClick={toggle}>
        {t('title')}
      </button>
      {open && (
        <div className={css.panel} role="dialog" aria-label={t('panelTitle')}>
          <h4 className={css.title}>{t('panelTitle')}</h4>
          <p className={css.body}>{t('panelBody')}</p>
          <p className={css.body}>{t('empty')}</p>
        </div>
      )}
    </div>
  )
}
