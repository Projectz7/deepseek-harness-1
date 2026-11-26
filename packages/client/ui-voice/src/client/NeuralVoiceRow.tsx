/**
 * Neural voice preference row registered into the General section item slot:
 * title + description + a two-option picker (free neural voice vs platform
 * synthesizer). The voice feature owns its settings surface; selection
 * follows the persisted preference and every failure falls back to the
 * platform voice, so the picker only chooses the preferred channel.
 */
import type { PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the ui-settings SlotMap merge (the general.item entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { createNeuralRowStore } from './settings-store.ts'
import css from './NeuralVoiceRow.module.css'

/** Injected business face: the preference write (it rides the standard locale seat). */
export interface NeuralVoiceRowInjected {
  /** Switch the neural voice preference. */
  setNeural: (enabled: boolean) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type NeuralVoiceRowComponentProps =
  PropsRuntime<'settings.general.item'> & PropsStore<ReturnType<typeof createNeuralRowStore>>
  & PropsLocale<'voice'> & NeuralVoiceRowInjected

/**
 * Render the Neural voice row.
 * @param props - composed slot props.
 * @returns the row element tree.
 */
export function NeuralVoiceRow({ t, setNeural, useStore }: NeuralVoiceRowComponentProps) {
  const neural = useStore(s => s.neural)
  return (
    <div className={css.group}>
      <div className={css.title}>{t('neuralTitle')}</div>
      <div className={css.description}>{t('neuralDescription')}</div>
      <div className={css.optionRow}>
        <button
          type="button"
          className={neural ? [css.option, css.selected].join(' ') : css.option}
          aria-pressed={neural}
          onClick={() => { setNeural(true) }}
        >
          {t('neuralOn')}
        </button>
        <button
          type="button"
          className={!neural ? [css.option, css.selected].join(' ') : css.option}
          aria-pressed={!neural}
          onClick={() => { setNeural(false) }}
        >
          {t('neuralOff')}
        </button>
      </div>
    </div>
  )
}
