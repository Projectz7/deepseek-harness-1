/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-jarvis-tool-screen`.
 * @module @deepseek-ai/dsh-jarvis-tool-screen/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-jarvis-tool-screen'

/** Cordis companion plugin name. */
export const name = 'jarvis-tool-screen-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** No runtime invariant: tool registrations are disposed with the fiber. */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
