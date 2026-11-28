import { useCallback, useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the ui-conversation SlotMap merge (the input.right entry).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { VoiceActions } from './index.ts'
import type { createSpeakRepliesRowStore } from './settings-store.ts'
import { proactiveDecision } from '../floor.ts'
import styles from './VoiceControls.module.css'
import {
  extractFalaLine,
  lastAssistantText,
  recognitionConstructor,
  speak,
  stopSpeaking,
  voiceSupported,
  VOICE_LANG,
  watchBargeIn,
  type VoiceRecognition,
} from './speech.ts'

export type VoiceControlsProps = PropsRuntime<'conversation.input.right'>
  & PropsStore<ReturnType<typeof createSpeakRepliesRowStore>>
  & InjectFace<VoiceActions>
  & PropsLocale<'voice'>

/**
 * Silence pause before held speech is sent: the engine's own
 * end-of-utterance never decides the send, so breathing and mid-thought
 * pauses keep the mic open and continued speech merges into one message.
 */
const SEND_HOLD_MS = 5000

/**
 * Voice conversation toggle in the composer tool row. When on, every
 * finished turn speaks its `Fala:` digest (outcome + one question, never
 * reasoning), then the mic opens automatically; heard speech is sent as
 * the next message. The spoken-replies preference ('off' in General
 * Settings) skips the digest speech while keeping the loop hands-free.
 * Silence gets one spoken nudge with options, then the loop stands by
 * instead of spinning forever.
 */
export function VoiceControls(props: VoiceControlsProps) {
  const { useSession, useStore, sendText, t, useNeuralVoice } = props
  const running = useSession(s => s.running)
  const lastText = useSession(s => lastAssistantText(s.nodes))
  const neural = useNeuralVoice(s => s.neural)
  const speakReplies = useStore(state => state.speakReplies)

  const [voiceOn, setVoiceOn] = useState(false)
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)

  const voiceOnRef = useRef(false)
  const recRef = useRef<VoiceRecognition | null>(null)
  const holdRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stopRef = useRef(false)
  const roundsRef = useRef(0)
  const prevRunningRef = useRef(false)
  const spokenRef = useRef('')
  const liveRef = useRef({ sendText, t, neural, speakReplies })
  useEffect(() => {
    liveRef.current = { sendText, t, neural, speakReplies }
  })

  const clearHold = useCallback((): void => {
    const timer = holdRef.current
    holdRef.current = undefined
    if (timer !== undefined) clearTimeout(timer)
  }, [])

  const stopRecognition = useCallback((): void => {
    clearHold()
    const rec = recRef.current
    recRef.current = null
    if (rec !== null) {
      // Ignore the trailing onend this stop produces.
      stopRef.current = true
      try {
        rec.stop()
      } catch {
        // Already stopped between rounds; the flag above covers the echo.
      }
    }
    setListening(false)
  }, [clearHold])

  const bargeRef = useRef<{ stop(): void } | undefined>(undefined)

  const speakDigest = useCallback((text: string, after: () => void): void => {
    setSpeaking(true)
    // Barge-in: while the digest is spoken, listen briefly for a pt-BR stop
    // phrase. On interrupt, cut the speech and hand the mic straight back to
    // the owner; the normal `after` still runs once, via the watcher's done.
    let interrupted = false
    const watcher = watchBargeIn(() => {
      interrupted = true
      stopSpeaking()
    }, () => {
      if (bargeRef.current === watcher) bargeRef.current = undefined
      setSpeaking(false)
      after()
    })
    bargeRef.current = watcher
    speak(text, () => {
      if (interrupted) return
      watcher.stop()
    }, liveRef.current.neural)
  }, [])

  const setVoiceOnBoth = useCallback((on: boolean): void => {
    voiceOnRef.current = on
    setVoiceOn(on)
    if (on) {
      spokenRef.current = ''
      roundsRef.current = 0
    } else {
      clearHold()
      roundsRef.current = 0
      const rec = recRef.current
      recRef.current = null
      if (rec !== null) {
        rec.onresult = null
        rec.onerror = null
        rec.onend = null
        try {
          rec.abort()
        } catch {
          // Teardown races a natural end; handlers above are already detached.
        }
      }
      stopSpeaking()
      setListening(false)
      setSpeaking(false)
    }
  }, [clearHold])

  const handleSilence = useCallback((): void => {
    if (!voiceOnRef.current) return
    roundsRef.current += 1
    const { t } = liveRef.current
    // The floor arbiter keeps proactive speech out of the owner's way and out
    // of the quiet window; a silent round never speaks over user/reply.
    const decision = proactiveDecision(new Date().getHours(), roundsRef.current)
    if (decision === 'silent') return
    if (decision === 'standby') {
      speakDigest(t('standby'), () => {
        setVoiceOnBoth(false)
      })
      return
    }
    speakDigest(t('nudge'), () => {
      startListening()
    })
  }, [speakDigest, setVoiceOnBoth])

  const startListening = useCallback((): void => {
    if (!voiceOnRef.current) return
    const Ctor = recognitionConstructor()
    if (Ctor === undefined) return
    stopRecognition()
    stopRef.current = false
    setListening(true)
    const rec = new Ctor()
    rec.lang = VOICE_LANG
    // Continuous + interim keep the mic open across pauses; the SEND_HOLD_MS
    // silence hold — never the engine's own end-of-utterance — decides when
    // the heard speech is sent, so breathing never cuts a message short.
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    recRef.current = rec
    let transcript = ''
    const finishHearing = (): void => {
      recRef.current = null
      setListening(false)
      const text = transcript.trim()
      if (text === '') {
        handleSilence()
        return
      }
      roundsRef.current = 0
      liveRef.current.sendText(text)
    }
    const holdElapsed = (): void => {
      holdRef.current = undefined
      stopRef.current = true
      try {
        rec.stop()
      } catch {
        // Races a natural engine end; stopRef covers the trailing onend echo.
      }
      finishHearing()
    }
    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result?.isFinal === true) {
          const piece = (result[0]?.transcript ?? '').trim()
          if (piece !== '') transcript += (transcript === '' ? '' : ' ') + piece
        }
      }
      // Any speech activity — final or interim — restarts the hold window.
      const timer = holdRef.current
      holdRef.current = setTimeout(holdElapsed, SEND_HOLD_MS)
      if (timer !== undefined) clearTimeout(timer)
    }
    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') {
        clearHold()
        recRef.current = null
        setListening(false)
        speakDigest(liveRef.current.t('denied'), () => {
          setVoiceOnBoth(false)
        })
        return
      }
      clearHold()
      finishHearing()
    }
    rec.onend = () => {
      if (stopRef.current) {
        stopRef.current = false
        return
      }
      clearHold()
      finishHearing()
    }
    try {
      rec.start()
    } catch {
      recRef.current = null
      setListening(false)
      handleSilence()
    }
  }, [stopRecognition, clearHold, speakDigest, handleSilence])

  // Turn edges drive the loop: mic off while the turn runs; on turn end,
  // speak the fresh digest — or reopen the mic when the digest is muted,
  // stale, or absent.
  useEffect(() => {
    const was = prevRunningRef.current
    prevRunningRef.current = running
    if (running) {
      stopRecognition()
      return
    }
    if (!was) return
    if (!voiceOnRef.current) return
    const fala = extractFalaLine(lastText)
    if (liveRef.current.speakReplies === 'off' || fala === undefined || fala === spokenRef.current) {
      startListening()
      return
    }
    spokenRef.current = fala
    speakDigest(fala, () => {
      startListening()
    })
  }, [running, lastText, voiceOn, stopRecognition, speakDigest, startListening])

  // Session switch unmounts the row: never leak speech, a hold timer, or an open mic.
  useEffect(() => () => {
    clearHold()
    const rec = recRef.current
    recRef.current = null
    if (rec !== null) {
      rec.onresult = null
      rec.onerror = null
      rec.onend = null
      try {
        rec.abort()
      } catch {
        // Teardown races a natural end; handlers above are already detached.
      }
    }
    stopSpeaking()
  }, [clearHold])

  if (!voiceSupported()) {
    return (
      <button type="button" className={styles.voice} disabled title={t('noMic')} aria-label={t('noMic')}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="6" y="1" width="4" height="8" rx="2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3 7a5 5 0 0 0 10 0M8 12v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    )
  }

  const toggle = (): void => {
    if (voiceOnRef.current) {
      setVoiceOnBoth(false)
      return
    }
    setVoiceOnBoth(true)
    startListening()
  }

  const className = [styles.voice, voiceOn ? styles.on : '', listening ? styles.live : '', speaking ? styles.busy : '']
    .filter(part => part !== '')
    .join(' ')
  return (
    <button
      type="button"
      className={className}
      onClick={toggle}
      aria-pressed={voiceOn}
      title={t('voice')}
      aria-label={t('voice')}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="6" y="1" width="4" height="8" rx="2" stroke="currentColor" strokeWidth="1.5" />
        <path d="M3 7a5 5 0 0 0 10 0M8 12v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  )
}
