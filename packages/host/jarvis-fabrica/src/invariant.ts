/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-jarvis-fabrica`.
 * @module @deepseek-ai/dsh-jarvis-fabrica/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-jarvis-fabrica'

/** Cordis companion plugin name. */
export const name = 'jarvis-fabrica-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** No runtime invariant: both contributions are disposed with the plugin fiber. */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
