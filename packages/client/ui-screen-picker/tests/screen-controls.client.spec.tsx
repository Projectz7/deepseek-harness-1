// @vitest-environment jsdom
/** ScreenControls behavior: screen share open/capture/stop, camera one-shot,
 * error copy per capture failure class, and the composer-refusal notice. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import {
  createSnapshotStore, EMPTY_CHAT_SNAPSHOT, EMPTY_CONVERSATION_VIEWS,
} from '@deepseek-ai/dsh-client-runtime/client'
import type { ConversationSnapshot, SessionId, SessionListState, WorkspaceListState } from '@deepseek-ai/dsh-client-runtime/client'
import { ScreenControls } from '../src/client/ScreenControls.tsx'
import type { ScreenControlsProps } from '../src/client/ScreenControls.tsx'
import { CaptureError, openScreenStream, streamFrame, captureCameraPhoto } from '../src/client/capture.ts'
import { COPY, SCREEN_SID, EMPTY_IMAGE } from './fixtures.tsx'

vi.mock('../src/client/capture.ts', () => ({
  CaptureError: class CaptureError extends Error {
    constructor(code: string) {
      super(`capture failed: ${code}`)
      this.code = code
    }
    code: string | undefined
  },
  captureErrorCode: (error: unknown) => (error as { code?: string }).code ?? 'canvas',
  openScreenStream: vi.fn(),
  streamFrame: vi.fn(),
  captureCameraPhoto: vi.fn(),
}))

const mocked = vi.mocked({ openScreenStream, streamFrame, captureCameraPhoto })
const t = makeTranslate(COPY)

function baseSnapshot(): ConversationSnapshot {
  return {
    sessionId: SCREEN_SID as SessionId, views: EMPTY_CONVERSATION_VIEWS, chat: EMPTY_CHAT_SNAPSHOT,
    nodes: [], turnTimings: new Map(), turnEnds: new Map(), partial: null, runningCalls: [],
    pending: [], queue: [], running: false, composerPhase: 'active', removed: false,
    subagent: null, openState: 'open', openError: null, hasMore: false, loadingOlder: false,
    promptError: null, blank: false, lastAgentError: null,
  }
}

function emptySessions() {
  return bindSnapshotSelector(createSnapshotStore<SessionListState>(
    { ids: [], byId: {}, current: undefined, phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined }))
}

function emptyWorkspaces() {
  return bindSnapshotSelector(createSnapshotStore<WorkspaceListState>({
    items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  }))
}

function props(): ScreenControlsProps {
  return {
    useSession: bindSnapshotSelector(createSnapshotStore<ConversationSnapshot>(baseSnapshot())),
    useSessions: emptySessions(),
    useWorkspaces: emptyWorkspaces(),
    sessionId: SCREEN_SID as SessionId,
    t,
  } as unknown as ScreenControlsProps
}

/** Track stub carrying the live-share sequel hooks (stop + ended listener). */
function fakeTrack() {
  return { stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }
}

/** A minimal MediaStream stand-in: one video track. */
function fakeStream() {
  const track = fakeTrack()
  return { getVideoTracks: vi.fn(() => [track]), getTracks: vi.fn(() => [track]), track }
}

beforeEach(() => {
  mocked.openScreenStream.mockReset()
  mocked.streamFrame.mockReset()
  mocked.captureCameraPhoto.mockReset()
})

afterEach(cleanup)

describe('ScreenControls', () => {
  it('shows the screen and camera buttons; no stop control while idle', () => {
    render(<ScreenControls {...props()} addDraftImages={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Capturar tela' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Tirar foto da câmera' })).toBeDefined()
    expect(screen.queryByRole('button', { name: /Parar compartilhamento/ })).toBeNull()
  })

  it('opens the live share on first click, then captures into the composer on the next', async () => {
    const stream = fakeStream()
    const addDraftImages = vi.fn(() => [{ id: 'img-1' }])
    mocked.openScreenStream.mockResolvedValue(stream as unknown as MediaStream)
    mocked.streamFrame.mockResolvedValue(EMPTY_IMAGE)

    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Capturar tela' }))
    await waitFor(() => expect(mocked.openScreenStream).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tela ao vivo — clique para capturar a imagem' })).toBeDefined())
    expect(screen.getByRole('button', { name: /Parar compartilhamento/ })).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Tela ao vivo — clique para capturar a imagem' }))
    await waitFor(() => expect(mocked.streamFrame).toHaveBeenCalledWith(stream))
    await waitFor(() => expect(addDraftImages).toHaveBeenCalledWith([EMPTY_IMAGE]))
  })

  it('renders the denied notice without attaching when share permission refused', async () => {
    const addDraftImages = vi.fn()
    mocked.openScreenStream.mockRejectedValue(new CaptureError('denied'))

    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Capturar tela' }))
    await waitFor(() => expect(screen.getByRole('status').textContent)
      .toContain('Acesso negado — libere a tela ou a câmera nas permissões do navegador'))
    expect(addDraftImages).not.toHaveBeenCalled()
  })

  it('shows the composer-refusal notice and keeps the share live', async () => {
    const stream = fakeStream()
    const addDraftImages = vi.fn(() => null)
    mocked.openScreenStream.mockResolvedValue(stream as unknown as MediaStream)
    mocked.streamFrame.mockResolvedValue(EMPTY_IMAGE)

    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Capturar tela' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tela ao vivo — clique para capturar a imagem' })).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: 'Tela ao vivo — clique para capturar a imagem' }))
    await waitFor(() => expect(screen.getByRole('status').textContent)
      .toContain('Não foi possível anexar a captura — aguarde o envio atual terminar'))
    expect(screen.getByRole('button', { name: 'Tela ao vivo — clique para capturar a imagem' })).toBeDefined()
  })

  it('stops sharing through the mini close and frees the tracks', async () => {
    const stream = fakeStream()
    mocked.openScreenStream.mockResolvedValue(stream as unknown as MediaStream)
    render(<ScreenControls {...props()} addDraftImages={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Capturar tela' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Parar compartilhamento/ })).toBeDefined())

    fireEvent.click(screen.getByRole('button', { name: 'Parar compartilhamento — Capturar tela' }))
    await waitFor(() => expect(stream.track.stop).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /Parar compartilhamento/ })).toBeNull()
  })

  it('attaches a camera photo in one click', async () => {
    const addDraftImages = vi.fn(() => [{ id: 'img-2' }])
    mocked.captureCameraPhoto.mockResolvedValue(EMPTY_IMAGE)
    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tirar foto da câmera' }))
    await waitFor(() => expect(addDraftImages).toHaveBeenCalledWith([EMPTY_IMAGE]))
    expect(mocked.captureCameraPhoto).toHaveBeenCalledTimes(1)
  })

  it('renders camera permission denial without calling the composer', async () => {
    const addDraftImages = vi.fn()
    mocked.captureCameraPhoto.mockRejectedValue(new CaptureError('denied'))
    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tirar foto da câmera' }))
    await waitFor(() => expect(screen.getByRole('status').textContent)
      .toContain('Acesso negado — libere a tela ou a câmera nas permissões do navegador'))
    expect(addDraftImages).not.toHaveBeenCalled()
  })

  it('renders the unsupported notice for browsers without capture APIs', async () => {
    const addDraftImages = vi.fn()
    mocked.captureCameraPhoto.mockRejectedValue(new CaptureError('unsupported'))
    render(<ScreenControls {...props()} addDraftImages={addDraftImages} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tirar foto da câmera' }))
    await waitFor(() => expect(screen.getByRole('status').textContent)
      .toContain('Seu navegador não suporta esta captura'))
    expect(addDraftImages).not.toHaveBeenCalled()
  })
})
