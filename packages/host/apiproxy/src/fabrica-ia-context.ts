/**
 * Host-side Fábrica IA status for the system prompt. The Talker speaks the
 * cycle progress in its `Fala:` line and the Thinker carries the same fact when
 * it delegates, without either one reading the workspace files itself.
 *
 * Prompt contexts are evaluated synchronously, so the four fixed files are
 * read with `readFileSync`. Every failure degrades to no contribution; a workspace
 * without Fábrica IA state adds nothing to the prompt.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FabricaIAStatus } from './api/fabrica.ts'
import {
  EMPTY_FABRICA_DAILY,
  EMPTY_FABRICA_PLAN,
  EMPTY_FABRICA_REPORT,
  EMPTY_FABRICA_STATE,
  FABRICA_FILE_NAMES,
  localDateIso,
  parseDailySteps,
  parsePlanProgress,
  parseReportExcerpt,
  parseStateExcerpt,
} from './fabrica-ia.ts'

/** Synchronous reader for one workspace file; absent when the file is missing or unreadable. */
export type FabricaIAFileReader = (path: string) => string | undefined

const readFsFile: FabricaIAFileReader = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

const MAX_EXCERPT_CHARS = 280
const MAX_STEP_CHARS = 200

function clip(text: string, limit: number): string {
  const trimmed = text.trim()
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit - 1)}…`
}

/**
 * Fold the four fixed Fábrica IA files under a workspace root into one status.
 * @param root - absolute workspace root (the session's cwd).
 * @param read - injectable reader; defaults to synchronous filesystem reads.
 * @param today - clock used to select today's dated diary section.
 * @returns the read-only status, with each missing file at its empty form.
 */
export function readFabricaIAStatusSync(
  root: string,
  read: FabricaIAFileReader = readFsFile,
  today: Date = new Date(),
): FabricaIAStatus {
  const planText = read(join(root, FABRICA_FILE_NAMES.plan))
  const stateText = read(join(root, FABRICA_FILE_NAMES.state))
  const dailyText = read(join(root, FABRICA_FILE_NAMES.daily))
  const reportText = read(join(root, FABRICA_FILE_NAMES.report))
  const todayIso = localDateIso(today)
  return {
    plan: planText === undefined ? EMPTY_FABRICA_PLAN : parsePlanProgress(planText),
    state: stateText === undefined ? EMPTY_FABRICA_STATE : parseStateExcerpt(stateText),
    daily: dailyText === undefined ? EMPTY_FABRICA_DAILY : parseDailySteps(dailyText, todayIso),
    report: reportText === undefined ? EMPTY_FABRICA_REPORT : parseReportExcerpt(reportText),
    rotator: { ok: true },
  }
}

/**
 * Render the compact model-visible Fábrica IA context line.
 * @param status - status folded from the workspace files.
 * @returns one pt-BR line, or an empty string when the workspace has no state.
 */
export function formatFabricaIAContext(status: FabricaIAStatus): string {
  const parts: string[] = []
  if (status.plan.present) {
    parts.push(`ciclo ${String(status.plan.doneSteps)}/${String(status.plan.totalSteps)}`)
    if (status.plan.nextStep !== undefined) {
      parts.push(`próxima etapa: "${clip(status.plan.nextStep, MAX_STEP_CHARS)}"`)
    }
  }
  if (status.state.present && status.state.excerpt !== undefined) {
    parts.push(`estado: "${clip(status.state.excerpt, MAX_EXCERPT_CHARS)}"`)
  }
  if (status.daily.present && status.daily.stepsToday > 0) {
    parts.push(`${String(status.daily.stepsToday)} passos hoje`)
  }
  if (status.report.present && status.report.excerpt !== undefined) {
    parts.push(`relatório: "${clip(status.report.excerpt, MAX_STEP_CHARS)}"`)
  }
  return parts.length === 0 ? '' : `Fábrica IA — ${parts.join('; ')}.`
}

/**
 * Render the context for one assembly from a session's workspace root.
 * @param cwd - absolute session cwd, or undefined when no session is attached.
 * @returns the context line, or an empty string when there is no workspace or state.
 */
export function renderFabricaIAContext(cwd: string | undefined): string {
  return cwd === undefined || cwd.length === 0 ? '' : formatFabricaIAContext(readFabricaIAStatusSync(cwd))
}
