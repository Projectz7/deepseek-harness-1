/** Composer voice control: pt-BR dictation with a spoken reply loop. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './Jarvis.module.css'
import {
  BARGE_IN, recognitionConstructor, SEND_HOLD_MS,
  type SpeechRecognitionLike,
} from './voice.ts'

/** Business face supplied by the registration closure. */
export interface VoiceInjected {
  sendText: (text: string) => Promise<void>
}

export type VoiceButtonProps =
  PropsRuntime<'conversation.input.right'>
  & PropsLocale<'jarvis'>
  & InjectFace<VoiceInjected>

export function VoiceButton({ t, useSession, sendText }: VoiceButtonProps) {
  const [on, setOn] = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const running = useSession(state => state.running)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const holdRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stopRef = useRef(false)
  const spokenRef = useRef('')
  const liveRef = useRef({ sendText })
  useEffect(() => { liveRef.current = { sendText } })

  const clearHold = useCallback((): void => {
    if (holdRef.current !== undefined) clearTimeout(holdRef.current)
    holdRef.current = undefined
  }, [])

  const stopRecognition = useCallback((): void => {
    clearHold()
    const rec = recRef.current
    recRef.current = null
    if (rec !== null) {
      stopRef.current = true
      try { rec.stop() } catch { /* already stopped */ }
    }
    setListening(false)
  }, [clearHold])

  const speak = useCallback((text: string): void => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'pt-BR'
    let interrupted = false
    const Watcher = recognitionConstructor()
    const watcher = Watcher === undefined ? undefined : new Watcher()
    if (watcher !== undefined) {
      watcher.continuous = true
      watcher.interimResults = true
      watcher.lang = 'pt-BR'
      watcher.onresult = (event) => {
        let said = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          said += event.results[i]?.[0]?.transcript ?? ''
        }
        if (BARGE_IN.test(said)) {
          interrupted = true
          window.speechSynthesis.cancel()
          watcher.stop()
        }
      }
      try { watcher.start() } catch { /* barge-in unavailable */ }
    }
    utterance.onend = () => {
      setSpeaking(false)
      if (watcher !== undefined) { try { watcher.stop() } catch { /* noop */ } }
    }
    utterance.onerror = () => {
      setSpeaking(false)
      if (!interrupted) window.speechSynthesis.cancel()
    }
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }, [])

  const startListening = useCallback((): void => {
    const Ctor = recognitionConstructor()
    if (Ctor === undefined) return
    stopRecognition()
    stopRef.current = false
    const rec = new Ctor()
    rec.lang = 'pt-BR'
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    recRef.current = rec
    let transcript = ''
    const finish = (): void => {
      recRef.current = null
      setListening(false)
      const text = transcript.trim()
      if (text === '') return
      spokenRef.current = ''
      void liveRef.current.sendText(text)
    }
    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result?.isFinal === true) {
          const piece = (result[0]?.transcript ?? '').trim()
          if (piece !== '') transcript += (transcript === '' ? '' : ' ') + piece
        }
      }
      if (holdRef.current !== undefined) clearTimeout(holdRef.current)
      holdRef.current = setTimeout(() => {
        holdRef.current = undefined
        stopRef.current = true
        try { rec.stop() } catch { /* noop */ }
        finish()
      }, SEND_HOLD_MS)
    }
    rec.onerror = () => { clearHold(); finish() }
    rec.onend = () => {
      if (stopRef.current) { stopRef.current = false; return }
      clearHold()
      finish()
    }
    setListening(true)
    try { rec.start() } catch { setListening(false) }
  }, [stopRecognition, clearHold])

  const toggle = useCallback((): void => {
    setOn((previous) => {
      if (previous) { stopRecognition(); window.speechSynthesis?.cancel(); setSpeaking(false) }
      else startListening()
      return !previous
    })
  }, [startListening, stopRecognition])

  useEffect(() => {
    if (!on || running || listening || speaking) return
    const lines = (document.body.innerText || '').split(/\r?\n/)
    const line = [...lines].reverse().find(candidate => /^Fala:\s*\S/i.test(candidate))
    if (line === undefined || line === spokenRef.current) return
    spokenRef.current = line
    speak(line.replace(/^Fala:\s*/i, ''))
  }, [on, running, listening, speaking, speak])

  useEffect(() => () => {
    stopRecognition()
    window.speechSynthesis?.cancel()
  }, [stopRecognition])

  return (
    <button
      type="button"
      className={css.button}
      aria-label={t('voice')}
      aria-pressed={on}
      onClick={toggle}
      title={on ? t('voiceOn') : t('voiceOff')}
    >
      {on ? (speaking ? t('voiceSpeaking') : listening ? t('voiceListening') : t('voiceOnLabel')) : t('voiceLabel')}
    </button>
  )
}
