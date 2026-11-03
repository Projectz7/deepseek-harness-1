/**
 * Package-owned invariant companion.
 * @module @deepseek-ai/dsh-tool-screen/invariant
 */
/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'
const PACKAGE_NAME = '@deepseek-ai/dsh-tool-screen'
export const name = 'tool-screen-invariant'
export const inject = ['invariants']
const install: InvariantInstaller = () => {}
// No runtime invariant: the package owns no authoritative event or mutable
// data stream — both tool registrations are plain tool-registry entries whose
// behavior is proven by script/payload unit pins and the live machine probe.
export const apply = (ctx: Context): Promise<() => void> => Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
