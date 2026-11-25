/**
 * Host-side Fábrica IA status: parses the per-workspace factory-cycle files the
 * fabrica preset's workers write (numbered `[ ]`/`[x]` plan steps in
 * FABRICA-PLANO.md, free-prose state in FABRICA-ESTADO.md, dated log sections
 * in FABRICA-DIARIO.md, and the completion-only FABRICA-RELATORIO.md), probes
 * the pinned model-key rotator's read-only health endpoint, and the caller
 * folds the open session's token-meter totals. The files are model-written
 * Markdown, so every parser is tolerant: a section that cannot be parsed
 * degrades to its empty form instead of failing the status, and a missing
 * file reads as `present: false`.
 * @module
 */

import { readFile } from 'node:fs/promises'
import type { FabricaDailySection, FabricaPlanSection, FabricaReportSection, FabricaRotatorHealth, FabricaStateSection } from './api/fabrica.ts'

/**
 * The four fixed file names of the fabrica protocol at the workspace root.
 * The status reader reads no other name, and only under a registered workspace root.
 */
export const FABRICA_FILE_NAMES = {
  plan: 'FABRICA-PLANO.md',
  state: 'FABRICA-ESTADO.md',
  daily: 'FABRICA-DIARIO.md',
  report: 'FABRICA-RELATORIO.md',
} as const

/** Excerpt lengths: enough for the widget, bounded for the JSON response. */
const EXCERPT_LIMITS = {
  state: 600,
  report: 400,
  logEntry: 160,
  logEntries: 6,
} as const

/**
 * The rotator's read-only health endpoint the widget panel polls. The pinned
 * local key rotator deployment default; deployments relocate it through the
 * gateway Config field.
 */
export const DEFAULT_FABRICA_ROTATOR_HEALTH_URL = 'http://127.0.0.1:3082/health'

/** Plan section answered while the workspace has no plan file. */
export const EMPTY_FABRICA_PLAN: FabricaPlanSection = { present: false, totalSteps: 0, doneSteps: 0 }

/** State section answered while the workspace has no state file. */
export const EMPTY_FABRICA_STATE: FabricaStateSection = { present: false }

/** Daily section answered while the workspace has no dated log. */
export const EMPTY_FABRICA_DAILY: FabricaDailySection = { present: false, stepsToday: 0, entries: [] }

/** Report section answered while the directive has not completed yet. */
export const EMPTY_FABRICA_REPORT: FabricaReportSection = { present: false }

/**
 * Local calendar date as `yyyy-mm-dd`: the daily log's dated sections are
 * written in the workspace's local day, not UTC.
 * @param date - the moment to label.
 * @returns the local date in ISO `yyyy-mm-dd` form.
 */
export function localDateIso(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Probe timeout for the rotator health endpoint; a hung rotator must not
 * hold the status read (or the widget's fetch) open.
 */
const ROTATOR_PROBE_TIMEOUT_MS = 2_000

/** One Fábrica workspace-state file read: undefined when the file does not exist. */
export type FabricaFileReader = (path: string, signal: AbortSignal) => Promise<string | undefined>

/**
 * Default file reader: the fixed names under the workspace root; a missing
 * file reads as undefined, every other failure propagates to the 500 path.
 * @param path - absolute file path.
 * @param signal - cancellation for the read.
 * @returns the UTF-8 text, or undefined when the file is absent.
 */
export const readFabricaFile: FabricaFileReader = async (path, signal) => {
  try {
    return await readFile(path, { encoding: 'utf8', signal })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/**
 * Fold plan progress from the numbered plan: one step per line with a
 * `[ ]`/`[x]` status, as the fabrica tool contract dictates.
 * @param text - FABRICA-PLANO.md content.
 * @returns step counts plus the first unfinished step text.
 */
export function parsePlanProgress(text: string): FabricaPlanSection {
  const steps = [...text.matchAll(/^\s*\d+[.)]\s*\[([ xX])]\s*(.+)$/gm)]
  const doneSteps = steps.filter(step => step[1] !== ' ').length
  const open = steps.find(step => step[1] === ' ')
  const nextStep = open?.[2]?.trim().slice(0, EXCERPT_LIMITS.logEntry)
  return {
    present: true,
    totalSteps: steps.length,
    doneSteps,
    ...nextStep === undefined ? {} : { nextStep },
  }
}

/**
 * Fold the running state: the head excerpt of "what remains so a new
 * session resumes alone".
 * @param text - FABRICA-ESTADO.md content.
 * @returns the trimmed head excerpt.
 */
export function parseStateExcerpt(text: string): FabricaStateSection {
  const trimmed = text.trim()
  return { present: true, ...trimmed === '' ? {} : { excerpt: trimmed.slice(0, EXCERPT_LIMITS.state) } }
}

/**
 * Fold today's log: the dated section matching today's ISO date, plus the
 * most recent non-empty lines as the "latest reports" tail.
 * @param text - FABRICA-DIARIO.md content.
 * @param todayIso - `yyyy-mm-dd` local date of the request.
 * @returns checkbox steps inside today's section and the log tail.
 */
export function parseDailySteps(text: string, todayIso: string): FabricaDailySection {
  const lines = text.split(/\r?\n/)
  const dated = /^.*\d{4}-\d{2}-\d{2}/
  const todayStart = lines.findIndex(line => dated.test(line) && line.includes(todayIso))
  let sectionEnd = lines.length
  for (let i = todayStart + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line !== undefined && dated.test(line)) {
      sectionEnd = i
      break
    }
  }
  const stepsToday = todayStart === -1
    ? 0
    : lines.slice(todayStart, sectionEnd).filter(line => /^\s*[-*]\s*\[[xX]/.test(line)).length
  const entries = lines
    .map(line => line.trim())
    .filter(line => line !== '')
    .slice(-EXCERPT_LIMITS.logEntries)
    .map(line => line.slice(0, EXCERPT_LIMITS.logEntry))
  return { present: true, stepsToday, entries }
}

/**
 * Fold the completion report's head excerpt.
 * @param text - FABRICA-RELATORIO.md content.
 * @returns the trimmed head excerpt.
 */
export function parseReportExcerpt(text: string): FabricaReportSection {
  const trimmed = text.trim()
  return { present: true, ...trimmed === '' ? {} : { excerpt: trimmed.slice(0, EXCERPT_LIMITS.report) } }
}

/** One rotator health probe: URL plus the caller's cancellation. */
export type FabricaRotatorProbe = (url: string, signal: AbortSignal) => Promise<FabricaRotatorHealth>

/**
 * Default rotator health probe: one GET with a bounded timeout; any non-2xx,
 * network, or timeout failure answers `ok: false` with a short reason.
 * @param url - the rotator's read-only health endpoint.
 * @param signal - cancellation from the status request.
 * @returns the parsed health body on 2xx, or the failure reason.
 */
export const probeFabricaRotator: FabricaRotatorProbe = async (url, signal) => {
  const timeout = AbortSignal.timeout(ROTATOR_PROBE_TIMEOUT_MS)
  const composite = AbortSignal.any([signal, timeout])
  try {
    const response = await fetch(url, { signal: composite })
    if (!response.ok) return { ok: false, reason: `HTTP ${String(response.status)}` }
    return { ok: true, health: await response.json() }
  } catch (error) {
    if (signal.aborted) throw error
    const reason = error instanceof Error ? error.name : String(error)
    return { ok: false, reason: `rotator inacessível (${reason})` }
  }
}
