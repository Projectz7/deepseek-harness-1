/** i18n namespace shared by every listen widget string. */
export const NS = 'listen'

/** English-catalog strings for the listen widget; the shipped product renders pt-BR owner copy. */
export const en = {
  'listen': 'Ouvir',
  'stop': 'Parar',
  'unsupported': 'Navegador sem suporte a síntese de voz',
} as const

/** Keys every listen locale must provide. */
export type ListenKey = keyof typeof en

/** Chinese-catalog strings for the listen widget; mirrors the `en` keys. */
export const zh: Record<ListenKey, string> = {
  'listen': 'Ouvir',
  'stop': 'Parar',
  'unsupported': 'Navegador sem suporte a síntese de voz',
}
