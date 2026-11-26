// Download-style progress math for the running turn readout: tokens emitted
// so far against the model's output ceiling, rolling tokens-per-second over a
// fixed window, and the remaining-time estimate that follows from them.
// Estimates are display-only: the host's durable token accounting (token-meter)
// stays the authority for settled steps.

import type { AssistantBlock } from '@deepseek-ai/dsh-client-runtime/client'

/**
 * Display ceiling of one assistant response's output tokens. The client has no
 * per-model maxTokens channel, so the readout estimates against this fallback
 * until a real per-model value reaches the snapshot contract.
 */
export const OUTPUT_CEILING_TOKENS = 16_384

/** Chars per generated token; the standard ~4 approximation for prose. */
const TOKEN_CHARS = 4

/** Rolling window over which tokens-per-second is averaged. */
export const SPEED_WINDOW_MS = 10_000

/** Below this measured span the window is too short to trust as a rate. */
const MIN_WINDOW_SPAN_MS = 2_000

/** One rolling window sample: chars emitted at a wall-clock instant. */
export interface ProgressSample {
  readonly atMs: number
  readonly chars: number
}

/** Derived readout for the running turn panel. */
export interface StreamProgress {
  /** Generated tokens so far, text and reasoning combined. */
  readonly tokensSoFar: number
  /** Rolling decode rate over the window; 0 while unmeasurable. */
  readonly tokensPerSecond: number
  /** tokensSoFar against the ceiling, clamped to 0–99 until the node settles. */
  readonly percent: number
  /** Remaining-time estimate at the rolling rate; null while unmeasurable. */
  readonly etaMs: number | null
}

/**
 * Sum generated chars of one assistant lifecycle — visible prose plus
 * reasoning, both of which the decode path produced.
 * @param blocks - assistant content blocks.
 * @returns total generated character count.
 */
export function assistantGeneratedChars(blocks: readonly AssistantBlock[]): number {
  let chars = 0
  for (const block of blocks) {
    if (block.kind === 'text' || block.kind === 'reasoning') chars += block.text.length
  }
  return chars
}

/**
 * Chars of the newest assistant node when it is still streaming; 0 whenever
 * the turn is between steps (tool execution, first-token wait) or the newest
 * assistant has settled. Scans at most the trailing few keys, never the full
 * node map.
 * @param order - chat node order keys.
 * @param nodes - keyed node map from the conversation snapshot.
 * @returns streaming char count, or 0 when no node is streaming.
 */
export function runningAssistantChars(
  order: readonly string[],
  nodes: { readonly get: (key: string) => { readonly kind: string; readonly data: unknown } | undefined },
): number {
  for (let i = order.length - 1; i >= 0 && i >= order.length - 8; i--) {
    const key = order[i]
    if (key === undefined) continue
    const node = nodes.get(key)
    if (node === undefined || node.kind !== 'assistant-step') continue
    const data = node.data as { status?: string; blocks?: readonly AssistantBlock[] }
    if (data.status !== 'running') return 0
    return assistantGeneratedChars(data.blocks ?? [])
  }
  return 0
}

/**
 * Derive the readout from rolling samples plus the current reading. The rate
 * spans from the oldest sample still inside the window; with no trustworthy
 * span the rate and ETA stay unmeasurable while the token count still shows.
 * @param params - window samples, the current reading, and the display ceiling.
 * @returns the display readout.
 */
export function streamProgress(params: {
  samples: readonly ProgressSample[]
  nowMs: number
  nowChars: number
  ceilingTokens: number
}): StreamProgress {
  const tokensSoFar = Math.round(params.nowChars / TOKEN_CHARS)
  const percent = percentOf(tokensSoFar, params.ceilingTokens)
  const windowStart = params.nowMs - SPEED_WINDOW_MS
  let anchor: ProgressSample | undefined
  for (const sample of params.samples) {
    if (sample.atMs >= windowStart) {
      anchor = sample
      break
    }
  }
  const spanMs = anchor === undefined ? 0 : params.nowMs - anchor.atMs
  if (anchor === undefined || spanMs < MIN_WINDOW_SPAN_MS || params.nowChars < anchor.chars) {
    return { tokensSoFar, tokensPerSecond: 0, percent, etaMs: null }
  }
  const charsPerSecond = (params.nowChars - anchor.chars) / (spanMs / 1_000)
  const tokensPerSecond = Math.max(0, Math.round(charsPerSecond / TOKEN_CHARS))
  const etaMs = tokensPerSecond > 0 && tokensSoFar < params.ceilingTokens
    ? Math.round((params.ceilingTokens - tokensSoFar) / tokensPerSecond * 1_000)
    : null
  return { tokensSoFar, tokensPerSecond, percent, etaMs }
}

/** Percent against the ceiling, clamped to 0–99 while the stream is open. */
function percentOf(tokens: number, ceilingTokens: number): number {
  if (ceilingTokens <= 0) return 0
  return Math.min(99, Math.max(0, Math.round(tokens / ceilingTokens * 100)))
}
