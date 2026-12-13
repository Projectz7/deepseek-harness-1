/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-jarvis-browser`.
 * @module @deepseek-ai/dsh-jarvis-browser/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-jarvis-browser'

/** Cordis companion plugin name. */
export const name = 'jarvis-browser-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** No runtime invariant: registrations and the pre-execute gate are disposed with the fiber. */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
