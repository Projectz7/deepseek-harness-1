import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  InjectFace, PropsLocale, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the ui-conversation SlotMap merge (the input.right entry).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import styles from './ScreenControls.module.css'
import { captureCameraPhoto, captureErrorCode, openScreenStream, streamFrame } from './capture.ts'

/**
 * Draft-attachment intake shared by this package's inject face: opaque ids
 * minted by the conversation service and handed back for release.
 */
export interface ScreenDraftImage {
  readonly id: string
}

/** Inject face: the conversation service minting/releasing draft attachments. */
export interface ScreenActions {
  /** Attach files as draft images; null when the composer refuses (locked phase or service unavailable). */
  addDraftImages(files: readonly File[]): readonly ScreenDraftImage[] | null
  /** Release draft attachments minted by addDraftImages. */
  releaseDraftImages(images: readonly ScreenDraftImage[]): void
}

export type ScreenControlsProps = PropsRuntime<'conversation.input.right'>
  & InjectFace<ScreenActions>
  & PropsLocale<'screenControls'>

/** Camera + screen capture glyph (single-path monitor icon). */
function ScreenGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M9 21h6M12 17v4" />
    </svg>
  )
}

/** Camera glyph. */
function CameraGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 8.5A2.5 2.5 0 0 0 6.5 6H9l1.6-2h2.8L15 6h2.5A2.5 2.5 0 0 0 20 8.5v9A2.5 2.5 0 0 0 17.5 20h-11A2.5 2.5 0 0 0 4 17.5Z" transform="translate(0 -2.2)" />
      <circle cx="12" cy="12" r="3.4" />
    </svg>
  )
}

/** Stop-sharing close glyph. */
function CloseGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

/**
 * Machine-access buttons beside the mic: live screen share (each click
 * captures a frame into the composer draft rail) and one-shot camera photo.
 * While a share is live a mini stop control closes it. Capture failures map
 * to fixed pt-BR copy; attachment refusals surface as the same inline notice.
 */
export function ScreenControls({ t, addDraftImages }: ScreenControlsProps) {
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const stopShare = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => { track.stop() })
    streamRef.current = null
    setLive(false)
  }, [])

  // The browser side of a share (the picker's own "Stop sharing" or a stream
  // revoke) strands the live state; ended surfaces there and we follow it.
  useEffect(() => {
    if (!live) return
    const track = streamRef.current?.getVideoTracks()[0]
    if (track === undefined) return
    track.addEventListener('ended', stopShare)
    return () => { track.removeEventListener('ended', stopShare) }
  }, [live, stopShare])

  useEffect(() => () => {
    // Unmount cleanup: the share dies with the composer row.
    streamRef.current?.getTracks().forEach((track) => { track.stop() })
  }, [])

  const attach = useCallback(async (capture: () => Promise<File>) => {
    setBusy(true)
    setNotice(null)
    try {
      const file = await capture()
      // Success hands the lifecycle to the composer rail (its own remove
      // release; null means the composer refused — a locked submit phase or a
      // missing conversation service — and the failed mint is released inside).
      if (addDraftImages([file]) === null) setNotice(t('attachFailed'))
    } catch (error: unknown) {
      setNotice(t(copyOf(captureErrorCode(error))))
    } finally {
      setBusy(false)
    }
  }, [addDraftImages, t])

  const toggleShare = useCallback(() => {
    const current = streamRef.current
    if (current !== null) {
      void attach(() => streamFrame(current))
      return
    }
    void (async () => {
      setBusy(true)
      setNotice(null)
      try {
        const stream = await openScreenStream()
        streamRef.current = stream
        setLive(true)
      } catch (error: unknown) {
        setNotice(t(copyOf(captureErrorCode(error))))
      } finally {
        setBusy(false)
      }
    })()
  }, [attach, t])

  const shootCamera = useCallback(() => {
    void attach(captureCameraPhoto)
  }, [attach])

  const stopAria = `${t('stop')} — ${t('screen')}`
  return (
    <span className={styles.controls}>
      <button
        type="button"
        className={live ? `${styles.button} ${styles.live}` : styles.button}
        aria-label={live ? t('liveHint') : t('screen')}
        title={live ? t('liveHint') : t('screen')}
        disabled={busy}
        onClick={toggleShare}
      >
        <ScreenGlyph />
      </button>
      <button
        type="button"
        className={styles.button}
        aria-label={t('camera')}
        title={t('camera')}
        disabled={busy}
        onClick={shootCamera}
      >
        <CameraGlyph />
      </button>
      {live && (
        <button
          type="button"
          className={`${styles.button} ${styles.stop}`}
          aria-label={stopAria}
          title={t('stop')}
          onClick={stopShare}
        >
          <CloseGlyph />
        </button>
      )}
      {/* Mounted only while a notice exists: an always-rendered status region
          collides with the app's other live regions in role="status" queries. */}
      {notice !== null && (
        <span role="status" aria-live="polite" className={styles.sr}>
          {notice}
        </span>
      )}
    </span>
  )
}

/** Map one capture error code to its fixed dictionary key. */
function copyOf(code: 'denied' | 'unsupported' | 'stream' | 'canvas' | 'encode'): ScreenControlsKey {
  switch (code) {
    case 'denied': return 'denied'
    case 'unsupported': return 'unsupported'
    case 'stream': return 'captureFailed'
    case 'canvas':
    case 'encode': return 'captureFailed'
  }
}

/** Locale dictionary keys of the `screenControls` namespace (pt-BR copy in both maps). */
export type ScreenControlsKey =
  | 'screen' | 'camera' | 'liveHint' | 'stop'
  | 'denied' | 'unsupported' | 'attachFailed' | 'captureFailed'
