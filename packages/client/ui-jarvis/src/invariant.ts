/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-jarvis`.
 * @module @deepseek-ai/dsh-client-ui-jarvis/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-jarvis'

/** Cordis companion plugin name. */
export const name = 'client-ui-jarvis-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: the two slot contributions are additive and disposed
 * with the registering fiber; no host state or cross-plugin mutable data.
 */
const install: InvariantInstaller = () => {}

/** Register this package's invariant companion. */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
