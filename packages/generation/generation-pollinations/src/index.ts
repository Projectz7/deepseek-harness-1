/**
 * `@deepseek-ai/dsh-generation-pollinations`: registers the keyless public
 * Pollinations image `GenerationProvider` with `ctx.generation`. A
 * function/namespace plugin (NOT a default-export service): the provider
 * registers INTO the seam's provider registry; the `ctx.generation` key is
 * owned by `@deepseek-ai/dsh-generation`.
 *
 * @module @deepseek-ai/dsh-generation-pollinations
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-generation'
import { PollinationsImageProvider } from './provider.ts'
import {
  POLLINATIONS_DEFAULT_BASE_URL,
  POLLINATIONS_DEFAULT_MAX_RESPONSE_BYTES,
  POLLINATIONS_DEFAULT_MODEL,
} from './provider.ts'

export {
  POLLINATIONS_DEFAULT_BASE_URL,
  POLLINATIONS_DEFAULT_MAX_RESPONSE_BYTES,
  POLLINATIONS_DEFAULT_MODEL,
  POLLINATIONS_PROVIDER_ID,
  PollinationsImageProvider,
} from './provider.ts'
export type { PollinationsProviderOptions } from './provider.ts'

/** Default `User-Agent`: an explicit product agent, never a browser disguise. */
export const DEFAULT_USER_AGENT = 'deepseek-harness/0.0.1 (+https://github.com/deepseek-ai/deepseek-harness)'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'generation-pollinations'

/** The generation seam this provider registers into. */
export const inject = ['generation']

/** Plugin config: endpoint, default model, transport byte budget, and `User-Agent` (all defaulted). */
export interface Config {
  /** Endpoint root; `/prompt/{prompt}` is appended. A trailing slash is trimmed. */
  baseUrl?: string
  /** Model sent when a request carries none. */
  model?: string
  /** Inclusive byte cap on one response body. */
  maxResponseBytes?: number
  /** `User-Agent` header sent on every request. */
  userAgent?: string
}

export const Config: z<Config> = z.object({
  baseUrl: z.string().default(POLLINATIONS_DEFAULT_BASE_URL),
  model: z.string().default(POLLINATIONS_DEFAULT_MODEL),
  maxResponseBytes: z.number().step(1).min(1).default(POLLINATIONS_DEFAULT_MAX_RESPONSE_BYTES),
  userAgent: z.string().default(DEFAULT_USER_AGENT),
})

/** Complete config after schemastery applies every field default. */
type ResolvedConfig = Required<Config>

/** Register the keyless Pollinations image provider with `ctx.generation`. */
export function apply(ctx: Context, config: Config): void {
  // schemastery (Config) has already filled every defaulted field.
  const resolved = config as ResolvedConfig
  let base: URL
  try {
    base = new URL(resolved.baseUrl)
  } catch (error: unknown) {
    throw new Error(`generation-pollinations: baseUrl must be an http(s) URL, got "${resolved.baseUrl}"`, { cause: error })
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error(`generation-pollinations: baseUrl must be an http(s) URL, got "${resolved.baseUrl}"`)
  }
  ctx.generation.register(new PollinationsImageProvider({
    baseUrl: base.toString().replace(/\/+$/, ''),
    model: resolved.model,
    maxResponseBytes: resolved.maxResponseBytes,
    userAgent: resolved.userAgent,
  }))
}
