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
  const [data, setData] = useState<string | undefined>(undefined)

  const capture = useCallback((): void => {
    setNote(t('capturing'))
    fetch('/api/jarvis/screen')
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then((value: { image?: string; width?: number; height?: number }) => {
        setImage(value.image)
        setData(value.image)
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
          {image !== undefined && (
            <button type="button" className={css.button} onClick={() => {
              if (data === undefined) return
              const base64 = data.slice(data.indexOf(',') + 1)
              const binary = atob(base64)
              const bytes = new Uint8Array(binary.length)
              for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
              const file = new File([bytes], `captura-${Date.now()}.png`, { type: 'image/png' })
              const editor = document.querySelector('[contenteditable="true"]')
              if (editor === null) { setNote(t('chatUnavailable')); return }
              const transfer = new DataTransfer()
              transfer.items.add(file)
              editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
              setNote(t('sentChat'))
              setOpen(false)
            }}>{t('sendChat')}</button>
          )}
        </div>
      )}
    </div>
  )
}
