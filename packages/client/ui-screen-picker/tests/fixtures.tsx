/** Shared spec fixtures for the ScreenControls component suite. */
import type { ScreenControlsKey } from '../src/client/ScreenControls.tsx'

/** Session id fixture (any opaque id works; the suite fakes the scope). */
export const SCREEN_SID = 'ses-screen-controls-fixture'

/** The full `screenControls` dictionary, verbatim from the plugin registration. */
export const COPY: Record<ScreenControlsKey, string> = {
  screen: 'Capturar tela',
  camera: 'Tirar foto da câmera',
  liveHint: 'Tela ao vivo — clique para capturar a imagem',
  stop: 'Parar compartilhamento',
  denied: 'Acesso negado — libere a tela ou a câmera nas permissões do navegador',
  unsupported: 'Seu navegador não suporta esta captura',
  attachFailed: 'Não foi possível anexar a captura — aguarde o envio atual terminar',
  captureFailed: 'A captura falhou — tente novamente',
}

/** One real File the addDraftImages stub can receive. */
export const EMPTY_IMAGE = new File([new Uint8Array([137, 80, 78, 71])], 'captura-fixture.png', { type: 'image/png' })
