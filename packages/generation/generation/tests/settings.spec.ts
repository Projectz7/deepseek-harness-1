/** The `generation` settings section layered over the composition entry. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Fiber } from '@deepseek-ai/cordis'
import { SettingsProvider } from '@deepseek-ai/dsh-settings'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'
import GenerationRuntime, { GENERATION_SETTINGS_NAMESPACE } from '@deepseek-ai/dsh-generation'
import type { Config, GenerationProvider } from '@deepseek-ai/dsh-generation'

/** The smallest real provider: one in-memory document, always writable. */
class MemorySettings extends SettingsProvider {
  doc: Record<string, unknown> = {}

  get writable(): boolean {
    return true
  }

  protected load(): Promise<Record<string, unknown>> {
    return Promise.resolve(structuredClone(this.doc))
  }

  protected persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.doc = { ...this.doc, [ns]: structuredClone(section) }
    return Promise.resolve()
  }
}

/** Counting provider double that tags each output with its registry id. */
function countingProvider(name: string): { provider: GenerationProvider; calls: () => number } {
  let count = 0
  const provider: GenerationProvider = {
    name,
    generateImage: () => {
      count += 1
      return Promise.resolve({ data: new Uint8Array([1]), mediaType: 'image/png', width: 8, height: 8 })
    },
  }
  return { provider, calls: () => count }
}

async function boot(config: Config = {}): Promise<{
  ctx: Context
  settingsFiber: Fiber
  runtime: GenerationRuntime
}> {
  const ctx = new Context()
  const settingsFiber = ctx.plugin(MemorySettings)
  await settingsFiber.await()
  await ctx.plugin(GenerationRuntime, config).await()
  return { ctx, settingsFiber, runtime: ctx.generation }
}

describe('generation settings section', () => {
  it('switches the dispatch target when the user layer changes provider', async () => {
    const bench = await boot({ provider: 'pollinations' })
    const primary = countingProvider('pollinations')
    const secondary = countingProvider('alt')
    bench.runtime.register(primary.provider)
    bench.runtime.register(secondary.provider)

    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(primary.calls()).toBe(1)
    expect(secondary.calls()).toBe(0)

    await bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { provider: 'alt' })
    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(primary.calls()).toBe(1)
    expect(secondary.calls()).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('refuses stored sections the constructor would have rejected', async () => {
    const bench = await boot({ provider: 'pollinations' })
    const primary = countingProvider('pollinations')
    bench.runtime.register(primary.provider)

    await expect(bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { imageWidth: 4096 }))
      .rejects.toThrow(/must not exceed maxImageDimension/)
    await expect(bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { imageHeight: 4096 }))
      .rejects.toThrow(/must not exceed maxImageDimension/)
    await expect(bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { retryInitialDelayMs: 10_000 }))
      .rejects.toThrow(/retryInitialDelayMs \(10000\) must not exceed retryMaxDelayMs \(8000\)/)
    await expect(bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { provider: '' }))
      .rejects.toThrow(/provider must be a non-empty registry id/)

    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(primary.calls()).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('falls back to the composition entry when settings detach', async () => {
    const bench = await boot({ provider: 'pollinations' })
    const primary = countingProvider('pollinations')
    const secondary = countingProvider('alt')
    bench.runtime.register(primary.provider)
    bench.runtime.register(secondary.provider)

    await bench.ctx.settings.update(GENERATION_SETTINGS_NAMESPACE, { provider: 'alt' })
    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(secondary.calls()).toBe(1)

    await bench.settingsFiber.dispose()
    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(primary.calls()).toBe(1)
    expect(secondary.calls()).toBe(1)
    await bench.ctx.fiber.dispose()
  })
})
