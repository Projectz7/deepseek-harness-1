/**
 * Model-facing `generate_image` tool over `ctx.generation`. This package owns schemas, validation,
 * prompt guidance, attachment admission, and presentation, never concrete providers. The tool is
 * composition-conditional: it registers only while an attachment store is mounted, and stays
 * visible-with-structured-error when the active generation provider is unavailable.
 * @module @deepseek-ai/dsh-tool-generate-image
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { applyGenerateImageTool } from './generate-image.ts'

export {
  applyGenerateImageTool,
  assertImageCapableRoute,
  composeGenerationPrompt,
  formatGenerateImageOutput,
  generatedImageFileName,
  imageRefFromValue,
} from './generate-image.ts'
export type { GenerateImageValue } from './generate-image.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'tool-generate-image'

/** Services required by the image generation tool. */
export const inject = ['tools', 'generation', 'systemPrompt']

/**
 * Default cooperative tool-call timeout budget (ms) for `generate_image`. Covers
 * the generation seam's worst-case dispatch under its default config — three
 * attempts of a 120s request timeout plus backoff delays — with headroom.
 */
export const DEFAULT_GENERATE_IMAGE_TOOL_TIMEOUT_MS = 420_000

/** Plugin config: the cooperative timeout budget for `generate_image`. */
export interface Config {
  /** Cooperative timeout budget (ms) for `generate_image`. Defaults to 420000. */
  timeoutMs?: number
}

export const Config: z<Config> = z.object({
  timeoutMs: z.number().max(MAX_TIMER_DELAY_MS).default(DEFAULT_GENERATE_IMAGE_TOOL_TIMEOUT_MS),
})

/** Complete config after schemastery applies every field default. */
type ResolvedConfig = Required<Config>

/** The configured timeout must be a positive integer within the timer-delay ceiling. */
function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_TIMER_DELAY_MS) {
    throw new Error(`tool-generate-image: ${name} must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
}

/**
 * Register `generate_image` while an attachment store is mounted. Without a
 * durable store there is nowhere to commit the generated image, so the tool
 * stays withdrawn rather than failing on every call; `src/generate-image.ts`
 * still re-checks `ctx.get('attachments')` for direct callers. The cooperative
 * timeout budget (`timeoutMs`, default 420000) is resolved here and attached to
 * the tool as `ToolDefinition.timeoutMs` for
 * `@deepseek-ai/dsh-tool-call-timeout-policy` to enforce. The tool's disposer is
 * fiber-scoped (the effect-based registries clean up on dispose), so no manual
 * teardown is needed.
 */
export function apply(ctx: Context, config: Config): void {
  // schemastery (Config) has already filled every defaulted field.
  const resolved = config as ResolvedConfig
  assertPositiveInteger('timeoutMs', resolved.timeoutMs)
  ctx.inject(['attachments'], (imageCtx) => {
    applyGenerateImageTool(imageCtx, { timeoutMs: resolved.timeoutMs })
  })
}
