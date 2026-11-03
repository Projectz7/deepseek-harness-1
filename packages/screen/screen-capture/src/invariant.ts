/**
 * Package-owned invariant companion.
 * @module @deepseek-ai/dsh-screen-capture/invariant
 */
/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'
const PACKAGE_NAME = '@deepseek-ai/dsh-screen-capture'
export const name = 'screen-capture-invariant'
export const inject = ['invariants']
const install: InvariantInstaller = () => {}
// No runtime invariant: the service holds only request-scoped capture
// outcomes; its result records are asserted by the consuming tool before
// reaching the model, so no cross-event stream invariant is checkable here.
export const apply = (ctx: Context): Promise<() => void> => Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
