/**
 * Read-only Fábrica IA cycle status folded from the four fixed workspace files.
 * Pure helpers; no service or subscription ownership.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The four fixed file names the factory cycle persists. */
export const FABRICA_FILES = {
  plan: 'FABRICA-PLANO.md',
  state: 'FABRICA-ESTADO.md',
  daily: 'FABRICA-DIARIO.md',
  report: 'FABRICA-RELATORIO.md',
} as const

/** Folded cycle progress. */
export interface FabricaStatus {
  readonly plan: { readonly present: boolean; readonly done: number; readonly total: number; readonly next?: string }
  readonly state: { readonly present: boolean; readonly excerpt?: string }
  readonly daily: { readonly present: boolean; readonly stepsToday: number }
  readonly report: { readonly present: boolean; readonly excerpt?: string }
}

function read(root: string, name: string): string | undefined {
  try {
    return readFileSync(join(root, name), 'utf8')
  } catch {
    return undefined
  }
}

function clip(text: string, limit: number): string {
  const t = text.trim()
  return t.length <= limit ? t : `${t.slice(0, limit - 1)}…`
}

/** Fold one workspace root into a status; every missing file degrades independently. */
export function readFabricaStatus(root: string | undefined): FabricaStatus {
  if (root === undefined || root.length === 0) {
    return {
      plan: { present: false, done: 0, total: 0 },
      state: { present: false },
      daily: { present: false, stepsToday: 0 },
      report: { present: false },
    }
  }
  const plan = read(root, FABRICA_FILES.plan)
  const steps = plan === undefined ? [] : [...plan.matchAll(/^\s*\d+[.)]\s*\[([ xX])]\s*(.+)$/gm)]
  const open = steps.find(step => step[1] === ' ')
  const state = read(root, FABRICA_FILES.state)
  const daily = read(root, FABRICA_FILES.daily)
  const report = read(root, FABRICA_FILES.report)
  return {
    plan: {
      present: plan !== undefined,
      done: steps.filter(step => step[1] !== ' ').length,
      total: steps.length,
      ...open === undefined ? {} : { next: clip(open[2] ?? '', 200) },
    },
    state: {
      present: state !== undefined,
      ...state === undefined || state.trim() === '' ? {} : { excerpt: clip(state, 280) },
    },
    daily: { present: daily !== undefined, stepsToday: daily === undefined ? 0 : (daily.match(/^\s*[-*]\s*\[[xX]/gm) ?? []).length },
    report: {
      present: report !== undefined,
      ...report === undefined || report.trim() === '' ? {} : { excerpt: clip(report, 200) },
    },
  }
}

/** One pt-BR model-visible line, empty when the workspace has no cycle. */
export function formatFabricaContext(status: FabricaStatus): string {
  const parts: string[] = []
  if (status.plan.present) {
    parts.push(`ciclo ${status.plan.done}/${status.plan.total}`)
    if (status.plan.next !== undefined) parts.push(`próxima etapa: "${status.plan.next}"`)
  }
  if (status.state.excerpt !== undefined) parts.push(`estado: "${status.state.excerpt}"`)
  if (status.daily.stepsToday > 0) parts.push(`${status.daily.stepsToday} passos hoje`)
  if (status.report.excerpt !== undefined) parts.push(`relatório: "${status.report.excerpt}"`)
  return parts.length === 0 ? '' : `Fábrica IA — ${parts.join('; ')}.`
}
