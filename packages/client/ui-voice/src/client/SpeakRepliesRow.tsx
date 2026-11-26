/**
 * Settings row for the spoken-replies preference: while the voice loop is
 * on, 'on' speaks each finished turn's digest and 'off' keeps the loop
 * listen-only. Registered by ui-voice into the General section's item slot.
 */
import { useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import { IconChevronDownOutline14, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SpeakReplies } from '../voice-settings.ts'
import type { VoiceKey } from './index.ts'
import type { createSpeakRepliesRowStore } from './settings-store.ts'
import css from './SpeakRepliesRow.module.css'

/** Injected business face: the persisted spoken-replies write. */
export interface SpeakRepliesRowInjected {
  /** Persist the spoken-replies choice. */
  setSpeakReplies: (value: SpeakReplies) => void
}

/** Full component props: runtime share + shared store + locale seat + injected face. */
export type SpeakRepliesRowComponentProps =
  PropsRuntime<'settings.general.item'>
  & PropsStore<ReturnType<typeof createSpeakRepliesRowStore>>
  & PropsLocale<'voice'>
  & InjectFace<SpeakRepliesRowInjected>

const OPTIONS: readonly { id: SpeakReplies; label: VoiceKey }[] = [
  { id: 'on', label: 'speakOn' },
  { id: 'off', label: 'speakOff' },
]

/**
 * Render the spoken-replies preference row.
 * @param props - composed Settings slot props.
 * @returns the row element tree.
 */
export function SpeakRepliesRow({ useStore, setSpeakReplies, t }: SpeakRepliesRowComponentProps) {
  const speakReplies = useStore(state => state.speakReplies)
  const [open, setOpen] = useState(false)
  const selectedLabel: VoiceKey = speakReplies === 'on' ? 'speakOn' : 'speakOff'

  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={css.title}>{t('speakTitle')}</div>
        <div className={css.desc}>{t('speakDescription')}</div>
      </div>
      <Menu
        open={open}
        onClose={() => { setOpen(false) }}
        items={OPTIONS.map(option => ({ id: option.id, label: t(option.label) }))}
        selectedId={speakReplies}
        onSelect={(id) => {
          setOpen(false)
          setSpeakReplies(id as SpeakReplies)
        }}
        align="end"
        portal
        anchor={(
          <button
            type="button"
            className={css.selector}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => { setOpen(value => !value) }}
          >
            {t(selectedLabel)}
            <IconChevronDownOutline14 className={css.chevron} />
          </button>
        )}
      />
    </div>
  )
}
