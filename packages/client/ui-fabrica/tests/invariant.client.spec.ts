/** Invariant companion: package registration, a no-op node half, and a
 * client apply that registers the panel once the overlay slot exists. */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply as nodeApply } from '@deepseek-ai/dsh-client-ui-fabrica'
import { apply as clientApply, inject } from '@deepseek-ai/dsh-client-ui-fabrica/client'
import * as FabricaInvariant from '@deepseek-ai/dsh-client-ui-fabrica/invariant'
import { apply as localeApply, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { FabricaPanel } from '../src/client/FabricaPanel.tsx'

describe('ui-fabrica invariant companion', () => {
  it('registers under the package name with an empty installer', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry, { enabled: true })
    await expect(ctx.plugin(FabricaInvariant).await()).resolves.toBeDefined()
  })

  it('node-half apply is a no-op', async () => {
    const ctx = new Context()
    const fiber = ctx.plugin({ apply: nodeApply })
    await fiber.await()
    await fiber.dispose()
  })

  it('client apply registers the panel once the overlay slot is declared', async () => {
    expect(inject).toEqual(['slots', 'locale'])
    const ctx = new Context()
    new SlotRegistry(ctx)
    ctx.provide('connection', {
      api: { settings: { describe: () => Promise.resolve({
        rpcId: 'fabrica-invariant' as never,
        result: { ok: true, value: { writable: true, hasDocument: false, namespaces: [] } },
      }) } },
      isLoopback: true,
    } as never)
    ctx.provide('remote', { $on: () => () => {} } as never)
    ctx.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
    await ctx.plugin({ inject: localeInject, apply: localeApply }).await()
    await ctx.plugin({ inject, apply: clientApply }).await()
    const slots = ctx.get('slots') as SlotRegistry
    expect(slots.entries('shell.overlay')).toHaveLength(0)
    slots.register({
      name: 'root',
      children: { 'shell.overlay': { kind: 'list', scope: 'root' } },
    } as never, () => null)
    await Promise.resolve()
    expect(slots.entries('shell.overlay').some(e => e.component === FabricaPanel)).toBe(true)
  })
})
