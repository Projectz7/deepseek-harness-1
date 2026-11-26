/**
 * voice domain zod schemas. The speech-synthesis surface has no wire
 * envelope: the request arrives as query parameters (all strings), so its
 * request schema parses the raw query-parameter object into the method's
 * exact request shape.
 */

import { z } from 'zod'
import type { VoiceApi } from './voice.ts'

/**
 * Longest digest the endpoint synthesizes; matches the browser client's
 * spoken-line extraction bound, so a digest the loop is willing to speak is
 * always accepted here.
 */
export const VOICE_TTS_MAX_TEXT_CHARS = 400

/** Neural voice short names the endpoint forwards (e.g. `pt-BR-FranciscaNeural`). */
export const VOICE_TTS_NAME_PATTERN = /^[a-z]{2,3}-[A-Za-z]{2,8}-[A-Za-z]{2,48}$/

/** voice.tts query params → the tts request. */
export const voiceTtsQuerySchema = z
  .object({
    text: z.string().trim().min(1).max(VOICE_TTS_MAX_TEXT_CHARS),
    voice: z.string().regex(VOICE_TTS_NAME_PATTERN).optional(),
  }) satisfies z.ZodType<Parameters<VoiceApi['tts']>[0]>
