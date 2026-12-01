/** Composer control that generates an image from a short prompt. */
import { useCallback, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'

export type GenerationButtonProps =
  PropsRuntime<'conversation.input.right'>
  & PropsLocale<'jarvis'>

export function GenerationButton({ t }: GenerationButtonProps) {
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [image, setImage] = useState<string | undefined>(undefined)
  const [note, setNote] = useState<string | undefined>(undefined)

  const generate = useCallback((): void => {
    if (prompt.trim() === '') return
    setNote(t('generating'))
    const query = new URLSearchParams({ prompt: prompt.trim(), width: '768', height: '768' })
    fetch(`/api/jarvis/image?${String(query)}`)
      .then(response => response.ok ? response.blob() : Promise.reject(new Error(String(response.status))))
      .then((blob) => { setImage(URL.createObjectURL(blob)); setNote(undefined) })
      .catch(() => { setNote(t('generationError')); setImage(undefined) })
  }, [prompt, t])

  return (
    <div className={css.root}>
      <button type="button" className={css.button} aria-label={t('generate')} aria-expanded={open}
        onClick={() => setOpen(previous => !previous)}>
        {t('generate')}
      </button>
      {open && (
        <div className={css.panel} role="dialog" aria-label={t('generationTitle')}>
          <h4 className={css.title}>{t('generationTitle')}</h4>
          <input className={css.input} value={prompt} onChange={event => setPrompt(event.target.value)}
            placeholder={t('promptPlaceholder')} aria-label={t('promptPlaceholder')} />
          <button type="button" className={css.button} onClick={generate}>{t('generateAction')}</button>
          {note !== undefined && <p className={css.body}>{note}</p>}
          {image !== undefined && <img className={css.shot} src={image} alt={prompt} />}
        </div>
      )}
    </div>
  )
}
