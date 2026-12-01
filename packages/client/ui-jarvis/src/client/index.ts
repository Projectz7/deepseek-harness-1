/** Browser half: two additive surfaces, no changes to existing slots. */
import type { Context } from '@deepseek-ai/cordis'
// Type-only: pulls the locale and slot Context merges into this client face.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the composer slot this add-on contributes to.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import { VoiceButton } from './VoiceButton.tsx'
import { ScreenButton } from './ScreenButton.tsx'
import { GenerationButton } from './GenerationButton.tsx'
import { JARVIS_DICTIONARIES } from './locales.ts'
import { JarvisSection } from './JarvisSection.tsx'
import { JarvisButton } from './JarvisButton.tsx'

export const name = 'client-ui-jarvis'
export const inject = ['slots', 'locale', 'conversation']

export function apply(ctx: Context): void {
  const send = async (text: string): Promise<void> => { await ctx.conversation.send(text) }
  ctx.effect(() => ctx.locale.register('jarvis', JARVIS_DICTIONARIES), 'ui-jarvis: dictionaries')
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'jarvis',
    order: 90,
    label: () => ctx.locale.bind('jarvis')('nav'),
    locale: 'jarvis',
  }, JarvisSection))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'jarvis',
    order: 90,
    locale: 'jarvis',
  }, JarvisButton))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'jarvis-voice',
    order: 85,
    locale: 'jarvis',
    inject: () => ({ sendText: send }),
  }, VoiceButton))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'jarvis-screen',
    order: 80,
    locale: 'jarvis',
  }, ScreenButton))
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right',
    id: 'jarvis-generation',
    order: 75,
    locale: 'jarvis',
  }, GenerationButton))
}
