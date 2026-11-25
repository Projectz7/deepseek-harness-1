/**
 * Locale dictionary of the `fabrica` namespace: pt-BR product copy carried
 * in both maps (the product language is Brazilian Portuguese for this
 * widget, per the factory-mode directive).
 */

/** Locale dictionary keys of the `fabrica` namespace. */
export type FabricaKey =
  | 'fabrica' | 'open' | 'close' | 'refresh' | 'loading' | 'noWorkspace' | 'fetchError'
  | 'cycle' | 'nextStep' | 'running' | 'stepsToday' | 'reports' | 'tokens'
  | 'inputTokens' | 'outputTokens' | 'cacheRead' | 'cacheWrite' | 'rotator'
  | 'rotatorOk' | 'rotatorDown' | 'absent' | 'noReports'

const FABRICA_PT_BR = {
  fabrica: 'Fábrica IA',
  open: 'Abrir o painel da Fábrica IA',
  close: 'Fechar',
  refresh: 'Atualizar',
  loading: 'Buscando o estado da Fábrica IA…',
  noWorkspace: 'Nenhum workspace aberto ainda.',
  fetchError: 'Não consegui ler o estado da Fábrica IA.',
  cycle: 'Ciclo atual (plano)',
  nextStep: 'Próxima etapa',
  running: 'Estado em execução',
  stepsToday: 'Passos concluídos hoje',
  reports: 'Últimos relatórios',
  tokens: 'Tokens gastos (sessão)',
  inputTokens: 'Entrada sem cache',
  outputTokens: 'Saída',
  cacheRead: 'Leitura de cache',
  cacheWrite: 'Escrita de cache',
  rotator: 'Rotator de chaves',
  rotatorOk: 'Operacional',
  rotatorDown: 'Fora do ar',
  absent: 'Sem dados.',
  noReports: 'Sem entradas ainda.',
} as const satisfies Record<FabricaKey, string>

/** Dictionaries registered under the `fabrica` namespace. */
export const FABRICA_DICTIONARIES = {
  zh: FABRICA_PT_BR,
  en: FABRICA_PT_BR,
} as const
