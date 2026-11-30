/**
 * Additive voice helpers: pt-BR speech recognition, the spoken `Fala:` line and
 * a deterministic floor arbiter. Pure module; no framework subscriptions.
 */

/** Browser SpeechRecognition constructor shape (vendor prefixes included). */
export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript?: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

/** Resolve the browser's SpeechRecognition constructor, if any. */
export function recognitionConstructor(): (new () => SpeechRecognitionLike) | undefined {
  const scope = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition
}

/** Stop phrases that hand the floor back to the owner. */
export const BARGE_IN = /\b(para|pare|chega|cancela|cancele|espera|segura)\b/i

/** Silence hold before heard speech is sent. */
export const SEND_HOLD_MS = 5000

/** Who currently owns the speaking floor. */
export type Floor = 'user' | 'reply' | 'announce' | 'pet' | 'reflex'

const RANK: Readonly<Record<Floor, number>> = {
  user: 0, reply: 1, reflex: 2, announce: 3, pet: 4,
}

/** Whether a claimant may take the floor from the current holder. */
export function canPreempt(current: Floor, candidate: Floor): boolean {
  return RANK[candidate] < RANK[current]
}

/**
 * Extract the last `Fala:` line from folded conversation nodes.
 * Accepts the stable text-part shape without importing UI node types.
 */
export function extractFalaLine(nodes: readonly unknown[]): string | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i] as { role?: string; content?: readonly unknown[] } | undefined
    if (node?.role !== 'assistant' || !Array.isArray(node.content)) continue
    let text = ''
    for (const part of node.content) {
      const p = part as { type?: string; text?: string } | undefined
      if (p?.type === 'text' && typeof p.text === 'string') text += p.text + '\n'
    }
    const lines = [...text.matchAll(/^Fala:\s*(.+?)\s*$/gim)].map(match => match[1] ?? '')
    const last = lines[lines.length - 1]
    if (last !== undefined && last.trim() !== '') return last.trim()
  }
  return undefined
}
