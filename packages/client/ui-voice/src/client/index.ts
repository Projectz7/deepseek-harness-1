import type { BoundActions } from '@deepseek-ai/dsh-client-ui-slots'
import type { ClientContext, SessionId, SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.right entry).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the ui-settings SlotMap merge (the general.item entry).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { VoiceControls } from './VoiceControls.tsx'
import { NeuralVoiceRow } from './NeuralVoiceRow.tsx'
import { SpeakRepliesRow } from './SpeakRepliesRow.tsx'
import type { SpeakRepliesRowInjected } from './SpeakRepliesRow.tsx'
import { createNeuralRowStore, createSpeakRepliesRowStore } from './settings-store.ts'
import { VoicePreferences, type NeuralVoicePreference } from './voice-preferences.ts'
import {
  DEFAULT_SPEAK_REPLIES, SPEAK_REPLIES_FIELD, VOICE_SETTINGS_NAMESPACE,
  type SpeakReplies, type VoiceSettings,
} from '../voice-settings.ts'

export const name = 'ui-voice'

export const inject = ['slots', 'locale', 'sessions', 'settingsScope']

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    voice: VoiceKey
  }
}

/** Locale dictionary keys of the `voice` namespace (pt-BR copy in both maps). */
export type VoiceKey =
  | 'voice' | 'noMic' | 'denied' | 'nudge' | 'standby' | 'working'
  | 'neuralTitle' | 'neuralDescription' | 'neuralOn' | 'neuralOff'
  | 'speakTitle' | 'speakDescription' | 'speakOn' | 'speakOff'

/** Inject face: the voice loop sends heard speech through the session and reads the neural preference. */
export interface VoiceActions {
  sendText(text: string): void
  /** Bare reactive facts the renderer binds (useNeuralVoice). */
  readonly hooks: { readonly neuralVoice: SnapshotStore<NeuralVoicePreference> }
}

export const apply = (ctx: ClientContext): void => {
  const { slots, locale, sessions } = ctx
  ctx.effect(() => locale.register('voice', {
    zh: {
      voice: 'Conversa por voz',
      noMic: 'Voz indisponível neste navegador',
      denied: 'Microfone bloqueado. Libere a permissão e tente de novo.',
      nudge: 'Estou ouvindo. Quer que eu detalhe o resultado, avance para a próxima etapa ou tente outra abordagem?',
      standby: 'Vou ficar em espera. Toque no microfone quando precisar.',
      working: 'Entendi, vou cuidar disso.',
      neuralTitle: 'Voz neural (gratuita)',
      neuralDescription: 'As falas são sintetizadas pelo serviço gratuito da Edge no host; quando ele falha, a voz do navegador assume automaticamente.',
      neuralOn: 'Voz neural',
      neuralOff: 'Voz do navegador',
      speakTitle: 'Falar respostas',
      speakDescription: 'Com a conversa por voz ativa, lê em voz alta o resumo de cada resposta.',
      speakOn: 'Falando',
      speakOff: 'Silencioso',
    },
    en: {
      voice: 'Conversa por voz',
      noMic: 'Voz indisponível neste navegador',
      denied: 'Microfone bloqueado. Libere a permissão e tente de novo.',
      nudge: 'Estou ouvindo. Quer que eu detalhe o resultado, avance para a próxima etapa ou tente outra abordagem?',
      standby: 'Vou ficar em espera. Toque no microfone quando precisar.',
      working: 'Entendi, vou cuidar disso.',
      neuralTitle: 'Voz neural (gratuita)',
      neuralDescription: 'As falas são sintetizadas pelo serviço gratuito da Edge no host; quando ele falha, a voz do navegador assume automaticamente.',
      neuralOn: 'Voz neural',
      neuralOff: 'Voz do navegador',
      speakTitle: 'Falar respostas',
      speakDescription: 'Com a conversa por voz ativa, lê em voz alta o resumo de cada resposta.',
      speakOn: 'Falando',
      speakOff: 'Silencioso',
    },
  }), 'ui-voice: dictionaries')

  const host = ctx.settingsScope.bind<VoiceSettings>({ namespace: VOICE_SETTINGS_NAMESPACE })
  const preferences = new VoicePreferences(ctx, host)

  // Spoken-replies mirrors: the durable value lives in the settings scope;
  // each registration owns a store handle (one handle, one scope — the
  // composer toggle is session-scoped, the settings row root-scoped) plus
  // a scope subscription writing that registration's live instance, so no
  // scope event is lost before first render.
  const speakMirror = (): {
    store: ReturnType<typeof createSpeakRepliesRowStore>
    adopt: (actions: BoundActions<ReturnType<typeof createSpeakRepliesRowStore>>) => void
  } => {
    const store = createSpeakRepliesRowStore()
    let bound: BoundActions<typeof store> | undefined
    const sync = (): void => {
      const snapshot = host.getSnapshot()
      if (snapshot.status !== 'ready' || snapshot.revision === undefined) return
      bound?.sync(snapshot.value?.speakReplies ?? DEFAULT_SPEAK_REPLIES, snapshot.revision)
    }
    ctx.effect(() => host.subscribe(sync), 'ui-voice: spoken-replies mirror')
    const adopt = (actions: BoundActions<typeof store>): void => {
      bound = actions
      sync()
    }
    return { store, adopt }
  }
  const speakToggle = speakMirror()
  const speakRow = speakMirror()
  const setSpeakReplies = (value: SpeakReplies): void => {
    void host.set(SPEAK_REPLIES_FIELD, value)
  }

  slots.inject('conversation.input.right', () => slots.register({
    name: 'conversation.input.right',
    id: 'voice',
    order: 5,
    locale: 'voice',
    store: speakToggle.store,
    inject: (sessionId: SessionId, actions: BoundActions<ReturnType<typeof createSpeakRepliesRowStore>>): VoiceActions => {
      speakToggle.adopt(actions)
      return {
        sendText: (text: string) => {
          const session = sessions.binding(sessionId)?.session
          if (session === undefined) return
          void session.prompt([{ type: 'text', text }], 'queue')
        },
        hooks: { neuralVoice: preferences.preference },
      }
    },
  }, VoiceControls))

  // Spoken-replies row in the settings General section: 'on' speaks each
  // finished turn's digest while the voice loop is on; 'off' keeps the loop
  // listen-only (mic still reopens after every turn).
  slots.inject('settings.general.item', () => slots.register({
    name: 'settings.general.item',
    id: 'voice-speak-replies',
    order: 15,
    store: speakRow.store,
    locale: 'voice',
    inject: (actions: BoundActions<ReturnType<typeof createSpeakRepliesRowStore>>): SpeakRepliesRowInjected => {
      speakRow.adopt(actions)
      return { setSpeakReplies }
    },
  }, SpeakRepliesRow))

  // Neural preference row in the settings General section: the store mirrors
  // the preference snapshot; the scope listener is the only writer.
  const store = createNeuralRowStore()
  let bound: BoundActions<typeof store> | undefined
  const sync = (): void => {
    bound?.sync(preferences.preference.getSnapshot().neural, preferences.revisionNow())
  }
  ctx.effect(() => preferences.preference.subscribe(sync), 'ui-voice: neural row sync')
  const injected = (actions: BoundActions<typeof store>) => {
    bound = actions
    sync()
    return { setNeural: (neural: boolean) => { preferences.setNeural(neural) } }
  }
  slots.inject('settings.general.item', () => slots.register({
    name: 'settings.general.item',
    id: 'neural-voice',
    order: 30,
    store,
    locale: 'voice',
    inject: injected,
  }, NeuralVoiceRow))
}
