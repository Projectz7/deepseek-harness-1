/**
 * Fábrica IA prompt-context tests: the status folded from the four workspace
 * files and the compact model-visible line, without a live host or filesystem.
 */
import { describe, expect, it } from 'vitest'
import {
  formatFabricaIAContext,
  readFabricaIAStatusSync,
  renderFabricaIAContext,
  type FabricaIAFileReader,
} from '../src/fabrica-ia-context.ts'
import type { FabricaIAStatus } from '../src/api/fabrica.ts'

const BASE: FabricaIAStatus = {
  plan: { present: true, totalSteps: 7, doneSteps: 3, nextStep: 'Etapa 4: revisar o parser' },
  state: { present: true, excerpt: 'Ciclo 2 em andamento.' },
  daily: { present: true, stepsToday: 2, entries: [] },
  report: { present: true, excerpt: 'Bootstrap verde.' },
  rotator: { ok: true },
}

describe('formatFabricaIAContext', () => {
  it('renders one pt-BR line with the cycle, next step, state and today count', () => {
    expect(formatFabricaIAContext(BASE)).toBe(
      'Fábrica IA — ciclo 3/7; próxima etapa: "Etapa 4: revisar o parser"; estado: "Ciclo 2 em andamento."; 2 passos hoje; relatório: "Bootstrap verde.".',
    )
  })

  it('contributes nothing when the workspace has no Fábrica IA state', () => {
    expect(formatFabricaIAContext({
      plan: { present: false, totalSteps: 0, doneSteps: 0 },
      state: { present: false },
      daily: { present: false, stepsToday: 0, entries: [] },
      report: { present: false },
      rotator: { ok: true },
    })).toBe('')
  })

  it('omits absent sections instead of printing empty excerpts', () => {
    expect(formatFabricaIAContext({
      plan: { present: true, totalSteps: 4, doneSteps: 4 },
      state: { present: false },
      daily: { present: true, stepsToday: 0, entries: [] },
      report: { present: false },
      rotator: { ok: true },
    })).toBe('Fábrica IA — ciclo 4/4.')
  })

  it('bounds long excerpts so a workspace file cannot bloat every prompt', () => {
    const line = formatFabricaIAContext({
      ...BASE,
      state: { present: true, excerpt: 'x'.repeat(1000) },
    })
    expect(line.length).toBeLessThan(600)
    expect(line).toContain('…')
  })
})

describe('readFabricaIAStatusSync', () => {
  const files: Record<string, string> = {
    'FABRICA-PLANO.md': '1. [x] Passo 1\n2. [ ] Passo 2: seguir em frente',
    'FABRICA-ESTADO.md': '# Estado\nCiclo 1 em andamento.',
    'FABRICA-DIARIO.md': '## 2026-11-26\n- [x] Feito hoje',
    'FABRICA-RELATORIO.md': 'Relatório final.',
  }
  const reader: FabricaIAFileReader = path => files[path.split('\\').pop() as string]

  it('folds each fixed file into its section', () => {
    const status = readFabricaIAStatusSync('C:\\ws', reader, new Date('2026-11-26T12:00:00Z'))
    expect(status.plan).toEqual({ present: true, totalSteps: 2, doneSteps: 1, nextStep: 'Passo 2: seguir em frente' })
    expect(status.state.excerpt).toContain('Ciclo 1 em andamento')
    expect(status.daily.stepsToday).toBe(1)
    expect(status.report.excerpt).toBe('Relatório final.')
  })

  it('degrades missing files to empty sections', () => {
    const status = readFabricaIAStatusSync('C:\\ws', () => undefined)
    expect(formatFabricaIAContext(status)).toBe('')
  })
})

describe('renderFabricaIAContext', () => {
  it('contributes nothing without a session workspace', () => {
    expect(renderFabricaIAContext(undefined)).toBe('')
    expect(renderFabricaIAContext('')).toBe('')
  })
})
