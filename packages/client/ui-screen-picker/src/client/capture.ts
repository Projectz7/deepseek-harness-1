/** Browser capture helpers behind the machine-access composer controls. */

/** Classified capture failures; the component maps each code to fixed copy. */
export type CaptureErrorCode = 'denied' | 'unsupported' | 'stream' | 'canvas' | 'encode'

/** One classified capture failure carrying its copy code. */
export class CaptureError extends Error {
  constructor(readonly code: CaptureErrorCode, cause?: unknown) {
    super(`capture failed: ${code}`, { cause })
  }
}

/** Narrow an unknown error into its copy code; other errors read as infra failure. */
export function captureErrorCode(error: unknown): CaptureErrorCode {
  return error instanceof CaptureError ? error.code : 'canvas'
  // 'canvas' is the generic arm: a thrown non-CaptureError (preview/canvas
  // plumbing) keeps one safe message instead of leaking internals as copy.
}

/** displaySurface predates the facility frame types; the UA accepts it verbatim. */
const DISPLAY_MEDIA: unknown = {
  video: { displaySurface: 'browser' },
  audio: false,
}

const CAMERA_MEDIA: MediaStreamConstraints = { video: { facingMode: 'user' }, audio: false }

type PermissiveMediaDevices = {
  getDisplayMedia(options: unknown): Promise<MediaStream>
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>
}

/** Resolve navigator.mediaDevices with the display-search extension; null when the UA does not ship screen capture. */
function mediaDevices(): PermissiveMediaDevices | null {
  const devices = globalThis.navigator?.mediaDevices as PermissiveMediaDevices | undefined
  if (devices === undefined || typeof devices.getDisplayMedia !== 'function') return null
  return devices
}

/**
 * Open a live screen share; the stream stays open until the caller stops its
 * tracks or the user revokes it in the browser UI.
 * @returns the opened stream.
 * @throws CaptureError('denied' | 'unsupported' | 'stream')
 */
export async function openScreenStream(): Promise<MediaStream> {
  const devices = mediaDevices()
  if (devices === null) throw new CaptureError('unsupported')
  try {
    return await devices.getDisplayMedia(DISPLAY_MEDIA)
  } catch (error: unknown) {
    if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
      throw new CaptureError('denied', error)
    }
    throw new CaptureError('stream', error)
  }
}

/**
 * Grab one camera photo: permissions box → frame → tracks closed.
 * @returns the captured frame.
 * @throws CaptureError('denied' | 'unsupported' | 'stream' | 'canvas' | 'encode')
 */
export async function captureCameraPhoto(): Promise<File> {
  const devices = mediaDevices()
  if (devices === null) throw new CaptureError('unsupported')
  let stream: MediaStream
  try {
    stream = await devices.getUserMedia(CAMERA_MEDIA)
  } catch (error: unknown) {
    if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
      throw new CaptureError('denied', error)
    }
    throw new CaptureError('stream', error)
  }
  try {
    return await streamFrame(stream)
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
}

/**
 * Read the first video frame of one live stream into a PNG File.
 * @returns the encoded frame.
 * @throws CaptureError('canvas' | 'encode')
 */
export async function streamFrame(stream: MediaStream): Promise<File> {
  const video = document.createElement('video')
  video.srcObject = stream
  video.muted = true
  const played = video.play()
  if (played !== undefined) played.catch(() => {}) // silent autoplay refusal: the video element still decodes.
  try {
    if (video.readyState < 2) {
      await firstEvent(video, 'loadeddata')
    }
    const width = video.videoWidth
    const height = video.videoHeight
    if (width === 0 || height === 0) throw new CaptureError('canvas')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (context === null) throw new CaptureError('canvas')
    context.drawImage(video, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png') })
    if (blob === null) throw new CaptureError('encode')
    return new File([blob], fileStamp(), { type: 'image/png' })
  } catch (error: unknown) {
    if (error instanceof CaptureError) throw error
    throw new CaptureError('canvas', error)
  } finally {
    video.srcObject = null
  }
}

/** 'dd-mm-aaaa hh.mm.ss' attachment name; the stamp sorts screenshots chronologically. */
function fileStamp(): string {
  // The current date names the PNG; a clock read is the only source.
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `captura-${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${pad(now.getFullYear())}-${pad(now.getHours())}h${pad(now.getMinutes())}m${pad(now.getSeconds())}s.png`
}

/** Await the first occurrence of one event on the element, timing out to the next frame. */
function firstEvent(element: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const listener = (): void => {
      element.removeEventListener(event, listener)
      clearTimeout(timer)
      resolve()
    }
    element.addEventListener(event, listener)
    const timer = setTimeout(() => {
      element.removeEventListener(event, listener)
      reject(new CaptureError('canvas'))
    }, 5000)
  })
}
