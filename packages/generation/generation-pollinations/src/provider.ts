/**
 * Keyless public Pollinations image provider for `ctx.generation`: one
 * anonymous HTTP GET per attempt against
 * `https://image.pollinations.ai/prompt/{prompt}` with the resolved spec as
 * query fields (`width`, `height`, `model`, `nologo=true`, `seed`), the
 * response bytes probed for media type and dimensions, and every failure
 * classified for the runtime's retry policy. The endpoint is public, free,
 * and needs no authentication; the request carries no credentials.
 * @module @deepseek-ai/dsh-generation-pollinations/provider
 */

import { probeImage } from '@deepseek-ai/dsh-attachment-local/src/image.ts'
import { GenerationRateLimitedError, GenerationTransientError } from '@deepseek-ai/dsh-generation'
import type { GenerationProvider, ImageGenerationSpec, ProviderImage } from '@deepseek-ai/dsh-generation'

/** Registry id this provider mounts under; the `generation.provider` default names it. */
export const POLLINATIONS_PROVIDER_ID = 'pollinations'

/** Default endpoint root; `/prompt/{prompt}` is appended. */
export const POLLINATIONS_DEFAULT_BASE_URL = 'https://image.pollinations.ai'

/** Default model sent when a spec carries none. */
export const POLLINATIONS_DEFAULT_MODEL = 'flux'

/**
 * Default inclusive byte cap on one response body: the attachment store's
 * raw admission ceiling (`DEFAULT_MAX_IMAGE_BYTES` in `dsh-attachment-local`),
 * so the transport never buffers more than the largest image the store could
 * admit raw.
 */
export const POLLINATIONS_DEFAULT_MAX_RESPONSE_BYTES = 20 * 1024 * 1024

/** Byte budget read from an error body for diagnostics. */
const ERROR_SNIPPET_BYTES = 4096

/** Characters of the decoded error snippet kept in the failure message. */
const ERROR_SNIPPET_CHARS = 200

/** Resolved provider options; the plugin's schemastery Config supplies defaults. */
export interface PollinationsProviderOptions {
  /** Endpoint root without a trailing slash; `/prompt/{prompt}` is appended. */
  baseUrl: string
  /** Model sent when a spec carries none. */
  model: string
  /** Inclusive byte cap on one response body; an over-cap read fails instead of truncating. */
  maxResponseBytes: number
  /** `User-Agent` header sent on every request. */
  userAgent: string
}

/** The keyless public Pollinations image provider. */
export class PollinationsImageProvider implements GenerationProvider {
  readonly name = POLLINATIONS_PROVIDER_ID

  constructor(private readonly options: PollinationsProviderOptions) {}

  async generateImage(spec: ImageGenerationSpec, signal: AbortSignal): Promise<ProviderImage> {
    if (signal.aborted) throw signal.reason
    let response: Response
    try {
      response = await fetch(this.requestUrl(spec), {
        method: 'GET',
        headers: { accept: 'image/*', 'user-agent': this.options.userAgent },
        signal,
      })
    } catch (error: unknown) {
      throw translateTransport(error, signal)
    }
    if (response.status === 429) {
      await response.body?.cancel()
      throw new GenerationRateLimitedError(
        'pollinations rate-limited the image request (HTTP 429)',
        retryAfterMsFrom(response.headers.get('retry-after')),
      )
    }
    if (response.status === 408 || response.status >= 500) {
      await response.body?.cancel()
      throw new GenerationTransientError(`pollinations image request failed with HTTP ${response.status}`)
    }
    if (!response.ok) {
      const detail = await errorSnippet(response, signal)
      throw new Error(`pollinations image request failed with HTTP ${response.status}${detail}`)
    }
    const data = await boundedBodyBytes(response, this.options.maxResponseBytes, signal)
    try {
      const detected = await probeImage(data)
      return { data, mediaType: detected.mediaType, width: detected.width, height: detected.height }
    } catch (error: unknown) {
      throw new Error(`pollinations returned ${data.byteLength} bytes that are not a decodable image`, { cause: error })
    }
  }

  /** The anonymous GET the endpoint documents, with the resolved spec as query fields. */
  private requestUrl(spec: ImageGenerationSpec): URL {
    const url = new URL(`${this.options.baseUrl}/prompt/${encodeURIComponent(spec.prompt)}`)
    url.searchParams.set('width', String(spec.width))
    url.searchParams.set('height', String(spec.height))
    url.searchParams.set('model', spec.model ?? this.options.model)
    url.searchParams.set('nologo', 'true')
    url.searchParams.set('seed', String(spec.seed))
    return url
  }
}

/**
 * Read one response body up to `cap` bytes. A body that grows past the cap
 * fails instead of truncating: a cut image is corrupt bytes, and a retry
 * rebuilds the identical oversize output from the same seed.
 * @param response - the response whose complete body is read.
 * @param cap - inclusive byte budget for the complete body.
 * @param signal - cancellation for the read; a mid-read abort settles the rejection.
 * @returns the complete body bytes.
 */
async function boundedBodyBytes(response: Response, cap: number, signal: AbortSignal): Promise<Uint8Array> {
  /* v8 ignore next 2 -- a fetch Response always exposes a body stream; the null guard is defensive. */
  if (response.body === null) return new Uint8Array(0)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let overCap = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (total + value.byteLength > cap) {
        overCap = true
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } catch (error: unknown) {
    throw translateTransport(error, signal)
  } finally {
    /* v8 ignore next 4 -- cancel resolves on completed or failed streams; this is socket-release hygiene. */
    await reader.cancel().catch(() => {
      // The bytes are already collected or the rejection owns the outcome;
      // cancel only releases the connection.
    })
  }
  if (overCap) throw new Error(`response body exceeds the ${cap}-byte read budget`)
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/**
 * Read a bounded diagnostic snippet from an error response body for the
 * failure message.
 * @param response - the non-2xx response whose body is summarized.
 * @param signal - cancellation shared with the attempt; an aborted snippet read is dropped, not fatal.
 * @returns a single-line suffix naming the body's start, or an empty string when the body carries nothing readable.
 */
async function errorSnippet(response: Response, signal: AbortSignal): Promise<string> {
  try {
    const bytes = await boundedBodyBytes(response, ERROR_SNIPPET_BYTES, signal)
    const text = new TextDecoder().decode(bytes).replace(/\s+/g, ' ').trim().slice(0, ERROR_SNIPPET_CHARS)
    return text.length > 0 ? `: ${text}` : ''
  } catch {
    // The snippet is best-effort diagnostics; the HTTP status already names
    // the failure, so an unreadable error body adds nothing.
    return ''
  }
}

/**
 * Parse the advisory `Retry-After` header: only integer seconds are
 * understood; HTTP-date values and malformed text carry no advisory (the
 * runtime falls back to its own backoff).
 * @param header - the raw `Retry-After` value, when the response carries one.
 * @returns the advisory wait in milliseconds, or `undefined` when absent or unparsable.
 */
function retryAfterMsFrom(header: string | null): number | undefined {
  if (header === null || header.trim().length === 0) return undefined
  const seconds = Number(header)
  return Number.isInteger(seconds) && seconds >= 0 ? seconds * 1000 : undefined
}

/**
 * Classify one transport-phase failure: an aborted signal rethrows the abort
 * reason (the runtime owns what the caller sees for timeouts and caller
 * cancellation), and any other failure is a transient fault the retry policy
 * may retry.
 * @param error - the fetch or stream rejection to classify.
 * @param signal - the attempt signal, aborted when the failure came from cancellation.
 * @returns the rejection to propagate.
 */
function translateTransport(error: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return signal.reason
  return new GenerationTransientError(`pollinations image request transport failed: ${String(error)}`)
}
