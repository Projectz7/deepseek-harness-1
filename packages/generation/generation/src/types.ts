/** Generation capability vocabulary. @module @deepseek-ai/dsh-generation/types */

import type { ImageMediaType } from '@deepseek-ai/dsh-attachment'

/**
 * Caller-side image generation request. Omitted fields get deployment
 * defaults when the runtime resolves the request into a
 * {@link ImageGenerationSpec}.
 */
export interface ImageGenerationRequest {
  /** Complete drawing instructions; providers send this text verbatim. */
  prompt: string
  /** Desired raster width in pixels. */
  width?: number
  /** Desired raster height in pixels. */
  height?: number
  /** Deterministic sampling seed; omitted means one per-call derived seed. */
  seed?: number
  /** Provider-specific model id; omitted means the active provider's default model. */
  model?: string
}

/**
 * Fully-resolved image spec handed to a provider. Every field is concrete:
 * sides are clamped into the deployment caps, and the seed is always present
 * so a conversation can refine one generation with the same seed.
 */
export interface ImageGenerationSpec {
  /** Trimmed, non-empty drawing instructions. */
  prompt: string
  /** Raster width within the deployment caps. */
  width: number
  /** Raster height within the deployment caps. */
  height: number
  /** Sampling seed this generation uses. */
  seed: number
  /** Provider-specific model id, or `undefined` for the provider default. */
  model: string | undefined
}

/**
 * One mounted generation backend. The registry keys the provider under
 * {@link GenerationProvider.name}; dispatch resolves a request into a spec
 * and hands it to `generateImage`.
 */
export interface GenerationProvider {
  /** Registry id; unique and non-empty across mounted providers. */
  name: string
  /**
   * Produce one image for the resolved spec. Retryable failures reject with
   * `GenerationRateLimitedError` or `GenerationTransientError`; every other
   * rejection aborts the dispatch on first sight.
   * @param spec - the fully-resolved generation spec.
   * @param signal - cancellation for this attempt; the rejection must settle when it fires.
   * @returns the encoded image; the runtime enforces the deployment caps.
   */
  generateImage(spec: ImageGenerationSpec, signal: AbortSignal): Promise<ProviderImage>
}

/** Raw provider output before the runtime adds registry provenance. */
export interface ProviderImage {
  /** Encoded image bytes. */
  data: Uint8Array
  /** Media type of the encoded bytes, verified by the consumer before admission. */
  mediaType: ImageMediaType
  /** Actual encoded width in pixels. */
  width: number
  /** Actual encoded height in pixels. */
  height: number
}

/** One generated image with the provenance the response and log carry. */
export interface GeneratedImage extends ProviderImage {
  /** Registry id of the provider that produced the bytes. */
  provider: string
  /** The resolved seed this generation used. */
  seed: number
  /** The resolved model id this generation used, or `undefined` for the provider default. */
  model: string | undefined
}

/** Facts recorded on `generation/completed` for one finished image generation. */
export interface ImageGenerationRecord {
  /** Discriminant of the completed-generation record union. */
  kind: 'image'
  /** The resolved prompt the provider received. */
  prompt: string
  /** Registry id of the provider that produced the output. */
  provider: string
  /** The resolved model id, or `undefined` for the provider default. */
  model: string | undefined
  /** The resolved seed this generation used. */
  seed: number
  /** Actual output width in pixels. */
  width: number
  /** Actual output height in pixels. */
  height: number
  /** Encoded output byte length. */
  bytes: number
}

/** Discriminated union of completed-generation records. */
export type GenerationRecord = ImageGenerationRecord
