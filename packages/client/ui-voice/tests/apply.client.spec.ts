/** ui-voice apply wiring: pt-BR dictionaries in both locale maps, the voice
 * toggle with its shared spoken-replies store, both General Settings rows,
 * face writes routed to the durable scope, and HMR collapse recovery. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-voice/client'
import type { VoiceActions } from '@deepseek-ai/dsh-client-ui-voice/client'
import { VoiceSettingsSchema, VOICE_SETTINGS_NAMESPACE } from '../src/voice-settings.ts'
import { SpeakRepliesRow } from '../src/client/SpeakRepliesRow.tsx'
import { NeuralVoiceRow } from '../src/client/NeuralVoiceRow.tsx'
import { VoiceControls } from '../src/client/VoiceControls.tsx'
import type { createSpeakRepliesRowStore } from '../src/client/settings-store.ts'

const VOICE_SLOT = 'conversation.input.right'
const ITEM_SLOT = 'settings.general.item'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  // Host settings section the scope mirrors: both preferences ride one
  // namespace; the document revision bumps on every host-side write.
  let section: { neural: boolean; speakReplies?: 'on' | 'off' } = { neural: true, speakReplies: 'off' }
  let revision = 0
  const namespace = () => ({
    ns: VOICE_SETTINGS_NAMESPACE,
    schema: VoiceSettingsSchema.toJSON(),
    value: section,
    applies: 'live' as const,
    secrets: [],
    revision,
  })
  const describe = vi.fn(() => Promise.resolve({
    rpcId: 'voice-describe' as never,
    result: { ok: true as const, value: { writable: true, hasDocument: true, namespaces: [namespace()] } },
  }))
  const mutate = vi.fn(() => Promise.resolve({
    rpcId: 'voice-mutate' as never,
    result: { ok: true as const, value: namespace() },
  }))
  ctx.provide('connection', { api: { settings: { describe, mutate } }, isLoopback: true } as never)
  new TestRemote(ctx)
  // The voice loop sends heard speech through the bound session.
  const prompt = vi.fn()
  ctx.provide('sessions', { binding: () => ({ session: { prompt } }) } as never)
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, locale, describe, mutate, prompt,
    setSection: (next: typeof section) => { section = next; revision += 1 },
  }
}

/** Stand in for the composer and the settings shell: declare both slots. */
function declare(slots: SlotRegistry): () => void {
  return slots.register(
    {
      name: 'root',
      children: {
        [VOICE_SLOT]: { kind: 'list', scope: 'session' },
        [ITEM_SLOT]: { kind: 'list', scope: 'root' },
      },
    } as never,
    () => null,
  )
}

/** Mirror the framework's inject choreography for the session-scoped voice entry. */
function voiceFaceOf(slots: SlotRegistry) {
  const entry = slots.entries(VOICE_SLOT).find(e => e.component === VoiceControls)!
  const handle = entry.store as ReturnType<typeof createSpeakRepliesRowStore>
  const instance = handle.create()
  const face = (entry.inject as unknown as (sessionId: string, a: typeof instance.actions) => VoiceActions)('s1', instance.actions)
  return { entry, instance, face }
}

/** Mirror the framework's inject choreography for a root-scoped settings row. */
function rowFaceOf(slots: SlotRegistry, component: typeof SpeakRepliesRow | typeof NeuralVoiceRow) {
  const entry = slots.entries(ITEM_SLOT).find(e => e.component === component)!
  const handle = entry.store as ReturnType<typeof createSpeakRepliesRowStore>
  const instance = handle.create()
  const face = (entry.inject as unknown as (a: typeof instance.actions) => object)(instance.actions)
  return { entry, instance, face: face as { [K: string]: (value: unknown) => void } }
}

describe('ui-voice apply', () => {
  it('declares the service edges it consumes', () => {
    expect(inject).toEqual(['slots', 'locale', 'sessions', 'settingsScope'])
  })

  it('ships pt-BR copy in both locale maps for every voice key', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const voice = b.locale.bind('voice')
    expect(voice('voice')).toBe('Conversa por voz')
    expect(voice('speakTitle')).toBe('Falar respostas')
    expect(voice('speakDescription')).toBe('Com a conversa por voz ativa, lê em voz alta o resumo de cada resposta.')
    expect(voice('speakOn')).toBe('Falando')
    expect(voice('speakOff')).toBe('Silencioso')
    expect(voice('neuralTitle')).toBe('Voz neural (gratuita)')
    b.locale.setLocale('zh')
    expect(b.locale.bind('voice')('speakOff')).toBe('Silencioso')
    expect(b.locale.bind('voice')('standby')).toBe('Vou ficar em espera. Toque no microfone quando precisar.')
  })

  it('registers the toggle and both settings rows with the shared spoken-replies store', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const voice = b.slots.entries(VOICE_SLOT).find(e => e.component === VoiceControls)!
    expect(voice.options).toMatchObject({ id: 'voice', order: 5 })
    expect(voice.store).toBeDefined()
    expect(voice.locale).toBe('voice')
    const speakRow = b.slots.entries(ITEM_SLOT).find(e => e.component === SpeakRepliesRow)!
    expect(speakRow.options).toMatchObject({ id: 'voice-speak-replies', order: 15 })
    const neuralRow = b.slots.entries(ITEM_SLOT).find(e => e.component === NeuralVoiceRow)!
    expect(neuralRow.options).toMatchObject({ id: 'neural-voice', order: 30 })
    // One handle, one scope: the session-scoped toggle and the root-scoped
    // row each own a mirror handle of the same durable scope value.
    expect(voice.store).toBeDefined()
    expect(speakRow.store).toBeDefined()
    expect(speakRow.store).not.toBe(voice.store)
  })

  it('routes heard speech through the bound session and exposes the neural hook', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const { face } = voiceFaceOf(b.slots)
    face.sendText('olá mundo')
    expect(b.prompt).toHaveBeenCalledExactlyOnceWith([{ type: 'text', text: 'olá mundo' }], 'queue')
    expect(face.hooks.neuralVoice.getSnapshot()).toEqual({ neural: true })
  })

  it('mirrors the durable spoken-replies value and routes face writes to the scope', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const { instance, face } = rowFaceOf(b.slots, SpeakRepliesRow)
    // The inject-time re-sync adopted the bench section: 'off' at revision 0.
    expect(instance.getSnapshot()).toEqual({ speakReplies: 'off', revision: 0 })
    face.setSpeakReplies!('on')
    await vi.waitFor(() => { expect(b.mutate).toHaveBeenCalledOnce() })
    // A host-side change reaches the mirror through document invalidation.
    b.setSection({ neural: true, speakReplies: 'on' })
    b.ctx.remote.$dispatch('settings/document-updated', [VOICE_SETTINGS_NAMESPACE, 0])
    await vi.waitFor(() => { expect(instance.getSnapshot().speakReplies).toBe('on') })
    // An unrelated namespace refresh re-runs sync with the same revision:
    // the guard keeps the mirror steady instead of duplicating writes.
    b.ctx.remote.$dispatch('settings/document-updated', ['unrelated', 0])
    await vi.waitFor(() => { expect(b.describe.mock.calls.length).toBeGreaterThanOrEqual(2) })
    expect(instance.getSnapshot().speakReplies).toBe('on')
  })

  it('recovers after an HMR collapse of the declaring entry', async () => {
    const b = await bench()
    const host = declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.slots.entries(VOICE_SLOT)).toHaveLength(1)
    host()
    expect(b.slots.entries(VOICE_SLOT)).toHaveLength(0)
    declare(b.slots)
    await Promise.resolve()
    expect(b.slots.entries(VOICE_SLOT).some(e => e.component === VoiceControls)).toBe(true)
  })

  it('teardown removes the entries and the dictionaries', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries(VOICE_SLOT)).toHaveLength(1)
    expect(b.slots.entries(ITEM_SLOT)).toHaveLength(2)
    await fiber.dispose()
    expect(b.slots.entries(VOICE_SLOT)).toHaveLength(0)
    expect(b.slots.entries(ITEM_SLOT)).toHaveLength(0)
    // Dictionary disposal: translation falls back to the bare key.
    expect(b.locale.bind('voice')('speakOn')).toBe('speakOn')
  })
})
