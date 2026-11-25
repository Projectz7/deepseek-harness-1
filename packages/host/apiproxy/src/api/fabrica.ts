/**
 * fabrica domain contract: the Fábrica IA workspace status, keyed to the
 * voice/downloads family of host-only GET channels. No wire envelope: the
 * carrier's GET route answers the JSON status directly, and the browser
 * `IApiClient` never exposes it. Id brand cast points: sessions.schema (see
 * the note there).
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from './workspace.ts'

/** Plan-progress section: the cycle state folded from FABRICA-PLANO.md. */
export interface FabricaPlanSection {
  /** False while the workspace has no plan file (no cycle started yet). */
  present: boolean
  /** Numbered plan steps parsed from the file. */
  totalSteps: number
  /** Steps already marked `[x]`. */
  doneSteps: number
  /** First unfinished step text, trimmed; absent when every step is done. */
  nextStep?: string
}

/** Running-state section: the free-prose tail of FABRICA-ESTADO.md. */
export interface FabricaStateSection {
  /** False while the workspace has no state file. */
  present: boolean
  /** Head excerpt of "what remains so a new session resumes alone". */
  excerpt?: string
}

/** Daily-log section: today's dated entries from FABRICA-DIARIO.md. */
export interface FabricaDailySection {
  /** False while the workspace has no daily log. */
  present: boolean
  /** Checkbox steps recorded under today's dated section. */
  stepsToday: number
  /** Most recent non-empty log lines, oldest first. */
  entries: string[]
}

/** Final-report section: FABRICA-RELATORIO.md, present only once a directive completes. */
export interface FabricaReportSection {
  /** False until the factory writes the completion report. */
  present: boolean
  /** Head excerpt of the report. */
  excerpt?: string
}

/** Token-meter totals of the open session's `tokenUsage` projection. */
export interface FabricaTokenTotals {
  uncachedInputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

/** Read-only health of the pinned model-key rotator. */
export interface FabricaRotatorHealth {
  ok: boolean
  /** Parsed health body when the probe answered 2xx. */
  health?: unknown
  /** Short failure reason (offline, timeout, non-2xx). */
  reason?: string
}

/** The whole Fábrica IA status: every section degrades independently. */
export interface FabricaIAStatus {
  plan: FabricaPlanSection
  state: FabricaStateSection
  daily: FabricaDailySection
  report: FabricaReportSection
  tokens?: FabricaTokenTotals
  rotator: FabricaRotatorHealth
}

/**
 * Host-only factory-state surface (no wire envelope; absent from IApiClient).
 */
export interface FabricaApi {
  /**
   * Read one workspace's Fábrica IA cycle: plan progress, running state,
   * today's log, the completion report, the open session's token totals,
   * and the rotator's health. Files are read only under the registered
   * workspace root, and only the four fixed FABRICA-*.md names.
   * @param request - the registered workspace id plus the optionally open
   * session whose token-meter totals ride along.
   * @param signal - cancellation for the file reads and the rotator probe.
   * @returns the application/json status response; an unknown workspace
   * answers 404.
   */
  status(request: { workspaceId: WorkspaceId; sessionId?: SessionId | undefined }, signal: AbortSignal): Promise<Response>
}
