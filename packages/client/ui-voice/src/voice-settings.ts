/** Voice preferences stored in the Host user-settings document. */

import z from '@deepseek-ai/schemastery'

/** Settings namespace owned by the voice plugin. */
export const VOICE_SETTINGS_NAMESPACE = 'ui-voice'

/** Field carrying whether spoken digests prefer the free neural voice route. */
export const NEURAL_VOICE_FIELD = 'neural'

/** Field carrying the spoken-replies choice while the voice loop is on. */
export const SPEAK_REPLIES_FIELD = 'speakReplies'

/** Selectable spoken-replies values. */
export const SPEAK_REPLIES_VALUES = ['on', 'off'] as const

/** Spoken-replies choice persisted by the General Settings row. */
export type SpeakReplies = typeof SPEAK_REPLIES_VALUES[number]

/** Default while the user-settings document carries no explicit choice. */
export const DEFAULT_SPEAK_REPLIES: SpeakReplies = 'on'

/** Durable voice section shared by the Host schema and the browser scope. */
export interface VoiceSettings {
  /** Whether spoken digests prefer the neural voice route over the platform synthesizer. */
  neural: boolean
  /** Spoken-replies choice; absence keeps spoken digests on. */
  speakReplies?: SpeakReplies
}

/** Default preference when the user-settings document has no override. */
export const DEFAULT_NEURAL_VOICE_PREFERENCE = true

/** Durable voice schema; also the wire envelope the browser scope validates against. */
export const VoiceSettingsSchema: z<VoiceSettings> = z.object({
  [NEURAL_VOICE_FIELD]: z.boolean().default(DEFAULT_NEURAL_VOICE_PREFERENCE),
  [SPEAK_REPLIES_FIELD]: z.union([...SPEAK_REPLIES_VALUES]).required(false),
})
