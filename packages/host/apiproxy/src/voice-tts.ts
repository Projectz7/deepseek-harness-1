/**
 * Host-side neural speech synthesis: one spoken digest in, one MP3 media
 * response out, through the keyless Microsoft Edge read-aloud service
 * (`msedge-tts`). One `MsEdgeTTS` instance per request — its metadata
 * handshake opens a dedicated WebSocket, so instances are never reused
 * across requests. Request cancellation closes the stream and the socket
 * through one abort listener; a synthesis failure answers 502 with the
 * upstream reason so the browser client can fall back to its platform
 * speech synthesizer. The default voice is a live-listed pt-BR neural
 * voice; unknown names are not validated here — the upstream service
 * rejects them and the failure path is the same 502.
 * @module
 */

import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'

/** pt-BR neural voice used when a request names none (live-listed short name). */
export const DEFAULT_NEURAL_VOICE = 'pt-BR-FranciscaNeural'

/** One synthesized spoken digest: the MP3 bytes and their media type. */
export interface NeuralSpeech {
  /** Concatenated audio chunks from the synthesis stream. */
  readonly audio: Uint8Array
}

/**
 * Resolve the neural voice for one synthesis request.
 * @param voice - the optional short name from the request query.
 * @returns the short name to synthesize with.
 */
export function resolveNeuralVoice(voice: string | undefined): string {
  return voice ?? DEFAULT_NEURAL_VOICE
}

/**
 * Synthesize one spoken digest through the Edge read-aloud service.
 * @param text - the digest text to speak (trimmed, at most 400 characters).
 * @param voice - the neural voice short name to synthesize with.
 * @param signal - cancellation; closes the synthesis stream and socket.
 * @returns the audio/mpeg response, or 502 with the upstream reason when
 * synthesis fails.
 */
export async function synthesizeNeuralSpeech(text: string, voice: string, signal: AbortSignal): Promise<Response> {
  const tts = new MsEdgeTTS()
  const close = () => {
    try {
      tts.close()
    } catch { /* close after a settled stream: the socket is already gone */ }
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(text)
    const chunks: Uint8Array[] = []
    for await (const chunk of audioStream) chunks.push(chunk as Uint8Array)
    signal.throwIfAborted()
    const total = chunks.reduce((size, chunk) => size + chunk.byteLength, 0)
    const audio = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      audio.set(chunk, offset)
      offset += chunk.byteLength
    }
    return new Response(audio, { headers: { 'content-type': 'audio/mpeg' } })
  } catch (error) {
    signal.throwIfAborted()
    const reason = error instanceof Error ? error.message : String(error)
    return new Response(`speech synthesis is unavailable: ${reason}`, { status: 502 })
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
