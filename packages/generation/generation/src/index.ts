/**
 * Generation capability seam: a settings-driven provider registry with
 * retrying, timeout-bounded image dispatch and completed-generation records.
 * Providers register themselves; the active provider is the
 * `generation.provider` setting, and every completed generation is announced
 * on `generation/completed`.
 * @module @deepseek-ai/dsh-generation
 */

import { randomInt } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import {
  GenerationRateLimitedError,
  GenerationRetryableError,
  GenerationTimeoutError,
} from './error.ts'
import type {
  GeneratedImage,
  GenerationProvider,
  GenerationRecord,
  ImageGenerationRequest,
  ImageGenerationSpec,
  ProviderImage,
} from './types.ts'

/** Inclusive lower bound on each requested raster side. */
const MIN_IMAGE_SIDE = 16

/**
 * Inclusive schema ceiling on each raster side, matching the attachment
 * store's raw-dimension ceiling so no valid config can request a side the
 * store would refuse outright.
 */
const MAX_IMAGE_SIDE = 8192

/** Default raster width when a request omits its width. */
const DEFAULT_IMAGE_WIDTH = 1024

/** Default raster height when a request omits its height. */
const DEFAULT_IMAGE_HEIGHT = 1024

/**
 * Default inclusive cap on each resolved raster side, equal to the attachment
 * store's normalized dimension limit (`DEFAULT_NORMALIZED_IMAGE_MAX_DIMENSION`
 * in `dsh-attachment-local`): an image within this cap always fits the
 * store's normalized admission budget.
 */
const DEFAULT_MAX_IMAGE_DIMENSION = 2048

/**
 * Default inclusive byte cap on one generated image, equal to the attachment
 * store's normalized byte budget (`DEFAULT_NORMALIZED_IMAGE_MAX_BYTES` in
 * `dsh-attachment-local`), so an in-budget image also survives the store's
 * normalized re-encode.
 */
const DEFAULT_MAX_IMAGE_BYTES = 4 * 1024 * 1024

/** Exclusive upper bound for derived seeds, keeping seeds in the 31-bit range providers accept. */
const SEED_CEILING = 2 ** 31

/** Plugin config; `static Config` supplies every default. */
export interface Config {
  /** Registry id of the provider that handles dispatches. */
  provider?: string
  /** Raster width the runtime applies when a request omits its width. */
  imageWidth?: number
  /** Raster height the runtime applies when a request omits its height. */
  imageHeight?: number
  /** Inclusive cap on each resolved raster side. */
  maxImageDimension?: number
  /** Inclusive cap on one generated image's encoded byte length. */
  maxImageBytes?: number
  /** Provider attempts one dispatch may take. */
  retryMaxAttempts?: number
  /** Base backoff delay between provider attempts. */
  retryInitialDelayMs?: number
  /** Inclusive ceiling on one backoff delay. */
  retryMaxDelayMs?: number
  /** Wall-clock budget for one provider attempt. */
  requestTimeoutMs?: number
}

/** Config with every field resolved by `static Config`. */
export type ResolvedConfig = Required<Config>

/**
 * Reject cross-field misconfigurations the flat schema cannot express: the
 * deployment's default sides must respect the caps, and one backoff delay must
 * fit inside the ceiling.
 * @param config - the resolved section, schema-valid by construction.
 */
export function assertServiceableGenerationConfig(config: Config): void {
  const resolved = config as ResolvedConfig
  if (resolved.provider.trim().length === 0) {
    throw new Error('generation config: provider must be a non-empty registry id')
  }
  if (resolved.imageWidth > resolved.maxImageDimension || resolved.imageHeight > resolved.maxImageDimension) {
    throw new Error(`generation config: imageWidth/imageHeight (${resolved.imageWidth}/${resolved.imageHeight}) must not exceed maxImageDimension (${resolved.maxImageDimension})`)
  }
  if (resolved.retryInitialDelayMs > resolved.retryMaxDelayMs) {
    throw new Error(`generation config: retryInitialDelayMs (${resolved.retryInitialDelayMs}) must not exceed retryMaxDelayMs (${resolved.retryMaxDelayMs})`)
  }
}

/** Settings namespace owning the generation section. */
export const GENERATION_SETTINGS_NAMESPACE = settingsNamespace('generation')

/**
 * Wait `ms`, rejecting with the caller's abort reason when the signal fires
 * first.
 * @param ms - the delay in milliseconds.
 * @param signal - the caller's cancellation signal, when one is in flight.
 * @returns the delay completion.
 */
function abortableDelay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) {
    return new Promise((resolve) => { setTimeout(resolve, ms) })
  }
  const caller = signal
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(caller.reason)
    }
    const timer = setTimeout(() => {
      caller.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    caller.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Generation runtime: the provider registry plus dispatch. The active
 * provider is a deployment setting; every dispatch resolves one request into
 * a fully-concrete spec before touching the provider, applies the configured
 * retry policy to rate-limit and transient failures, bounds each attempt
 * with a wall-clock budget, and records every completed generation.
 */
export class GenerationRuntime extends Service {
  static Config: z<Config> = z.object({
    provider: z.string().default('pollinations'),
    imageWidth: z.number().step(1).min(MIN_IMAGE_SIDE).max(MAX_IMAGE_SIDE).default(DEFAULT_IMAGE_WIDTH),
    imageHeight: z.number().step(1).min(MIN_IMAGE_SIDE).max(MAX_IMAGE_SIDE).default(DEFAULT_IMAGE_HEIGHT),
    maxImageDimension: z.number().step(1).min(MIN_IMAGE_SIDE).max(MAX_IMAGE_SIDE).default(DEFAULT_MAX_IMAGE_DIMENSION),
    maxImageBytes: z.number().step(1).min(1).default(DEFAULT_MAX_IMAGE_BYTES),
    retryMaxAttempts: z.number().step(1).min(1).max(64).default(3),
    retryInitialDelayMs: z.number().step(1).min(0).max(60_000).default(1_000),
    retryMaxDelayMs: z.number().step(1).min(0).max(600_000).default(8_000),
    requestTimeoutMs: z.number().step(1).min(1).max(3_600_000).default(120_000),
  })

  /** The currently authoritative config: the settings section, or the composition entry. */
  private source: () => ResolvedConfig

  /** Mounted providers keyed by registry id. */
  private readonly providers = new Map<string, GenerationProvider>()

  constructor(ctx: Context, config: Config) {
    super(ctx, 'generation')
    // Schemastery fills these fields before construction; the type does not encode that step.
    const entry = config as ResolvedConfig
    assertServiceableGenerationConfig(entry)
    this.source = () => entry
    installSettingsSection(ctx, GENERATION_SETTINGS_NAMESPACE, GenerationRuntime.Config, entry, {
      validate: assertServiceableGenerationConfig,
      setSource: (current) => {
        this.source = current as () => ResolvedConfig
      },
      // Dispatch reads the source on every call, so no cached state needs
      // rebuilding when the settings document changes.
      onChange: () => {},
    })
  }

  /**
   * Register one generation provider. Registry ids are unique and non-empty;
   * registration is disposed with the calling plugin fiber.
   * @param provider - the provider implementation to mount.
   * @returns the disposer that unregisters the provider.
   */
  register(provider: GenerationProvider): () => void {
    const dispose = this.ctx.effect(function* (this: GenerationRuntime) {
      if (provider.name.trim().length === 0) {
        throw new Error('generation provider name must be non-empty')
      }
      if (this.providers.has(provider.name)) {
        throw new Error(`generation provider "${provider.name}" is already registered`)
      }

      this.providers.set(provider.name, provider)
      yield () => {
        this.providers.delete(provider.name)
      }
    }.bind(this), 'generation.register()')
    return () => void dispose()
  }

  /**
   * Resolve a request into a fully-concrete spec: prompt trimmed, sides
   * clamped into `[16, maxImageDimension]`, and the seed always present so a
   * later call can refine one generation deterministically.
   * @param request - the caller-side request with optional fields.
   * @returns the spec the active provider receives.
   */
  resolve(request: ImageGenerationRequest): ImageGenerationSpec {
    const settings = this.source()
    const prompt = request.prompt.trim()
    if (prompt.length === 0) {
      throw new Error('generation prompt must be a non-empty string')
    }
    if (request.model !== undefined && request.model.trim().length === 0) {
      throw new Error('generation model must be a non-empty string when provided')
    }
    const clamp = (side: number): number => Math.min(Math.max(side, MIN_IMAGE_SIDE), settings.maxImageDimension)
    return {
      prompt,
      width: clamp(request.width ?? settings.imageWidth),
      height: clamp(request.height ?? settings.imageHeight),
      seed: request.seed ?? randomInt(SEED_CEILING),
      model: request.model,
    }
  }

  /**
   * Generate one image on the active provider. The configured retry policy
   * covers rate-limit and transient failures; caller cancellation aborts the
   * provider attempt and any backoff wait.
   * @param request - the caller-side request with optional fields.
   * @param signal - cancellation for the whole dispatch, when one is in flight.
   * @returns the generated image with the resolved provenance attached.
   */
  async generateImage(request: ImageGenerationRequest, signal?: AbortSignal): Promise<GeneratedImage> {
    const spec = this.resolve(request)
    const provider = this.activeProvider()
    const settings = this.source()
    const output = await this.runWithRetry(attemptSignal => provider.generateImage(spec, attemptSignal), settings, signal)
    if (output.data.byteLength === 0) {
      throw new Error(`generation provider "${provider.name}" returned an empty image`)
    }
    if (output.data.byteLength > settings.maxImageBytes) {
      throw new Error(`generation provider "${provider.name}" returned ${output.data.byteLength} bytes, above the ${settings.maxImageBytes}-byte generation budget`)
    }
    if (output.width > settings.maxImageDimension || output.height > settings.maxImageDimension) {
      throw new Error(`generation provider "${provider.name}" returned ${output.width}x${output.height}, above the ${settings.maxImageDimension}px side cap`)
    }
    const record: GenerationRecord = {
      kind: 'image',
      prompt: spec.prompt,
      provider: provider.name,
      model: spec.model,
      seed: spec.seed,
      width: output.width,
      height: output.height,
      bytes: output.data.byteLength,
    }
    this.ctx.emit('generation/completed', record)
    return { ...output, provider: provider.name, seed: spec.seed, model: spec.model }
  }

  /** The provider the `generation.provider` setting names, failing loud when unmounted. */
  private activeProvider(): GenerationProvider {
    const name = this.source().provider
    const provider = this.providers.get(name)
    if (provider === undefined) {
      if (this.providers.size === 0) {
        throw new Error(`generation provider "${name}" is not registered: no generation provider is mounted`)
      }
      const mounted = [...this.providers.keys()].sort().join(', ')
      throw new Error(`generation provider "${name}" is not registered; mounted providers: ${mounted}`)
    }
    return provider
  }

  /**
   * Run one dispatch attempt loop: retryable failures consume the configured
   * backoff and attempt budget; every other error propagates on first sight.
   * @param run - one provider attempt parameterized by its composed signal.
   * @param settings - the dispatch-time retry and budget policy.
   * @param signal - cancellation for the whole loop, when one is in flight.
   * @returns the provider output of the first attempt that succeeds.
   */
  private async runWithRetry(
    run: (signal: AbortSignal) => Promise<ProviderImage>,
    settings: ResolvedConfig,
    signal: AbortSignal | undefined,
  ): Promise<ProviderImage> {
    let backoffMs = settings.retryInitialDelayMs
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.withTimeout(run, settings.requestTimeoutMs, signal)
      } catch (error: unknown) {
        if (!(error instanceof GenerationRetryableError) || attempt >= settings.retryMaxAttempts) throw error
        const advisory = error instanceof GenerationRateLimitedError ? error.retryAfterMs : undefined
        const delayMs = Math.min(advisory ?? backoffMs, settings.retryMaxDelayMs)
        backoffMs = Math.min(backoffMs * 2, settings.retryMaxDelayMs)
        await abortableDelay(delayMs, signal)
      }
    }
  }

  /**
   * Bound one attempt with the wall-clock budget: the timer aborts the
   * attempt's composed signal and rejects with {@link GenerationTimeoutError};
   * caller cancellation relays through the same controller.
   * @param run - one provider attempt parameterized by its composed signal.
   * @param timeoutMs - the attempt budget in milliseconds.
   * @param callerSignal - the caller's cancellation signal, when one is in flight.
   * @returns the attempt's output under the composed budget.
   */
  private withTimeout(
    run: (signal: AbortSignal) => Promise<ProviderImage>,
    timeoutMs: number,
    callerSignal: AbortSignal | undefined,
  ): Promise<ProviderImage> {
    const controller = new AbortController()
    let timedOut = false
    const relayAbort = () => { controller.abort() }
    if (callerSignal?.aborted) controller.abort()
    callerSignal?.addEventListener('abort', relayAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    const attempt = run(controller.signal)
    // The abort rejection below can settle first; the losing attempt
    // rejection must not leak unhandled.
    attempt.catch(() => {})
    return new Promise<ProviderImage>((resolve, reject) => {
      const onControllerAbort = () => {
        reject(timedOut
          ? new GenerationTimeoutError(`generation attempt exceeded the ${timeoutMs}ms request budget`)
          : controller.signal.reason)
      }
      if (controller.signal.aborted) onControllerAbort()
      else controller.signal.addEventListener('abort', onControllerAbort)
      attempt.then(resolve, reject)
    }).finally(() => {
      clearTimeout(timer)
      callerSignal?.removeEventListener('abort', relayAbort)
    })
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    generation: GenerationRuntime
  }

  interface Events {
    /**
     * Record one completed generation after its output passed the deployment
     * caps. Listeners must be synchronous recorders: throws fail the
     * generating call and returned promises are not awaited.
     * @param record - the completed generation with prompt, provider, and output facts.
     * @mode emit
     */
    'generation/completed'(record: GenerationRecord): void
  }
}

export {
  GenerationRateLimitedError,
  GenerationRetryableError,
  GenerationTimeoutError,
  GenerationTransientError,
} from './error.ts'
export type {
  GeneratedImage,
  GenerationProvider,
  GenerationRecord,
  ImageGenerationRecord,
  ImageGenerationRequest,
  ImageGenerationSpec,
  ProviderImage,
} from './types.ts'

export default GenerationRuntime
