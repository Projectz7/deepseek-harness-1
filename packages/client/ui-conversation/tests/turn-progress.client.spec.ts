// Turn progress math: generated chars, the newest-node streaming read, and
// the download-style percent/rate/ETA derivation.

import { describe, expect, it } from 'vitest'
import { OUTPUT_CEILING_TOKENS, assistantGeneratedChars, runningAssistantChars, streamProgress } from '../src/client/chat/turn-progress.ts'

const assistantStepNode = (status: string, chars: number): { kind: string; data: unknown } => ({
  kind: 'assistant-step',
  data: { status, blocks: [
    { kind: 'reasoning', text: 'r'.repeat(Math.floor(chars / 2)) },
    { kind: 'text', text: 't'.repeat(Math.ceil(chars / 2)) },
  ] },
})

describe('assistantGeneratedChars', () => {
  it('sums text and reasoning chars and skips other blocks', () => {
    const chars = assistantGeneratedChars([
      { kind: 'reasoning', text: 'abcd' },
      { kind: 'text', text: 'ef' },
      { kind: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'zz' } } as never,
    ])
    expect(chars).toBe(6)
  })

  it('returns 0 for an empty block list', () => {
    expect(assistantGeneratedChars([])).toBe(0)
  })
})

describe('runningAssistantChars', () => {
  it('reads the newest streaming assistant node', () => {
    const order = ['u1', 'a1']
    const nodes = new Map(Object.entries({
      u1: { kind: 'user-message', data: {} },
      a1: assistantStepNode('running', 400),
    }))
    expect(runningAssistantChars(order, nodes)).toBe(400)
  })

  it('returns 0 when the newest assistant node has settled', () => {
    const order = ['a1']
    const nodes = new Map(Object.entries({ a1: assistantStepNode('settled', 400) }))
    expect(runningAssistantChars(order, nodes)).toBe(0)
  })

  it('skips non-assistant trailing keys and reads the running assistant behind them', () => {
    const order = ['a1', 't1', 'u2']
    const nodes = new Map(Object.entries({
      a1: assistantStepNode('running', 400),
      t1: { kind: 'tool-call', data: {} },
      u2: { kind: 'user-message', data: {} },
    }))
    expect(runningAssistantChars(order, nodes)).toBe(400)
  })

  it('returns 0 when the assistant behind trailing keys has settled', () => {
    const order = ['a1', 't1', 'u2']
    const nodes = new Map(Object.entries({
      a1: assistantStepNode('settled', 400),
      t1: { kind: 'tool-call', data: {} },
      u2: { kind: 'user-message', data: {} },
    }))
    expect(runningAssistantChars(order, nodes)).toBe(0)
  })

  it('returns 0 for an empty order and for keys missing from the map', () => {
    expect(runningAssistantChars([], new Map())).toBe(0)
    expect(runningAssistantChars(['ghost'], new Map())).toBe(0)
  })

  it('gives up beyond the trailing eight keys', () => {
    const order = Array.from({ length: 9 }, (_, i) => `k${i}`)
    order.unshift('a1')
    const nodes = new Map(Object.entries({ a1: assistantStepNode('running', 400) }))
    expect(runningAssistantChars(order, nodes)).toBe(0)
  })
})

describe('streamProgress', () => {
  const base = { ceilingTokens: OUTPUT_CEILING_TOKENS }

  it('reports tokens with an unmeasurable rate before the window fills', () => {
    const progress = streamProgress({
      samples: [{ atMs: 10_000, chars: 400 }],
      nowMs: 11_000, nowChars: 800, ...base,
    })
    expect(progress).toEqual({ tokensSoFar: 200, tokensPerSecond: 0, percent: 1, etaMs: null })
  })

  it('derives rate, percent, and ETA from a filled window', () => {
    const progress = streamProgress({
      samples: [{ atMs: 0, chars: 400 }],
      nowMs: 4_000, nowChars: 1_200, ...base,
    })
    // 800 chars over 4s → 200 chars/s → 50 tok/s; ETA covers the remaining tokens.
    expect(progress.tokensPerSecond).toBe(50)
    expect(progress.tokensSoFar).toBe(300)
    expect(progress.percent).toBe(2)
    expect(progress.etaMs).toBe(Math.round((OUTPUT_CEILING_TOKENS - 300) / 50 * 1_000))
  })

  it('uses only samples inside the window', () => {
    const progress = streamProgress({
      samples: [
        { atMs: 0, chars: 0 },       // outside the 10s window at now=12s
        { atMs: 9_000, chars: 200 }, // oldest in-window anchor
      ],
      nowMs: 12_000, nowChars: 1_000, ...base,
    })
    // 800 chars over 3s → ~267 chars/s → 67 tok/s (rounded).
    expect(progress.tokensPerSecond).toBe(67)
  })

  it('reports no rate when chars regress (step restart)', () => {
    const progress = streamProgress({
      samples: [{ atMs: 0, chars: 4_000 }],
      nowMs: 4_000, nowChars: 1_000, ...base,
    })
    expect(progress.tokensPerSecond).toBe(0)
    expect(progress.etaMs).toBe(null)
  })

  it('returns null ETA at or beyond the ceiling', () => {
    const progress = streamProgress({
      samples: [{ atMs: 0, chars: 0 }],
      nowMs: 4_000, nowChars: OUTPUT_CEILING_TOKENS * 4, ...base,
    })
    expect(progress.percent).toBe(99)
    expect(progress.etaMs).toBe(null)
  })

  it('clamps percent for a zero ceiling', () => {
    const progress = streamProgress({
      samples: [], nowMs: 0, nowChars: 400, ceilingTokens: 0,
    })
    expect(progress.percent).toBe(0)
  })

  it('rounds tokens from chars', () => {
    const progress = streamProgress({ samples: [], nowMs: 0, nowChars: 10, ...base })
    expect(progress.tokensSoFar).toBe(3)
  })
})
