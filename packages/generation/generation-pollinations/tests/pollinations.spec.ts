/** Pollinations image provider: request construction, byte probing, and failure classification. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { Context } from '@deepseek-ai/cordis'
import GenerationRuntime from '@deepseek-ai/dsh-generation'
import { GenerationRetryableError, GenerationTransientError } from '@deepseek-ai/dsh-generation'
import type { ImageGenerationSpec } from '@deepseek-ai/dsh-generation'
import * as plugin from '@deepseek-ai/dsh-generation-pollinations'
import { POLLINATIONS_PROVIDER_ID, PollinationsImageProvider } from '@deepseek-ai/dsh-generation-pollinations'
import type { PollinationsProviderOptions } from '@deepseek-ai/dsh-generation-pollinations'

const options: PollinationsProviderOptions = {
  baseUrl: 'https://image.pollinations.ai',
  model: 'flux',
  maxResponseBytes: 20 * 1024 * 1024,
  userAgent: 'test-agent/1.0',
}

/** A fully-resolved spec with per-test overrides. */
function spec(overrides: Partial<ImageGenerationSpec> = {}): ImageGenerationSpec {
  return { prompt: 'a red cube on snow', width: 1024, height: 768, seed: 42, model: undefined, ...overrides }
}

/** The provider under test with per-test option overrides. */
function provider(overrides: Partial<PollinationsProviderOptions> = {}): PollinationsImageProvider {
  return new PollinationsImageProvider({ ...options, ...overrides })
}

/** A small flat PNG of the given raster size. */
async function png(width = 4, height = 3): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: { r: 51, g: 102, b: 204, alpha: 1 } },
  }).png().toBuffer()
  const bytes = new Uint8Array(buffer.byteLength)
  bytes.set(buffer)
  return bytes
}

/** A stream that produces no bytes and fails when the signal fires. */
function stallingBody(signal: AbortSignal): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      signal.addEventListener('abort', () => { controller.error(signal.reason) }, { once: true })
    },
  })
}

/** A stream that fails immediately with a transport fault. */
function faultingBody(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new Error('socket reset'))
    },
  })
}

/** Capture the rejection of one provider attempt. */
async function rejection(pending: Promise<unknown>): Promise<unknown> {
  return await pending.catch((error: unknown) => error)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('pollinations image provider', () => {
  it('GETs the documented endpoint and returns the probed media type and dimensions', async () => {
    const bytes = await png(4, 3)
    const fetchMock = vi.fn(async (_url: URL) => new Response(bytes))
    vi.stubGlobal('fetch', fetchMock)
    const out = await provider().generateImage(spec(), new AbortController().signal)
    expect(out).toEqual({ data: bytes, mediaType: 'image/png', width: 4, height: 3 })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://image.pollinations.ai/prompt/a%20red%20cube%20on%20snow?width=1024&height=768&model=flux&nologo=true&seed=42',
    )
  })

  it('encodes the prompt for the path and sends the spec model over the default', async () => {
    const bytes = await png()
    const fetchMock = vi.fn(async (_url: URL) => new Response(bytes))
    vi.stubGlobal('fetch', fetchMock)
    await provider().generateImage(spec({ prompt: 'sunrise/mountain, café', model: 'turbo', seed: 7 }), new AbortController().signal)
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://image.pollinations.ai/prompt/sunrise%2Fmountain%2C%20caf%C3%A9?width=1024&height=768&model=turbo&nologo=true&seed=7',
    )
  })

  it('maps rate limiting to a retryable error honoring the advisory wait', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429, headers: { 'retry-after': '7' } })))
    const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
    expect(error).toBeInstanceOf(GenerationRetryableError)
    expect(error).toMatchObject({ retryAfterMs: 7000 })
  })

  it('carries no advisory for absent, blank, or unparsable retry-after headers', async () => {
    for (const retryAfter of [undefined, ' ', 'tomorrow']) {
      const headers = retryAfter === undefined ? {} : { 'retry-after': retryAfter }
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429, headers })))
      const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
      expect(error).toBeInstanceOf(GenerationRetryableError)
      expect(error).toMatchObject({ retryAfterMs: undefined })
    }
  })

  it('maps 408 and 5xx statuses to transient retryable errors', async () => {
    for (const status of [408, 500, 503]) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status })))
      const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
      expect(error).toBeInstanceOf(GenerationTransientError)
      expect((error as Error).message).toMatch(new RegExp(`HTTP ${status}`))
    }
  })

  it('fails non-retryable on other 4xx statuses, naming the error body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"unsupported model"}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })))
    const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(GenerationRetryableError)
    expect((error as Error).message).toMatch(/HTTP 400: .*unsupported model/)
  })

  it('still names the status when the error body is unreadable or whitespace-only', async () => {
    for (const body of [faultingBody(), '   ']) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 403 })))
      const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
      expect(error).not.toBeInstanceOf(GenerationRetryableError)
      expect((error as Error).message).toBe('pollinations image request failed with HTTP 403')
    }
  })

  it('rejects a 2xx body that is not a decodable image, whatever the header says', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>gateway error</html>', {
      status: 200,
      headers: { 'content-type': 'image/png' },
    })))
    const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
    expect(error).not.toBeInstanceOf(GenerationRetryableError)
    expect((error as Error).message).toBe(
      `pollinations returned ${'<html>gateway error</html>'.length} bytes that are not a decodable image`,
    )
  })

  it('fails an over-cap response body instead of truncating it', async () => {
    const bytes = await png()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes)))
    const error = await rejection(provider({ maxResponseBytes: bytes.byteLength - 1 })
      .generateImage(spec(), new AbortController().signal))
    expect(error).not.toBeInstanceOf(GenerationRetryableError)
    expect((error as Error).message).toBe(`response body exceeds the ${bytes.byteLength - 1}-byte read budget`)
  })

  it('maps a request-phase transport fault to a transient error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNRESET') }))
    const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
    expect(error).toBeInstanceOf(GenerationTransientError)
    expect((error as Error).message).toMatch(/transport failed: .*ECONNRESET/)
  })

  it('maps a mid-read transport fault to a transient error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(faultingBody(), { headers: { 'content-type': 'image/png' } })))
    const error = await rejection(provider().generateImage(spec(), new AbortController().signal))
    expect(error).toBeInstanceOf(GenerationTransientError)
    expect((error as Error).message).toMatch(/transport failed: .*socket reset/)
  })

  it('rejects a pre-aborted attempt with the abort reason without contacting the endpoint', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    controller.abort()
    const error = await rejection(provider().generateImage(spec(), controller.signal))
    expect(error).toMatchObject({ name: 'AbortError' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('settles with the abort reason when the signal fires mid-request', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: URL, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { reject(new Error('aborted mid-request')) }, { once: true })
    })))
    const controller = new AbortController()
    const pending = provider().generateImage(spec(), controller.signal)
    const settled = rejection(pending)
    controller.abort()
    expect(await settled).toMatchObject({ name: 'AbortError' })
  })

  it('settles with the abort reason when the signal fires mid-read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: URL, init: RequestInit) => new Response(
      stallingBody(init.signal as AbortSignal),
      { headers: { 'content-type': 'image/png' } },
    )))
    const controller = new AbortController()
    const pending = provider().generateImage(spec(), controller.signal)
    const settled = rejection(pending)
    controller.abort()
    expect(await settled).toMatchObject({ name: 'AbortError' })
  })
})

describe('generation-pollinations plugin registration', () => {
  /** Boot the seam plus the provider plugin with per-test config. */
  async function boot(config: Record<string, unknown> = {}): Promise<Context> {
    const ctx = new Context()
    await ctx.plugin(GenerationRuntime, {}).await()
    await ctx.plugin(plugin, config).await()
    return ctx
  }

  it('registers under the generation.provider default id and dispatches through the seam', async () => {
    const bytes = await png(2, 2)
    const fetchMock = vi.fn(async (_url: URL) => new Response(bytes))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = await boot({ baseUrl: 'https://pollinations.example.test/' })
    const out = await ctx.generation.generateImage({ prompt: 'a cat', seed: 9, model: 'turbo' })
    expect(out).toMatchObject({
      provider: 'pollinations',
      mediaType: 'image/png',
      width: 2,
      height: 2,
      seed: 9,
      model: 'turbo',
    })
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://pollinations.example.test/prompt/a%20cat?width=1024&height=1024&model=turbo&nologo=true&seed=9',
    )
    await ctx.fiber.dispose()
  })

  it('unmounts the provider with its plugin fiber (HMR-safe)', async () => {
    const ctx = new Context()
    await ctx.plugin(GenerationRuntime, {}).await()
    const fiber = await ctx.plugin(plugin, {}).await()
    // Mounted: a duplicate id fails loud while the provider owns the id.
    expect(() => ctx.generation.register({
      name: POLLINATIONS_PROVIDER_ID,
      generateImage: () => { throw new Error('never dispatched') },
    })).toThrow('generation provider "pollinations" is already registered')
    await fiber.dispose()
    // The registry id is free again: a same-name mount succeeds after disposal.
    const dispose = ctx.generation.register({
      name: POLLINATIONS_PROVIDER_ID,
      generateImage: () => { throw new Error('never dispatched') },
    })
    dispose()
    await ctx.fiber.dispose()
  })

  it('fails loud on a non-http(s) base URL at load', async () => {
    const ctx = new Context()
    await ctx.plugin(GenerationRuntime, {}).await()
    await expect(ctx.plugin(plugin, { baseUrl: 'ftp://example.test' }))
      .rejects.toThrow(/baseUrl must be an http\(s\) URL/)
    await expect(ctx.plugin(plugin, { baseUrl: 'not-a-url' }))
      .rejects.toThrow(/baseUrl must be an http\(s\) URL/)
    await ctx.fiber.dispose()
  })

  it('rejects a non-positive response budget at schema validation', async () => {
    const ctx = new Context()
    await ctx.plugin(GenerationRuntime, {}).await()
    await expect(ctx.plugin(plugin, { maxResponseBytes: 0 })).rejects.toThrow()
    await ctx.fiber.dispose()
  })

  it('is a namespace plugin: no default export, generation inject, loader name', () => {
    expect('default' in plugin).toBe(false)
    expect(plugin.name).toBe('generation-pollinations')
    expect(plugin.inject).toEqual(['generation'])
  })
})
