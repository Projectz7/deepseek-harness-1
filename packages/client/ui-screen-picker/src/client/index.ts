/** Browser machine-access plugin: screen/camera capture buttons beside the mic. */
import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { ScreenControls, type ScreenActions, type ScreenControlsKey, type ScreenDraftImage } from './ScreenControls.tsx'

export const name = 'ui-screen-picker'

export const inject = ['slots', 'locale', 'sessions']

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    screenControls: ScreenControlsKey
  }
}

/** Structural face of the conversation service this plugin reads through `ctx.get('conversation')`. */
interface ConversationAttachmentFace {
  /** Mint browser-owned draft attachments from files (preview + durable File). */
  createDraftImages(files: readonly File[]): readonly ScreenDraftImage[]
  /** Release minted draft attachments (preview URL + composer-object ownership). */
  releaseDraftImages(images: readonly ScreenDraftImage[]): void
  /** Per-session input machine registry; `for` resolves one session's facade. */
  readonly input: { for(actx: ClientContext): ScreenInputFace }
}

/** Structural face of the per-session input machine (addImages only). */
interface ScreenInputFace {
  /** Append ordered image ids to the session draft; busy phases refuse. */
  addImages(ids: readonly string[]): boolean
}

export const apply = (ctx: ClientContext): void => {
  const { slots, locale, sessions } = ctx
  ctx.effect(() => locale.register('screenControls', {
    zh: {
      screen: 'Capturar tela',
      camera: 'Tirar foto da câmera',
      liveHint: 'Tela ao vivo — clique para capturar a imagem',
      stop: 'Parar compartilhamento',
      denied: 'Acesso negado — libere a tela ou a câmera nas permissões do navegador',
      unsupported: 'Seu navegador não suporta esta captura',
      attachFailed: 'Não foi possível anexar a captura — aguarde o envio atual terminar',
      captureFailed: 'A captura falhou — tente novamente',
    },
    en: {
      screen: 'Capturar tela',
      camera: 'Tirar foto da câmera',
      liveHint: 'Tela ao vivo — clique para capturar a imagem',
      stop: 'Parar compartilhamento',
      denied: 'Acesso negado — libere a tela ou a câmera nas permissões do navegador',
      unsupported: 'Seu navegador não suporta esta captura',
      attachFailed: 'Não foi possível anexar a captura — aguarde o envio atual terminar',
      captureFailed: 'A captura falhou — tente novamente',
    },
  }), 'ui-screen-picker: dictionaries')

  // One inject face per registration: the closure resolves the conversation
  // service lazily per call (its boot order stays free) and resolves the
  // session-scope context the input registry's resolver requires.
  slots.inject('conversation.input.right', () => slots.register({
    name: 'conversation.input.right',
    id: 'screen-power',
    order: 6,
    locale: 'screenControls',
    inject: (sessionId: SessionId): ScreenActions => ({
      addDraftImages: (files) => {
        const conversation = ctx.get('conversation') as ConversationAttachmentFace | undefined
        if (conversation === undefined) return null
        if (files.length === 0) return null
        const scope = sessions.scope(sessionId)
        if (scope === undefined) return null
        const input: ScreenInputFace = conversation.input.for(scope)
        const images = conversation.createDraftImages(files)
        if (images.length === 0) return null
        if (!input.addImages(images.map(image => image.id))) {
          conversation.releaseDraftImages(images)
          return null
        }
        return images
      },
      releaseDraftImages: (images) => {
        const conversation = ctx.get('conversation') as ConversationAttachmentFace | undefined
        conversation?.releaseDraftImages(images)
      },
    }),
  }, ScreenControls))
}
