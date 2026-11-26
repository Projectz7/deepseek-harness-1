/** ui-listen apply wiring: the read-aloud button registers into the
 * assistant action strip with pt-BR dictionaries in both locale maps. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-listen/client'
import { ListenButton } from '../src/client/ListenButton.tsx'

const SLOT = 'conversation.chat.assistant-actions'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale }
}

/** Stand in for the conversation shell: declare the action strip. */
function declare(slots: SlotRegistry): () => void {
  return slots.register(
    { name: 'root', children: { [SLOT]: { kind: 'list', scope: 'session' } } } as never,
    () => null,
  )
}

describe('ui-listen apply', () => {
  it('declares the service edges it consumes', () => {
    expect(inject).toEqual(['slots', 'locale'])
  })

  it('registers the listen button and ships pt-BR copy in both locales', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries(SLOT).find(e => e.component === ListenButton)!
    expect(entry.options).toMatchObject({ id: 'listen', order: 5 })
    const listen = b.locale.bind('listen')
    expect(listen('listen')).toBe('Ouvir')
    expect(listen('stop')).toBe('Parar')
    expect(listen('unsupported')).toBe('Navegador sem suporte a síntese de voz')
    b.locale.setLocale('zh')
    expect(b.locale.bind('listen')('listen')).toBe('Ouvir')
  })

  it('teardown removes the entry and the dictionaries', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries(SLOT)).toHaveLength(1)
    await fiber.dispose()
    expect(b.slots.entries(SLOT)).toHaveLength(0)
    // Dictionary disposal: translation falls back to the bare key.
    expect(b.locale.bind('listen')('listen')).toBe('listen')
  })
})
