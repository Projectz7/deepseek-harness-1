/** ui-fabrica apply wiring: the pt-BR dictionaries in both locale maps, the
 * panel registered in the shell overlay slot, HMR collapse recovery, and
 * teardown proving disposal of both contributions. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '@deepseek-ai/dsh-client-ui-fabrica/client'
import { FabricaPanel } from '../src/client/FabricaPanel.tsx'

const OVERLAY_SLOT = 'shell.overlay'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale }
}

/** Stand in for ui-layout: declare the shell overlay slot. */
function declare(slots: SlotRegistry): () => void {
  return slots.register(
    {
      name: 'root',
      children: { [OVERLAY_SLOT]: { kind: 'list', scope: 'root' } },
    } as never,
    () => null,
  )
}

describe('ui-fabrica apply', () => {
  it('declares the service edges it consumes', () => {
    expect(inject).toEqual(['slots', 'locale'])
  })

  it('ships pt-BR copy in both locale maps for every fabrica key', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.locale.bind('fabrica')('fabrica')).toBe('Fábrica IA')
    expect(b.locale.bind('fabrica')('cycle')).toBe('Ciclo atual (plano)')
    expect(b.locale.bind('fabrica')('stepsToday')).toBe('Passos concluídos hoje')
    expect(b.locale.bind('fabrica')('rotator')).toBe('Rotator de chaves')
    expect(b.locale.bind('fabrica')('noWorkspace')).toBe('Nenhum workspace aberto ainda.')
    b.locale.setLocale('zh')
    expect(b.locale.bind('fabrica')('fabrica')).toBe('Fábrica IA')
    expect(b.locale.bind('fabrica')('absent')).toBe('Sem dados.')
  })

  it('registers the panel in the shell overlay slot', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries(OVERLAY_SLOT).find(e => e.component === FabricaPanel)!
    expect(entry.options).toMatchObject({ id: 'ui-fabrica', order: 10 })
    expect(entry.locale).toBe('fabrica')
  })

  it('recovers after an HMR collapse of the declaring entry', async () => {
    const b = await bench()
    const host = declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.slots.entries(OVERLAY_SLOT)).toHaveLength(1)
    host()
    expect(b.slots.entries(OVERLAY_SLOT)).toHaveLength(0)
    declare(b.slots)
    await Promise.resolve()
    expect(b.slots.entries(OVERLAY_SLOT).some(e => e.component === FabricaPanel)).toBe(true)
  })

  it('teardown removes the entry and the dictionaries', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries(OVERLAY_SLOT)).toHaveLength(1)
    await fiber.dispose()
    expect(b.slots.entries(OVERLAY_SLOT)).toHaveLength(0)
    // Dictionary disposal: translation falls back to the bare key.
    expect(b.locale.bind('fabrica')('fabrica')).toBe('fabrica')
  })
})
