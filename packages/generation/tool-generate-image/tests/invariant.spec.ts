/** Invariant companion: reserves the manifest name with an explained-empty installer. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as ToolGenerateImageInvariant from '@deepseek-ai/dsh-tool-generate-image/invariant'

describe('tool-generate-image invariant companion', () => {
  it('registers the package ownership with an explained-empty installer', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry, { enabled: true })
    await expect(ctx.plugin(ToolGenerateImageInvariant).await()).resolves.toBeDefined()
  })
})
