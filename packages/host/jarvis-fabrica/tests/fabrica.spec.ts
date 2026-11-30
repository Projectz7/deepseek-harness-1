/** Fábrica IA add-on: file folding and model-visible status line. */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatFabricaContext, readFabricaStatus } from '../src/fabrica.ts'

function workspace(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'jarvis-fabrica-'))
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content)
  return root
}

describe('readFabricaStatus', () => {
  it('folds the four fixed files into a compact status', () => {
    const root = workspace({
      'FABRICA-PLANO.md': '1. [x] Passo 1\n2. [ ] Passo 2: revisar parser',
      'FABRICA-ESTADO.md': 'Ciclo 2 em andamento.',
      'FABRICA-DIARIO.md': '- [x] Feito hoje',
      'FABRICA-RELATORIO.md': 'Bootstrap verde.',
    })
    const status = readFabricaStatus(root)
    expect(status.plan).toMatchObject({ present: true, done: 1, total: 2 })
    expect(status.plan.next).toContain('revisar parser')
    expect(status.daily.stepsToday).toBe(1)
    expect(status.report.excerpt).toBe('Bootstrap verde.')
  })

  it('degrades every missing file to an absent section', () => {
    const status = readFabricaStatus(undefined)
    expect(formatFabricaContext(status)).toBe('')
  })
})

describe('formatFabricaContext', () => {
  it('renders one pt-BR line and clips long excerpts', () => {
    const root = workspace({
      'FABRICA-PLANO.md': `1. [x] ${'x'.repeat(400)}`,
      'FABRICA-ESTADO.md': 'y'.repeat(1000),
    })
    const line = formatFabricaContext(readFabricaStatus(root))
    expect(line).toContain('Fábrica IA —')
    expect(line).toContain('ciclo 1/1')
    expect(line.length).toBeLessThan(600)
  })
})
