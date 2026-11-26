/**
 * voice.tts host path: the GET media channel parses its query parameters
 * through the domain schema (400 on missing, blank, or oversized text and on
 * malformed voice names), forwards the resolved voice to the injected
 * synthesis seam, and mirrors status plus headers for HEAD. The built-in
 * Edge read-aloud synthesizer concatenates its stream into one audio/mpeg
 * response, answers 502 with the upstream reason on failure, and closes its
 * socket on both settled and aborted requests. Deployments with
 * `voiceTts: false` answer 503 before synthesis runs.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import ApiProxyService, { createApiProxy, toFetchHandler } from '@deepseek-ai/dsh-host-apiproxy'
import type { ApiProxyDefaults } from '@deepseek-ai/dsh-host-apiproxy'
import { DEFAULT_NEURAL_VOICE, resolveNeuralVoice, synthesizeNeuralSpeech } from '../src/voice-tts.ts'

const edge = vi.hoisted(() => {
  /** Fake read-aloud client: one instance per synthesis, socket close can fail. */
  class FakeEdgeTTS {
    static instances: FakeEdgeTTS[] = []
    static chunks: Uint8Array[] = [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]
    static handshakeError: Error | undefined
    static stall = false
    static closeThrows = false

    closed = false
    metadata: { voice: string; format: string } | undefined
    streamedText: string | undefined
    resumeStall: (() => void) | undefined
    rejectStall: ((error: Error) => void) | undefined

    async setMetadata(voice: string, format: string): Promise<void> {
      if (FakeEdgeTTS.handshakeError !== undefined) throw FakeEdgeTTS.handshakeError
      this.metadata = { voice, format }
    }

    toStream(text: string): { audioStream: AsyncIterable<Uint8Array> } {
      this.streamedText = text
      const chunks = FakeEdgeTTS.chunks
      const stall = FakeEdgeTTS.stall
      const onStall = (resume: () => void, reject: (reason: Error) => void): void => {
        this.resumeStall = resume
        this.rejectStall = reject
      }
      const audioStream = (async function* () {
        for (const chunk of chunks) {
          if (stall) {
            await new Promise<void>((resume, reject) => {
              onStall(resume, reject)
            })
          }
          yield chunk
        }
      })()
      return { audioStream }
    }

    close(): void {
      this.closed = true
      if (FakeEdgeTTS.closeThrows) throw new Error('socket already closed')
    }

    constructor() {
      FakeEdgeTTS.instances.push(this)
    }
  }
  return { FakeEdgeTTS, format: 'audio-24khz-48kbitrate-mono-mp3' }
})

vi.mock('msedge-tts', () => ({
  MsEdgeTTS: edge.FakeEdgeTTS,
  OUTPUT_FORMAT: { AUDIO_24KHZ_48KBITRATE_MONO_MP3: edge.format },
}))

beforeEach(() => {
  edge.FakeEdgeTTS.instances.length = 0
  edge.FakeEdgeTTS.chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]
  edge.FakeEdgeTTS.handshakeError = undefined
  edge.FakeEdgeTTS.stall = false
  edge.FakeEdgeTTS.closeThrows = false
})

/** The api object with an injectable synthesis seam, on the minimal context. */
async function buildApi(synthesizeSpeech?: ApiProxyDefaults['synthesizeSpeech']) {
  const ctx = new Context()
  await ctx.plugin(UserQuestionService)
  return createApiProxy(ctx, {
    defaultModelSelection: () => ({ provider: 'p', model: 'm' }),
    cwd: '/tmp',
    ...(synthesizeSpeech === undefined ? {} : { synthesizeSpeech }),
  })
}

const TTS_URL = 'http://host/api/voice.tts'

describe('voice.tts fetch route', () => {
  it('rejects requests without text with the schema 400', async () => {
    const api = await buildApi()
    const response = await toFetchHandler(api).fetch(new Request(TTS_URL))
    expect(response.status).toBe(400)
    expect(await response.text()).toBe('missing text or text longer than 400 characters')
  })

  it('rejects blank and oversized text with the schema 400', async () => {
    const api = await buildApi()
    const blank = await toFetchHandler(api).fetch(new Request(`${TTS_URL}?text=${encodeURIComponent('   ')}`))
    expect(blank.status).toBe(400)
    const long = await toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=${'a'.repeat(401)}`),
    )
    expect(long.status).toBe(400)
    expect(await long.text()).toBe('missing text or text longer than 400 characters')
  })

  it('rejects malformed voice names with the schema 400', async () => {
    const api = await buildApi()
    const response = await toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=oi&voice=nope`),
    )
    expect(response.status).toBe(400)
  })

  it('trims the text and forwards the default voice to the synthesis seam', async () => {
    const synthesizeSpeech = vi.fn(
      async (_text: string, _voice: string, _signal: AbortSignal) =>
        new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }),
    )
    const api = await buildApi(synthesizeSpeech)
    const response = await toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=${encodeURIComponent('  Olá, tudo bem?  ')}`),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('audio/mpeg')
    expect(await response.text()).toBe('mp3')
    const [text, voice, signal] = synthesizeSpeech.mock.calls[0]!
    expect(text).toBe('Olá, tudo bem?')
    expect(voice).toBe(DEFAULT_NEURAL_VOICE)
    expect(signal.aborted).toBe(false)
  })

  it('forwards an explicit valid voice name verbatim', async () => {
    const synthesizeSpeech = vi.fn(async () => new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }))
    const api = await buildApi(synthesizeSpeech)
    const response = await toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=oi&voice=pt-BR-AntonioNeural`),
    )
    expect(response.status).toBe(200)
    expect(synthesizeSpeech).toHaveBeenCalledWith('oi', 'pt-BR-AntonioNeural', expect.any(AbortSignal))
  })

  it('mirrors status and headers for HEAD without a body', async () => {
    const api = await buildApi(async () => new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }))
    const response = await toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=oi`, { method: 'HEAD' }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('audio/mpeg')
    expect((await response.arrayBuffer()).byteLength).toBe(0)
  })

  it('answers 503 before synthesis when the deployment disables voiceTts', async () => {
    const ctx = new Context()
    await ctx.plugin(UserQuestionService)
    const service = new ApiProxyService(ctx, { voiceTts: false })
    const response = await toFetchHandler(service).fetch(new Request(`${TTS_URL}?text=oi`))
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('neural voice synthesis is disabled by deployment configuration')
  })

  it('validates voiceTts as an optional boolean', () => {
    expect(ApiProxyService.Config({ voiceTts: false })).toMatchObject({ voiceTts: false })
    expect(ApiProxyService.Config({ voiceTts: true })).toMatchObject({ voiceTts: true })
    expect(() => ApiProxyService.Config({ voiceTts: 'yes' as never })).toThrow()
  })

  it('streams the seam failure body through unchanged', async () => {
    const api = await buildApi(async () =>
      new Response('speech synthesis is unavailable: egress blocked', { status: 502 }))
    const response = await toFetchHandler(api).fetch(new Request(`${TTS_URL}?text=oi`))
    expect(response.status).toBe(502)
    expect(await response.text()).toBe('speech synthesis is unavailable: egress blocked')
  })

  it('forces non-GET/HEAD verbs into the write fence without synthesizing', async () => {
    const synthesizeSpeech = vi.fn(async () => new Response('mp3'))
    const api = await buildApi(synthesizeSpeech)
    const response = await toFetchHandler(api).fetch(new Request(`${TTS_URL}?text=oi`, { method: 'POST' }))
    expect(response.status).toBe(415)
    expect(synthesizeSpeech).not.toHaveBeenCalled()
  })

  it('propagates request cancellation as a rejection', async () => {
    const api = await buildApi(async (_text: string, _voice: string, signal: AbortSignal) => {
      signal.throwIfAborted()
      return new Response('mp3')
    })
    const controller = new AbortController()
    controller.abort()
    await expect(toFetchHandler(api).fetch(
      new Request(`${TTS_URL}?text=oi`, { signal: controller.signal }),
    )).rejects.toBeInstanceOf(DOMException)
  })
})

describe('synthesizeNeuralSpeech', () => {
  it('concatenates the synthesis stream into one audio/mpeg response', async () => {
    const response = await synthesizeNeuralSpeech('digest', 'pt-BR-FranciscaNeural', new AbortController().signal)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('audio/mpeg')
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4, 5])
    const tts = edge.FakeEdgeTTS.instances[0]!
    expect(tts.metadata).toEqual({ voice: 'pt-BR-FranciscaNeural', format: edge.format })
    expect(tts.streamedText).toBe('digest')
    expect(tts.closed).toBe(true)
  })

  it('survives a socket close that fails after a settled stream', async () => {
    edge.FakeEdgeTTS.closeThrows = true
    const response = await synthesizeNeuralSpeech('digest', DEFAULT_NEURAL_VOICE, new AbortController().signal)
    expect(response.status).toBe(200)
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4, 5])
    expect(edge.FakeEdgeTTS.instances[0]!.closed).toBe(true)
  })

  it('answers 502 with the upstream reason when the metadata handshake fails', async () => {
    edge.FakeEdgeTTS.handshakeError = new Error('handshake refused')
    const response = await synthesizeNeuralSpeech('digest', DEFAULT_NEURAL_VOICE, new AbortController().signal)
    expect(response.status).toBe(502)
    expect(await response.text()).toBe('speech synthesis is unavailable: handshake refused')
    expect(edge.FakeEdgeTTS.instances[0]!.closed).toBe(true)
  })

  it('rejects rather than 502 when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(synthesizeNeuralSpeech('digest', DEFAULT_NEURAL_VOICE, controller.signal))
      .rejects.toBeInstanceOf(DOMException)
    expect(edge.FakeEdgeTTS.instances[0]!.closed).toBe(true)
  })

  it('closes the socket and rejects when the request aborts mid-stream', async () => {
    edge.FakeEdgeTTS.stall = true
    edge.FakeEdgeTTS.chunks = [new Uint8Array([1])]
    edge.FakeEdgeTTS.closeThrows = true
    const controller = new AbortController()
    const synthesis = synthesizeNeuralSpeech('digest', DEFAULT_NEURAL_VOICE, controller.signal)
    await vi.waitFor(() => { expect(edge.FakeEdgeTTS.instances[0]!.rejectStall).toBeDefined() })
    controller.abort()
    expect(edge.FakeEdgeTTS.instances[0]!.closed).toBe(true)
    edge.FakeEdgeTTS.instances[0]!.rejectStall?.(new DOMException('This operation was aborted', 'AbortError'))
    await expect(synthesis).rejects.toBeInstanceOf(DOMException)
  })
})

describe('resolveNeuralVoice', () => {
  it('defaults to the pt-BR digest voice and passes explicit names through', () => {
    expect(resolveNeuralVoice(undefined)).toBe(DEFAULT_NEURAL_VOICE)
    expect(resolveNeuralVoice('pt-BR-AntonioNeural')).toBe('pt-BR-AntonioNeural')
  })
})
