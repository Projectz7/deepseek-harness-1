/** Dedicated Settings page for Jarvis add-ons. */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'

export type JarvisSectionProps =
  & PropsRuntime<'settings.section'>
  & PropsLocale<'jarvis'>

export function JarvisSection({ t }: JarvisSectionProps) {
  return (
    <section className={css.section}>
      <h3 className={css.title}>{t('title')}</h3>
      <p className={css.body}>{t('settingsBody')}</p>
    </section>
  )
}
