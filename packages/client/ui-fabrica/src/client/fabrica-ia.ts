/**
 * Wire types and the fetch client for `GET /api/fabrica` — the host status
 * of the workspace factory cycle. Kept local to this package (mirroring the
 * host route's JSON) because the client layer types its own status.
 */

/** Plan progress folded from the workspace FABRICA-PLANO.md checklist. */
export interface FabricaPlanSection {
  readonly present: boolean
  readonly totalSteps: number
  readonly doneSteps: number
  readonly nextStep?: string
}

/** Head excerpt of the running FABRICA-ESTADO.md state file. */
export interface FabricaStateSection {
  readonly present: boolean
  readonly excerpt?: string
}

/** Today-dated steps and the log tail of FABRICA-DIARIO.md. */
export interface FabricaDailySection {
  readonly present: boolean
  readonly stepsToday: number
  readonly entries: readonly string[]
}

/** Head excerpt of the latest FABRICA-RELATORIO.md report. */
export interface FabricaReportSection {
  readonly present: boolean
  readonly excerpt?: string
}

/** Token totals of the attached session (token-meter projection). */
export interface FabricaTokenTotals {
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
}

/** Rotator health as probed by the host status. */
export interface FabricaRotatorHealth {
  readonly ok: boolean
  readonly health?: unknown
  readonly reason?: string
}

/** Complete Fábrica IA status answered by `GET /api/fabrica`. */
export interface FabricaIAStatus {
  readonly plan: FabricaPlanSection
  readonly state: FabricaStateSection
  readonly daily: FabricaDailySection
  readonly report: FabricaReportSection
  readonly tokens?: FabricaTokenTotals
  readonly rotator: FabricaRotatorHealth
}

/**
 * Fetch the Fábrica IA status for a workspace, optionally scoped to a session
 * so token totals ride the session's tokenUsage projection.
 * @param workspaceId - the workspace whose FABRICA-*.md files are read.
 * @param sessionId - current session id; omit when no session is attached.
 * @param signal - aborts the in-flight request with the caller's lifecycle.
 * @returns the parsed status; rejects on a non-2xx answer or network failure.
 */
export const fetchFabricaIAStatus = async (
  workspaceId: string,
  sessionId: string | undefined,
  signal: AbortSignal,
): Promise<FabricaIAStatus> => {
  const params = new URLSearchParams({ workspaceId })
  if (sessionId !== undefined) params.set('sessionId', sessionId)
  const response = await fetch(`/api/fabrica?${String(params)}`, { signal })
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
  return await response.json() as FabricaIAStatus
}
