/** Locale dictionary of the `jarvis` namespace. */
export type JarvisKey = 'title' | 'nav' | 'settingsBody' | 'button' | 'panelTitle' | 'panelBody' | 'empty' | 'workspace' | 'session' | 'state' | 'none' | 'busy' | 'idle' | 'showProgress' | 'cycleLabel' | 'noCycle' | 'voice' | 'voiceLabel' | 'voiceOnLabel' | 'voiceListening' | 'voiceSpeaking' | 'voiceOn' | 'voiceOff' | 'screen' | 'screenTitle' | 'screenBody' | 'capturing' | 'noImage' | 'screenError' | 'generate' | 'generationTitle' | 'promptPlaceholder' | 'generateAction' | 'generating' | 'generationError' | 'sendChat' | 'sentChat' | 'chatUnavailable'

const PT_BR = {
  title: 'Jarvis',
  nav: 'Jarvis',
  settingsBody: 'Recursos adicionais do assistente. Esta seção é isolada das configurações nativas.',
  button: 'Ações Jarvis',
  panelTitle: 'Fábrica IA',
  panelBody: 'Status do ciclo e ações rápidas aparecem aqui.',
  empty: 'Nenhuma ação ativa no momento.',
  idle: 'Livre',
  busy: 'Ocupada',
  none: '—',
  state: 'Estado',
  session: 'Sessão',
  workspace: 'Workspace',
  showProgress: 'Mostrar progresso da Fábrica no painel',
  cycleLabel: 'Ciclo atual',
  noCycle: 'sem ciclo ativo',
  voice: 'Conversa por voz',
  voiceLabel: 'Falar',
  voiceOnLabel: 'Ouvindo',
  voiceListening: 'Ouvindo…',
  voiceSpeaking: 'Falando…',
  voiceOn: 'Voz ligada — clique para desligar',
  voiceOff: 'Ligar conversa por voz',
  screen: 'Capturar tela',
  screenTitle: 'Tela capturada',
  screenBody: 'A captura aparece aqui.',
  capturing: 'Capturando…',
  noImage: 'Sem imagem.',
  screenError: 'Não foi possível capturar a tela.',
  generate: 'Gerar imagem',
  generationTitle: 'Geração de imagem',
  promptPlaceholder: 'Descreva a imagem',
  generateAction: 'Gerar',
  generating: 'Gerando…',
  generationError: 'Não foi possível gerar a imagem.',
  sendChat: 'Enviar no chat',
  sentChat: 'Imagem anexada ao compositor.',
  chatUnavailable: 'Compositor indisponível.',
} as const satisfies Record<JarvisKey, string>

export const JARVIS_DICTIONARIES = { zh: PT_BR, en: PT_BR } as const

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Jarvis add-on copy. */
    jarvis: JarvisKey
  }
}
