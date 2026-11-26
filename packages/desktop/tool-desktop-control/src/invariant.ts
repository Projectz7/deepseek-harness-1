/**
 * Package-owned invariant companion.
 * @module @deepseek-ai/dsh-tool-desktop-control/invariant
 */
/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'
const PACKAGE_NAME = '@deepseek-ai/dsh-tool-desktop-control'
export const name = 'tool-desktop-control-invariant'
export const inject = ['invariants']
/** No runtime invariant: the tool holds no state; leases and their audits live in the service and session log. */
const install: InvariantInstaller = () => {}
export const apply = (ctx: Context): Promise<() => void> => Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
