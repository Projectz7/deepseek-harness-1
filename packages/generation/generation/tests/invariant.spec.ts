import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as GenerationInvariant from '@deepseek-ai/dsh-generation/invariant'
import type { GenerationRecord } from '@deepseek-ai/dsh-generation'

async function setup(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(InvariantRegistry)
  await ctx.plugin(GenerationInvariant)
  return ctx
}

const record = (overrides: Partial<GenerationRecord>): GenerationRecord => ({
  kind: 'image',
  prompt: 'a cat',
  provider: 'pollinations',
  model: undefined,
  seed: 7,
  width: 64,
  height: 64,
  bytes: 4,
  ...overrides,
} as GenerationRecord)

describe('generation invariants', () => {
  it('accepts completed records with usable provenance', async () => {
    const ctx = await setup()
    expect(() => { ctx.emit('generation/completed', record({})) }).not.toThrow()
    expect(() => { ctx.emit('tools/change') }).not.toThrow()
    await ctx.fiber.dispose()
  })

  it('rejects records without usable provenance or output facts', async () => {
    const ctx = await setup()
    expect(() => { ctx.emit('generation/completed', record({ prompt: '  ' })) }).toThrow(/prompt must be non-empty/)
    expect(() => { ctx.emit('generation/completed', record({ provider: '' })) }).toThrow(/provider must be non-empty/)
    expect(() => { ctx.emit('generation/completed', record({ seed: -1 })) }).toThrow(/seed must be a non-negative integer/)
    expect(() => { ctx.emit('generation/completed', record({ seed: 1.5 })) }).toThrow(/seed must be a non-negative integer/)
    expect(() => { ctx.emit('generation/completed', record({ width: 0 })) }).toThrow(/width\/height must be positive/)
    expect(() => { ctx.emit('generation/completed', record({ bytes: 0 })) }).toThrow(/bytes must be positive/)
    expect(() => { ctx.emit('generation/completed', record({ kind: 'video' as never })) }).toThrow(/kind must be image/)
    await ctx.fiber.dispose()
  })
})
