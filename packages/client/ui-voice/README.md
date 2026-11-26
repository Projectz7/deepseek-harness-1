# @deepseek-ai/dsh-client-ui-voice

English | [中文](README.zh.md)

Voice conversation loop in the composer tool row: pt-BR mic dictation (browser Speech Recognition), spoken digests, a continuous listen-after-speak loop with bounded silence nudges, and a durable spoken-replies preference. The loop speaks only the model's closing `Fala:` line — never step-by-step output, never reasoning; without that line it stays silent and opens the mic instead. The [voice loop Agent Note](../../../.agents/notes/implemented/feature/2026-10-12-pt-br-voice-loop-and-spoken-replies.md) owns the design.

Loop: turn end → speak digest → mic opens → heard speech is sent as the next message → next turn. The mic runs continuously; a 5s silence hold (`SEND_HOLD_MS`) — never the engine's own end-of-utterance — decides the send, so breathing and mid-thought pauses keep the loop listening and continued speech merges into one message. The first silence round speaks a nudge with options (detail, next step, another approach) and listens again; the second stands the loop down. Permission denial speaks the reason once and stops.

Three slot registrations over `inject: ['slots', 'locale', 'sessions', 'settingsScope']`:

- `conversation.input.right` (id `voice`, order 5) — the mic button and the loop, closed over the client sessions service through the inject face (`sendText`); the face's `hooks.neuralVoice` carries the live neural preference as a bare observable the renderer binds.
- `settings.general.item` (id `voice-speak-replies`, order 15) — "Falar respostas": turns spoken replies on or off (`ui-voice.speakReplies`, `on`/`off`); `off` keeps the mic reopening after every turn but stays silent. One store handle per registration — the session toggle and the settings row mirror the same scope value independently.
- `settings.general.item` (id `neural-voice`, order 30) — "Voz neural (gratuita)": picks the synthesis engine — the free Edge service reached through the host route, or the browser's built-in voice — mirroring the same scope through its own store.

Both rows persist in the `ui-voice` settings namespace; the scope subscription is each mirror's only writer. With the neural preference on, the digest is fetched from `/api/voice.tts?text=<digest>` (host-synthesized Edge audio, at most 400 characters per request); any failure — route unavailable, upstream refusal, decode error — falls back to `speechSynthesis` for that digest automatically. The spoken-replies capability itself never depends on a third-party service: off the neural preference, the digest speaker and the read-aloud button use the browser's own voice.

## Model Experience

### The Fala: digest line in the model's own reply

#### What the model sees

Nothing voice-specific reaches model requests except the `Fala:` line the persona asks the model to write. Heard transcripts arrive as ordinary user messages.

#### Token effect

Zero: synthesis and recognition add no API turns; audio never touches the model transport.

#### KV Cache effect

None; this package neither assembles nor alters any provider request.

## Known Limitations and Deferred Work

- The Edge TTS service refuses WebSocket upgrades from some networks and regions (observed as HTTP 403 at the upgrade from this host's egress); those deployments answer 502 and every digest uses the browser voice — degraded quality, never a failed digest.
- One synthesis request covers at most 400 characters; longer digests are rejected by the host route before any upstream call.
- Chrome and Edge implement Speech Recognition through their vendors' cloud services, so dictation audio leaves the browser through that engine; engines without the API degrade to typing.
- No barge-in: speech is cancelled when a turn starts, but talking over an unfinished digest restarts listening only after it ends.
- The TTS voice follows the pt-BR default, not the resolved UI locale.
- Silence nudges are fixed sentences; model-generated follow-ups would cost an extra API turn per silence.
