/** Composer control that captures the Windows desktop into an isolated panel. */
import { useCallback, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'

export type ScreenButtonProps =
  PropsRuntime<'conversation.input.right'>
  & PropsLocale<'jarvis'>

export function ScreenButton({ t }: ScreenButtonProps) {
  const [open, setOpen] = useState(false)
  const [image, setImage] = useState<string | undefined>(undefined)
  const [note, setNote] = useState<string | undefined>(undefined)

  const capture = useCallback((): void => {
    setNote(t('capturing'))
    fetch('/api/jarvis/screen')
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then((value: { image?: string; width?: number; height?: number }) => {
        setImage(value.image)
        setNote(value.image === undefined ? t('noImage') : `${String(value.width)}×${String(value.height)}`)
      })
      .catch(() => { setNote(t('screenError')); setImage(undefined) })
  }, [t])

  return (
    <div className={css.root}>
      <button type="button" className={css.button} aria-label={t('screen')} aria-expanded={open}
        onClick={() => { setOpen(previous => !previous); if (!open) capture() }}>
        {t('screen')}
      </button>
      {open && (
        <div className={css.panel} role="dialog" aria-label={t('screenTitle')}>
          <h4 className={css.title}>{t('screenTitle')}</h4>
          <p className={css.body}>{note ?? t('screenBody')}</p>
          {image !== undefined && <img className={css.shot} src={image} alt={t('screenTitle')} />}
        </div>
      )}
    </div>
  )
}
