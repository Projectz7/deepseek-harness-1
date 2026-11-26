/**
 * voice domain contract: host-only speech synthesis — the spoken-digest media
 * channel, keyed to the downloads family. No wire envelope: the carrier's
 * GET route answers it directly, and the browser `IApiClient` never exposes
 * it.
 */

/** Host-only speech-synthesis surface (no wire envelope; absent from IApiClient). */
export interface VoiceApi {
  /**
   * Synthesize one spoken digest as an MP3 media response through the
   * keyless Microsoft Edge read-aloud service. The carrier's GET route
   * answers this directly; the browser never calls it.
   * @param request - the digest text (trimmed, at most 400 characters) and
   * the optional neural voice short name; an absent voice keeps the pt-BR
   * default.
   * @param signal - cancellation for the synthesis stream.
   * @returns the audio/mpeg response; an empty or oversized text answers
   * 400 before any byte is produced, an upstream synthesis failure 502,
   * and a deployment that disabled the route 503.
   */
  tts(request: { text: string; voice?: string | undefined }, signal: AbortSignal): Promise<Response>
}
