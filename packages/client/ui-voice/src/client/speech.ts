/**
 * Browser speech primitives for the voice loop: speech recognition (mic),
 * speech synthesis (voice replies), and the `Fala:` digest protocol.
 * Spoken digests prefer the host's free neural voice route when enabled,
 * falling back to the platform SpeechSynthesis on any failure.
 *
 * SpeechRecognition has no stable unprefixed DOM typing, so this module
 * declares the minimal structural surface it uses and feature-detects the
 * constructor at runtime (Chrome/Edge). SpeechSynthesis is standard DOM.
 * @module voice/speech
 */

/** One recognized alternative. */
export interface VoiceAlternative {
  readonly transcript: string
  readonly confidence: number
}

/** One recognition result (final or interim). */
export interface VoiceResult {
  readonly isFinal: boolean
  readonly length: number
  readonly [index: number]: VoiceAlternative
}

/** Recognition result list. */
export interface VoiceResultList {
  readonly length: number
  readonly [index: number]: VoiceResult
}

/** Minimal recognition event surface used by the loop. */
export interface VoiceRecognitionEvent {
  /** Index of the first NEW result in `results`; continuous-mode results accumulate, so iteration starts here to avoid duplicates. */
  readonly resultIndex: number
  readonly results: VoiceResultList
}

/** Minimal recognition error surface used by the loop. */
export interface VoiceRecognitionError {
  readonly error: string
}

/** Minimal SpeechRecognition surface used by the loop. */
export interface VoiceRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: VoiceRecognitionEvent) => void) | null
  onerror: ((event: VoiceRecognitionError) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

/** Recognition constructor shape. */
export interface VoiceRecognitionConstructor {
  new (): VoiceRecognition
}

/**
 * Feature-detect the recognition constructor (standard or webkit-prefixed).
 * @returns the constructor, or undefined where the browser has no mic API.
 */
export function recognitionConstructor(): VoiceRecognitionConstructor | undefined {
  const scope = window as unknown as {
    SpeechRecognition?: VoiceRecognitionConstructor
    webkitSpeechRecognition?: VoiceRecognitionConstructor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition
}

/**
 * Whether this browser can do both halves of the voice loop.
 * @returns true when recognition and synthesis are both available.
 */
export function voiceSupported(): boolean {
  return recognitionConstructor() !== undefined
    && typeof window.speechSynthesis !== 'undefined'
}

/**
 * Language pinned for recognition and synthesis. The shipped voice
 * dictionaries are pt-BR in both locale maps (the product's UI language),
 * so both halves of the loop listen and speak pt-BR regardless of the
 * active UI locale.
 */
export const VOICE_LANG = 'pt-BR'

/** Best Portuguese TTS voice, falling back to whatever speaks. */
function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices()
  return voices.find(voice => voice.lang.toLowerCase() === 'pt-br')
    ?? voices.find(voice => voice.lang.toLowerCase().startsWith('pt'))
    ?? voices[0]
}

/**
 * Speak one digest line. Cancels any in-flight speech first so turns never
 * overlap. With `neural`, first tries the host's free neural voice route
 * (`GET /api/voice.tts`, synthesized through the keyless Edge read-aloud
 * service); any failure — non-2xx, network, or playback — falls back to the
 * platform synthesizer, and `onend` still fires exactly once either way, so
 * the listen loop never stalls on a synthesis failure. Short by protocol
 * (the `Fala:` line), so the Chrome long-speech pause does not bite.
 * @param text - the digest to speak (already outcome-only, never reasoning).
 * @param onend - called when speaking finishes naturally.
 * @param neural - whether the neural voice route is preferred.
 */
export function speak(text: string, onend: () => void, neural = false): void {
  window.speechSynthesis.cancel()
  if (neural) {
    void speakNeural(text, onend).then((spoken) => {
      if (!spoken) browserSpeak(text, onend)
    })
    return
  }
  browserSpeak(text, onend)
}

/** Platform-synthesizer half of {@link speak}. */
function browserSpeak(text: string, onend: () => void): void {
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = VOICE_LANG
  utterance.rate = 1
  const voice = pickVoice()
  if (voice !== undefined) utterance.voice = voice
  utterance.onend = onend
  window.speechSynthesis.speak(utterance)
}

/**
 * In-flight neural audio. The module owns this browser primitive the same way
 * it drives the global `speechSynthesis`: one playback at a time, replaced by
 * the next speak and released by {@link stopSpeaking}.
 */
let activeAudio: HTMLAudioElement | undefined

/**
 * Neural half of {@link speak}: fetch the synthesized MP3 and play it.
 * @param text - the digest to speak.
 * @param onend - completion callback; fires when playback ends or errors
 * after starting (the loop continues either way).
 * @returns whether the neural channel took the digest (playback started or
 * completed); `false` tells the caller to fall back.
 */
async function speakNeural(text: string, onend: () => void): Promise<boolean> {
  let url: string | undefined
  try {
    const response = await fetch(`/api/voice.tts?text=${encodeURIComponent(text)}`)
    if (!response.ok) return false
    const blob = await response.blob()
    url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    // Object-held so the play() rejection path below reads the live flag:
    // onerror may fire (and settle) while play()'s promise is still rejecting.
    const state = { settled: false }
    const finish = (): void => {
      if (state.settled) return
      state.settled = true
      audio.onended = null
      audio.onerror = null
      if (activeAudio === audio) activeAudio = undefined
      URL.revokeObjectURL(url as string)
      onend()
    }
    audio.onended = finish
    audio.onerror = finish
    activeAudio = audio
    try {
      await audio.play()
    } catch {
      // Playback never started: no onend has fired, so the caller may fall
      // back. A playback that errored after starting already settled above.
      if (state.settled) return true
      audio.onended = null
      audio.onerror = null
      if (activeAudio === audio) activeAudio = undefined
      URL.revokeObjectURL(url)
      return false
    }
    return true
  } catch {
    if (url !== undefined) URL.revokeObjectURL(url)
    return false
  }
}

/** Stop any in-flight speech immediately, on both channels. */
export function stopSpeaking(): void {
  // The unmount path reaches this without browser speech synthesis.
  if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel()
  const audio = activeAudio
  activeAudio = undefined
  if (audio !== undefined) {
    audio.onended = null
    audio.onerror = null
    audio.pause()
  }
}



/**
 * Phrases that mean "stop talking" in pt-BR barge-in. Kept tiny and explicit:
 * the interruption recognizer runs for one short window while the digest is
 * spoken, so it must not try to understand full sentences.
 */
const BARGE_IN_WORDS = /\b(para|pare|pode parar|chega|cancela|cancele|espera|espera a\u00ed|segura)\b/i

/** State of one active barge-in watcher. */
interface BargeWatcher {
  stop(): void
}

/**
 * Listen briefly for a pt-BR stop phrase while the assistant is speaking.
 * Uses a second, short-lived SpeechRecognition instance (the main loop's
 * recognizer is not running during speech), calls `onInterrupt` once when a
 * stop phrase is heard, and always calls `onDone` when the window closes.
 * Feature-detection and all recognizer failures degrade to no interruption —
 * the spoken reply simply finishes, which is the current behavior.
 * @param onInterrupt - called once when a stop phrase is recognized.
 * @param onDone - called once when the watcher closes (stop phrase or timeout).
 * @param durationMs - how long to listen (defaults to the digest window).
 * @returns a handle whose stop() closes the watcher early.
 */
export function watchBargeIn(onInterrupt: () => void, onDone: () => void, durationMs = 6000): BargeWatcher {
  const Ctor = recognitionConstructor()
  let finished = false
  // Both are assigned once, before any callback can run, so they stay const.
  const rec = Ctor === undefined ? undefined : new Ctor()
  const timer = setTimeout(finish, durationMs)
  function finish(): void {
    if (finished) return
    finished = true
    if (timer !== undefined) clearTimeout(timer)
    if (rec !== undefined) {
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try { rec.abort() } catch { /* teardown race */ }
    }
    onDone()
  }
  if (rec === undefined) {
    // No recognizer: close on next tick so callers see a consistent async end.
    setTimeout(finish, 0)
    return { stop: finish }
  }
  rec.lang = VOICE_LANG
  rec.continuous = false
  rec.interimResults = true
  rec.maxAlternatives = 1
  rec.onresult = (event) => {
    let text = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i]
      if (result?.[0]?.transcript !== undefined) text += result[0].transcript + ' '
    }
    if (BARGE_IN_WORDS.test(text)) {
      onInterrupt()
      finish()
    }
  }
  rec.onerror = finish
  rec.onend = finish
  try {
    rec.start()
  } catch {
    finish()
  }
  return { stop: finish }
}

/** Maximum spoken digest length; the protocol keeps digests far shorter. */
const MAX_SPOKEN_CHARS = 400

/**
 * Extract the spoken digest: the LAST `Fala:` line of an assistant message.
 * The persona guarantees one line with at most two sentences (what was
 * accomplished + one follow-up question) — never step-by-step, never
 * reasoning. Returns undefined when the message carries no digest, in which
 * case the loop stays silent and listens instead of reading prose aloud.
 * @param text - full assistant message text.
 * @returns the trimmed `Fala:` digest, or undefined when the message has none.
 */
export function extractFalaLine(text: string): string | undefined {
  const matches = [...text.matchAll(/^Fala:\s*(.+?)\s*$/gim)]
  const last = matches[matches.length - 1]?.[1] ?? ''
  const spoken = last.trim().slice(0, MAX_SPOKEN_CHARS)
  return spoken === '' ? undefined : spoken
}

/** Assistant text-block shape (structural subset of the runtime node type). */
interface TextBlock {
  readonly kind: string
  readonly text?: unknown
}

/** Assistant node shape (structural subset of the runtime node type). */
interface AssistantNode {
  readonly kind: string
  readonly blocks?: readonly TextBlock[]
}

/**
 * Plain text of the most recent assistant message in a snapshot node list.
 * @param nodes - snapshot nodes, oldest first.
 * @returns the joined text blocks, or an empty string when no assistant node exists.
 */
export function lastAssistantText(nodes: ReadonlyArray<{ readonly kind: string }>): string {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node: AssistantNode | undefined = nodes[i]
    if (node?.kind !== 'assistant') continue
    const blocks = node.blocks ?? []
    return blocks
      .filter((block): block is TextBlock & { text: string } => block.kind === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join('')
  }
  return ''
}
