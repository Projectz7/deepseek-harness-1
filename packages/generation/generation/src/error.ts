/** Generation provider failures. @module @deepseek-ai/dsh-generation */

/**
 * Provider failure the configured retry policy may retry: rate limiting and
 * transient transport or server faults. Every other failure propagates to
 * the caller on the first attempt.
 */
export abstract class GenerationRetryableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

/** Provider rate-limit signal; carries the server's advisory wait when present. */
export class GenerationRateLimitedError extends GenerationRetryableError {
  /** Advisory wait in milliseconds parsed from the provider response, when present. */
  readonly retryAfterMs: number | undefined

  constructor(message: string, retryAfterMs?: number) {
    super(message)
    this.retryAfterMs = retryAfterMs
  }
}

/** Transient transport or server fault worth one more attempt. */
export class GenerationTransientError extends GenerationRetryableError {
}

/** Per-attempt wall-clock budget exhausted before the provider settled. */
export class GenerationTimeoutError extends GenerationTransientError {
}
