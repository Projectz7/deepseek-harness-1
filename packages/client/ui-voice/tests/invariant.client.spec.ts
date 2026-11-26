// @vitest-environment jsdom
/** Invariant companion: package registration, a node half that waits on
 * optional services, and a client apply that assembles over its four edges. */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply as nodeApply } from '@deepseek-ai/dsh-client-ui-voice'
import { apply as clientApply, inject } from '@deepseek-ai/dsh-client-ui-voice/client'
import * as VoiceInvariant from '@deepseek-ai/dsh-client-ui-voice/invariant'
import { apply as localeApply, inject as localeInject } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import { stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { NeuralVoiceRow } from '../src/client/NeuralVoiceRow.tsx'
import { SpeakRepliesRow } from '../src/client/SpeakRepliesRow.tsx'

describe('ui-voice invariant companion', () => {
  it('registers under the package name with an empty installer', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry, { enabled: true })
    await expect(ctx.plugin(VoiceInvariant).await()).resolves.toBeDefined()
  })

  it('node-half waits for the optional settings service', async () => {
    const ctx = new Context()
    const fiber = ctx.plugin({ apply: nodeApply })
    await fiber.await()
    expect(ctx.settings).toBeUndefined()
    await fiber.dispose()
  })

  it('client apply assembles the toggle and rows over the declared edges', async () => {
    expect(inject).toEqual(['slots', 'locale', 'sessions', 'settingsScope'])
    const ctx = new Context()
    new SlotRegistry(ctx)
    ctx.provide('connection', {
      api: { settings: { describe: () => Promise.resolve({
        rpcId: 'voice-invariant' as never,
        result: { ok: true, value: { writable: true, hasDocument: false, namespaces: [] } },
      }) } },
      isLoopback: true,
    } as never)
    ctx.provide('remote', { $on: () => () => {} } as never)
    ctx.provide('sessions', { binding: () => undefined } as never)
    ctx.provide('settingsScope', { bind: () => stubSettingsScope().scope } as never)
    await ctx.plugin({ inject: localeInject, apply: localeApply }).await()
    await ctx.plugin({ inject, apply: clientApply }).await()
    const slots = ctx.get('slots') as SlotRegistry
    expect(slots.entries('conversation.input.right')).toHaveLength(0)
    slots.register({
      name: 'root',
      children: {
        'conversation.input.right': { kind: 'list', scope: 'session' },
        'settings.general.item': { kind: 'list', scope: 'root' },
      },
    } as never, () => null)
    await Promise.resolve()
    expect(slots.entries('conversation.input.right')).toHaveLength(1)
    // ui-locale contributes the General section's language row; assert the
    // voice rows by component identity rather than by section length.
    const rows = slots.entries('settings.general.item')
    expect(rows.some(e => e.component === SpeakRepliesRow)).toBe(true)
    expect(rows.some(e => e.component === NeuralVoiceRow)).toBe(true)
  })
})
