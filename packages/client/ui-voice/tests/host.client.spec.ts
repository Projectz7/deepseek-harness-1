/** ui-voice host half: the durable `ui-voice` settings section registers
 * with the Host settings service, defaults apply, and both persisted
 * preferences validate. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { SettingsProvider, settingsNamespace, type SettingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  DEFAULT_SPEAK_REPLIES, VOICE_SETTINGS_NAMESPACE, apply,
} from '@deepseek-ai/dsh-client-ui-voice'

class MemorySettings extends SettingsProvider {
  readonly writable = true
  protected load(): Promise<Record<string, unknown>> { return Promise.resolve({}) }
  protected persist(_ns: SettingsNamespace, _section: Record<string, unknown>): Promise<void> {
    return Promise.resolve()
  }
}

describe('ui-voice host', () => {
  it('registers the durable voice section and disposes it with its fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySettings).await()
    const fiber = ctx.plugin({ apply })
    await fiber.await()
    const ns = settingsNamespace(VOICE_SETTINGS_NAMESPACE)
    // Schema defaults: neural on, spoken replies left unset (absent key).
    expect(ctx.settings.get(ns)).toEqual({ neural: true })
    await ctx.settings.update(ns, { neural: false, speakReplies: 'off' })
    expect(ctx.settings.get(ns)).toEqual({ neural: false, speakReplies: 'off' })
    await fiber.dispose()
    expect(ctx.settings.describe().map(row => row.ns)).not.toContain(ns)
  })

  it('rejects values outside the spoken-replies and neural choices', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySettings).await()
    const fiber = ctx.plugin({ apply })
    await fiber.await()
    const ns = settingsNamespace(VOICE_SETTINGS_NAMESPACE)
    await expect(ctx.settings.update(ns, { speakReplies: 'loud' })).rejects.toThrow()
    await expect(ctx.settings.update(ns, { neural: 'maybe' })).rejects.toThrow()
    // The default is a valid choice on the union.
    await ctx.settings.update(ns, { speakReplies: DEFAULT_SPEAK_REPLIES })
    expect(ctx.settings.get(ns)).toEqual({ neural: true, speakReplies: DEFAULT_SPEAK_REPLIES })
    await fiber.dispose()
  })

  it('stays quiet without a settings provider', async () => {
    const ctx = new Context()
    await ctx.plugin({ apply }).await()
    expect(ctx.settings).toBeUndefined()
  })
})
