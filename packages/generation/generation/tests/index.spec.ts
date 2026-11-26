/** Generation runtime: registry, resolution, dispatch, retry, and timeout. */

import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import GenerationRuntime from '@deepseek-ai/dsh-generation'
import {
  GenerationRateLimitedError,
  GenerationTimeoutError,
  GenerationTransientError,
} from '@deepseek-ai/dsh-generation'
import type {
  Config,
  GenerationProvider,
  ImageGenerationSpec,
  ProviderImage,
} from '@deepseek-ai/dsh-generation'

/** Queue-driven provider double: each scripted entry is one attempt's behavior. */
function scriptProvider(
  name: string,
  script: Array<(spec: ImageGenerationSpec, signal: AbortSignal) => Promise<ProviderImage>>,
): { provider: GenerationProvider; seen: Array<{ spec: ImageGenerationSpec; signal: AbortSignal }> } {
  const seen: Array<{ spec: ImageGenerationSpec; signal: AbortSignal }> = []
  const provider: GenerationProvider = {
    name,
    generateImage: (spec, signal) => {
      seen.push({ spec, signal })
      const next = script.shift()
      if (next === undefined) throw new Error('scripted provider ran out of attempts')
      return next(spec, signal)
    },
  }
  return { provider, seen }
}

/** Minimal in-budget provider output. */
function image(width = 64, height = 64): ProviderImage {
  return { data: new Uint8Array([137, 80, 78, 71]), mediaType: 'image/png', width, height }
}

/** Boot the runtime with the given composition entry. */
async function boot(config: Config = {}): Promise<{ ctx: Context; runtime: GenerationRuntime }> {
  const ctx = new Context()
  await ctx.plugin(GenerationRuntime, config).await()
  return { ctx, runtime: ctx.generation }
}

describe('generation runtime', () => {
  it('exposes the service and dispatches the resolved spec', async () => {
    const bench = await boot()
    const { provider, seen } = scriptProvider('pollinations', [() => Promise.resolve(image())])
    bench.runtime.register(provider)
    const out = await bench.runtime.generateImage({ prompt: '  a cat  ', width: 512, model: 'flux' })
    expect(out.provider).toBe('pollinations')
    expect(out.model).toBe('flux')
    expect(out.width).toBe(64)
    expect(out.height).toBe(64)
    const first = seen[0]
    expect(first?.spec.prompt).toBe('a cat')
    expect(first?.spec.width).toBe(512)
    expect(first?.spec.height).toBe(1024)
    expect(first?.spec.seed).toBe(out.seed)
    expect(first?.signal.aborted).toBe(false)
    await bench.ctx.fiber.dispose()
  })

  it('emits one completed-generation record after the caps pass', async () => {
    const bench = await boot()
    const records: unknown[] = []
    bench.ctx.on('generation/completed', (record) => { records.push(record) })
    const { provider } = scriptProvider('pollinations', [() => Promise.resolve(image(320, 200))])
    bench.runtime.register(provider)
    await bench.runtime.generateImage({ prompt: 'a cat', seed: 7 })
    expect(records).toEqual([{
      kind: 'image',
      prompt: 'a cat',
      provider: 'pollinations',
      model: undefined,
      seed: 7,
      width: 320,
      height: 200,
      bytes: 4,
    }])
    await bench.ctx.fiber.dispose()
  })

  it('resolves defaults, clamps sides, and fills fresh seeds', async () => {
    const bench = await boot()
    const defaults = bench.runtime.resolve({ prompt: 'a cat' })
    expect(defaults.width).toBe(1024)
    expect(defaults.height).toBe(1024)
    expect(defaults.model).toBeUndefined()
    expect(defaults.seed).toBeGreaterThanOrEqual(0)
    expect(defaults.seed).toBeLessThan(2 ** 31)
    expect(bench.runtime.resolve({ prompt: 'a cat' }).seed).not.toBe(defaults.seed)

    const clamped = bench.runtime.resolve({ prompt: 'a cat', width: 9999, height: 8 })
    expect(clamped.width).toBe(2048)
    expect(clamped.height).toBe(16)

    const exact = bench.runtime.resolve({ prompt: 'a cat', width: 512, height: 256, seed: 42, model: 'flux' })
    expect(exact).toEqual({ prompt: 'a cat', width: 512, height: 256, seed: 42, model: 'flux' })
    await bench.ctx.fiber.dispose()
  })

  it('rejects blank prompts and blank models at resolution', async () => {
    const bench = await boot()
    expect(() => bench.runtime.resolve({ prompt: '   ' })).toThrow(/prompt must be a non-empty string/)
    expect(() => bench.runtime.resolve({ prompt: 'a cat', model: '' })).toThrow(/model must be a non-empty string when provided/)
    await bench.ctx.fiber.dispose()
  })

  it('fails loud on empty and duplicate provider names and unregisters on dispose', async () => {
    const bench = await boot()
    const { provider, seen } = scriptProvider('pollinations', [() => Promise.resolve(image())])
    const dispose = bench.runtime.register(provider)
    expect(() => bench.runtime.register({ name: '   ', generateImage: () => Promise.resolve(image()) }))
      .toThrow(/provider name must be non-empty/)
    expect(() => bench.runtime.register(provider)).toThrow(/already registered/)
    const keep = bench.runtime.register({ name: 'alt', generateImage: () => Promise.resolve(image()) })

    await bench.runtime.generateImage({ prompt: 'a cat' })
    expect(seen.length).toBe(1)

    dispose()
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }))
      .rejects.toThrow(/"pollinations" is not registered; mounted providers: alt/)
    keep()
    await bench.ctx.fiber.dispose()
  })

  it('lists the mounted providers when the active name is unknown', async () => {
    const bench = await boot()
    const { provider } = scriptProvider('alt', [() => Promise.resolve(image())])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }))
      .rejects.toThrow(/"pollinations" is not registered; mounted providers: alt/)
    await bench.ctx.fiber.dispose()
  })

  it('fails loud when no provider is mounted at all', async () => {
    const bench = await boot()
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }))
      .rejects.toThrow(/no generation provider is mounted/)
    await bench.ctx.fiber.dispose()
  })

  it('rejects a composition entry whose defaults exceed the caps', async () => {
    const ctx = new Context()
    await expect(ctx.plugin(GenerationRuntime, { maxImageDimension: 64 }).await())
      .rejects.toThrow(/must not exceed maxImageDimension/)
    await ctx.fiber.dispose()
  })

  it('rejects empty, oversized, and over-dimension provider output', async () => {
    const bench = await boot({ imageWidth: 64, imageHeight: 64, maxImageBytes: 8, maxImageDimension: 64 })
    const { provider } = scriptProvider('pollinations', [
      () => Promise.resolve({ ...image(), data: new Uint8Array() }),
      () => Promise.resolve({ ...image(), data: new Uint8Array(9) }),
      () => Promise.resolve(image(65, 64)),
    ])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(/returned an empty image/)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(/above the 8-byte generation budget/)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(/above the 64px side cap/)
    await bench.ctx.fiber.dispose()
  })

  it('retries transient failures to success without a caller signal', async () => {
    const bench = await boot({ retryMaxAttempts: 3, retryInitialDelayMs: 5 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationTransientError('transport reset')),
      () => Promise.resolve(image()),
    ])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }))
      .resolves.toMatchObject({ provider: 'pollinations' })
    expect(seen.length).toBe(2)
    await bench.ctx.fiber.dispose()
  })

  it('retries to success under a live caller signal', async () => {
    const bench = await boot({ retryMaxAttempts: 3, retryInitialDelayMs: 5 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.resolve(image()),
    ])
    bench.runtime.register(provider)
    const controller = new AbortController()
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }, controller.signal))
      .resolves.toMatchObject({ provider: 'pollinations' })
    expect(seen.length).toBe(2)
    expect(seen[1]?.signal.aborted).toBe(false)
    await bench.ctx.fiber.dispose()
  })

  it('exhausts the attempt budget on persistent rate limiting', async () => {
    const bench = await boot({ retryMaxAttempts: 2, retryInitialDelayMs: 5, retryMaxDelayMs: 10 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.resolve(image()),
    ])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(GenerationRateLimitedError)
    expect(seen.length).toBe(2)
    await bench.ctx.fiber.dispose()
  })

  it('propagates non-retryable provider failures on the first attempt', async () => {
    const bench = await boot({ retryMaxAttempts: 5, retryInitialDelayMs: 10_000, retryMaxDelayMs: 10_000 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new Error('unsupported model')),
    ])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(/unsupported model/)
    expect(seen.length).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('honors advisory waits and grows backoff to the ceiling', async () => {
    const bench = await boot({ retryMaxAttempts: 6, retryInitialDelayMs: 20, retryMaxDelayMs: 80 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.reject(new GenerationRateLimitedError('limited', 30)),
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.reject(new GenerationRateLimitedError('limited')),
      () => Promise.resolve(image()),
    ])
    bench.runtime.register(provider)
    vi.useFakeTimers()
    const pending = bench.runtime.generateImage({ prompt: 'a cat' })
    expect(seen.length).toBe(1)
    await vi.advanceTimersByTimeAsync(19)
    expect(seen.length).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.length).toBe(2)
    await vi.advanceTimersByTimeAsync(29)
    expect(seen.length).toBe(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.length).toBe(3)
    await vi.advanceTimersByTimeAsync(79)
    expect(seen.length).toBe(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.length).toBe(4)
    await vi.advanceTimersByTimeAsync(79)
    expect(seen.length).toBe(4)
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.length).toBe(5)
    await expect(pending).resolves.toMatchObject({ provider: 'pollinations' })
    vi.useRealTimers()
    await bench.ctx.fiber.dispose()
  })

  it('aborts the whole dispatch during a backoff delay', async () => {
    const bench = await boot({ retryMaxAttempts: 5, retryInitialDelayMs: 10_000, retryMaxDelayMs: 10_000 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationRateLimitedError('limited')),
    ])
    bench.runtime.register(provider)
    const controller = new AbortController()
    const pending = bench.runtime.generateImage({ prompt: 'a cat' }, controller.signal)
    setTimeout(() => controller.abort(), 20)
    await expect(pending).rejects.toThrow()
    expect(seen.length).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('aborts a hanging provider attempt through the composed signal', async () => {
    const bench = await boot({ requestTimeoutMs: 60_000 })
    const { provider, seen } = scriptProvider('pollinations', [
      (_spec, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
    ])
    bench.runtime.register(provider)
    const controller = new AbortController()
    const pending = bench.runtime.generateImage({ prompt: 'a cat' }, controller.signal)
    setTimeout(() => controller.abort(), 20)
    await expect(pending).rejects.toThrow()
    expect(seen.length).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('rejects a pre-aborted dispatch after one provider attempt', async () => {
    const bench = await boot({ retryMaxAttempts: 3, retryInitialDelayMs: 10_000, retryMaxDelayMs: 10_000 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => Promise.reject(new GenerationRateLimitedError('limited')),
    ])
    bench.runtime.register(provider)
    const controller = new AbortController()
    controller.abort()
    await expect(bench.runtime.generateImage({ prompt: 'a cat' }, controller.signal)).rejects.toThrow()
    expect(seen.length).toBe(1)
    await bench.ctx.fiber.dispose()
  })

  it('times out hanging attempts and exhausts the retry budget', async () => {
    const bench = await boot({ requestTimeoutMs: 20, retryMaxAttempts: 2, retryInitialDelayMs: 5, retryMaxDelayMs: 5 })
    const { provider, seen } = scriptProvider('pollinations', [
      () => new Promise<ProviderImage>(() => {}),
      () => new Promise<ProviderImage>(() => {}),
    ])
    bench.runtime.register(provider)
    await expect(bench.runtime.generateImage({ prompt: 'a cat' })).rejects.toThrow(GenerationTimeoutError)
    expect(seen.length).toBe(2)
    await bench.ctx.fiber.dispose()
  })
})
