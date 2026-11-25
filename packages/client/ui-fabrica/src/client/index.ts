/**
 * Fábrica widget plugin, browser half: registers the `fabrica` locale
 * namespace and the panel into the shell overlay slot (ui-layout declares
 * `'shell.overlay'`; this contribution composes beside any other overlay
 * occupants).
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ui-layout SlotMap merge (the shell.overlay entry).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { FabricaPanel } from './FabricaPanel.tsx'
import { FABRICA_DICTIONARIES } from './locales.ts'
import type { FabricaKey } from './locales.ts'

export const name = 'ui-fabrica'

export const inject = ['slots', 'locale']

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    fabrica: FabricaKey
  }
}

export const apply = (ctx: ClientContext): void => {
  const { slots, locale } = ctx
  ctx.effect(() => locale.register('fabrica', FABRICA_DICTIONARIES), 'ui-fabrica: dictionaries')
  slots.inject('shell.overlay', () => slots.register({
    name: 'shell.overlay',
    id: 'ui-fabrica',
    order: 10,
    locale: 'fabrica',
  }, FabricaPanel))
}
