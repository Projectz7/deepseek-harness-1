/** Package-owned generation event-data invariants. @module @deepseek-ai/dsh-generation/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { GenerationRecord } from './types.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-generation'

/** Cordis companion plugin name. */
export const name = 'generation-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** Assert that a completed-generation record carries usable provenance and output facts. */
function validateRecord(record: GenerationRecord, fail: (message: string) => never): void {
  if (record.prompt.trim().length === 0) fail('generation/completed prompt must be non-empty')
  if (record.provider.trim().length === 0) fail('generation/completed provider must be non-empty')
  if (!Number.isInteger(record.seed) || record.seed < 0) fail('generation/completed seed must be a non-negative integer')
  switch (record.kind) {
    case 'image':
      if (record.width <= 0 || record.height <= 0) fail('generation/completed image width/height must be positive')
      if (record.bytes <= 0) fail('generation/completed image bytes must be positive')
      break
    default:
      fail('generation/completed kind must be image')
  }
}

/** Install checks over the completed-generation event stream. */
const install: InvariantInstaller = (ctx, fail) => {
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'generation/completed') return
    validateRecord(args[0] as GenerationRecord, fail)
  }, { global: true })
}

/**
 * Register the generation invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
