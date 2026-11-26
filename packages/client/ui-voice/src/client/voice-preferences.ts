/**
 * Neural voice preference owner: mirrors the durable `ui-voice` settings
 * section into one bare snapshot store (the inject `hooks` compartment) and
 * owns the section writes. Components read through the renderer-bound
 * `useNeuralVoice`; apply-world code may read the store directly.
 */
import type { ClientContext, SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { DEFAULT_NEURAL_VOICE_PREFERENCE, NEURAL_VOICE_FIELD, type VoiceSettings } from '../voice-settings.ts'

/** Reactive neural preference the voice loop reads. */
export interface NeuralVoicePreference {
  /** Whether spoken digests prefer the neural voice route. */
  readonly neural: boolean
}

/**
 * Durable neural-voice preference over the Host settings scope.
 */
export class VoicePreferences {
  private readonly host: SettingsScope<VoiceSettings>
  /** Bare reactive preference; stable snapshot identity between changes. */
  readonly preference: SnapshotStore<NeuralVoicePreference>
  private revision = -1

  /**
   * @param ctx - owning client context (the scope listener is released on dispose).
   * @param host - the `ui-voice` settings scope owned by the same plugin.
   */
  constructor(ctx: ClientContext, host: SettingsScope<VoiceSettings>) {
    this.host = host
    this.preference = createSnapshotStore<NeuralVoicePreference>({ neural: DEFAULT_NEURAL_VOICE_PREFERENCE })
    ctx.effect(() => host.subscribe(() => { this.adopt() }), 'ui-voice: settings scope adoption')
    this.adopt()
  }

  /**
   * Current monotonic change counter; row stores drop stale syncs with it.
   * @returns the counter value after the last accepted change.
   */
  revisionNow(): number {
    return this.revision
  }

  /**
   * Switch the neural preference: optimistic local publish plus the durable
   * settings write.
   * @param neural - whether spoken digests should prefer the neural route.
   */
  setNeural(neural: boolean): void {
    if (this.preference.getSnapshot().neural === neural) return
    this.publish(neural)
    void this.host.set(NEURAL_VOICE_FIELD, neural)
  }

  /** Adopt the scope's accepted durable preference without writing it back. */
  private adopt(): void {
    const section = this.host.getSnapshot().value
    if (section === undefined) return
    if (this.preference.getSnapshot().neural === section.neural) return
    this.publish(section.neural)
  }

  /** Publish one accepted preference and bump the change counter. */
  private publish(neural: boolean): void {
    this.revision += 1
    this.preference.set({ neural })
  }
}
