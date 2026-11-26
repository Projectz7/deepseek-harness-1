/**
 * Neural voice row slot store: a mirror of the voice preference snapshot.
 * The plugin's apply-world scope listener is the only writer; the row
 * component reads via props.useStore.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-runtime/client'
import { DEFAULT_SPEAK_REPLIES, type SpeakReplies } from '../voice-settings.ts'

/** Store state mirrored from the voice preference. */
export interface NeuralRowState {
  /** Persisted neural-voice preference. */
  neural: boolean
  /** Preference change counter; -1 until first sync so revision 0 lands as a change. */
  revision: number
}

/** Declared action shape giving the exported factory a stable return type. */
type NeuralRowActions = {
  sync: (draft: NeuralRowState, neural: boolean, revision: number) => void
}

/**
 * Declares the Neural voice row state and write surface.
 * @returns the store handle.
 */
export function createNeuralRowStore(): EngineStoreHandle<NeuralRowState, NeuralRowActions> {
  return defineStore({
    init: (): NeuralRowState => ({ neural: true, revision: -1 }),
    actions: {
      sync: (d, neural: boolean, revision: number) => {
        if (revision <= d.revision) return
        d.neural = neural
        d.revision = revision
      },
    },
  })
}

/** Store state mirrored from the spoken-replies preference. */
export interface SpeakRepliesRowState {
  /** Effective spoken-replies value ('on' while no explicit choice stands). */
  speakReplies: SpeakReplies
  /** Scope revision; -1 until first sync so revision 0 lands as a change. */
  revision: number
}

/** Declared action shape giving the exported factory a stable return type. */
type SpeakRepliesRowActions = {
  sync: (draft: SpeakRepliesRowState, value: SpeakReplies, revision: number) => void
}

/**
 * Declares the spoken-replies row state and write surface. One handle backs
 * both voice entries: the composer toggle and the Settings row.
 * @returns the store handle.
 */
export function createSpeakRepliesRowStore(): EngineStoreHandle<SpeakRepliesRowState, SpeakRepliesRowActions> {
  return defineStore({
    init: (): SpeakRepliesRowState => ({ speakReplies: DEFAULT_SPEAK_REPLIES, revision: -1 }),
    actions: {
      sync: (d, value: SpeakReplies, revision: number) => {
        if (revision <= d.revision) return
        d.speakReplies = value
        d.revision = revision
      },
    },
  })
}
