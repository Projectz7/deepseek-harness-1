/**
 * Voice surface plugin, node half: registers the durable `ui-voice` settings
 * section (the neural-voice preference) with the Host settings service. The
 * browser half ships via exports["./client"], discovered through the
 * package.json dsh.client declaration.
 */

import type { Context } from '@deepseek-ai/cordis'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { VOICE_SETTINGS_NAMESPACE, VoiceSettingsSchema } from './voice-settings.ts'

export {
  DEFAULT_SPEAK_REPLIES, SPEAK_REPLIES_FIELD, SPEAK_REPLIES_VALUES, VOICE_SETTINGS_NAMESPACE,
  type SpeakReplies, type VoiceSettings,
} from './voice-settings.ts'

const VOICE_NAMESPACE = settingsNamespace(VOICE_SETTINGS_NAMESPACE)

/**
 * Register the durable voice section when the optional settings service is
 * composed.
 * @param ctx - Host context that may acquire the settings service.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.settings.register(VOICE_NAMESPACE, VoiceSettingsSchema)
  })
}
