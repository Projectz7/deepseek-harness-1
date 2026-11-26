# Agent Note: pt-BR voice loop and spoken replies

Status: implemented

English | [中文](2026-10-12-pt-br-voice-loop-and-spoken-replies.zh.md)

## Problem

The owner converses with the harness in pt-BR and needs the conversation usable without the keyboard: dictation in place of typing, replies spoken aloud, and a hands-free loop that keeps listening after each spoken reply. The web GUI had no microphone control and no spoken output, and the browser half owns both seats — nothing in the agent loop may speak or listen. The speaking path for this feature must be the browser's own `speechSynthesis` (no paid or third-party TTS service), and every visible string must exist in pt-BR with no missing-key fallback.

## Decision

Two dynamic client plugins, both pure slot registrations over documented extension points:

- **ui-voice** registers `conversation.input.right` (id `voice`, order 5): a mic toggle plus the loop state machine. Dictation uses browser Speech Recognition with `lang="pt-BR"`, running continuously (`continuous` + `interimResults`): heard finals accumulate from `event.resultIndex`, and a 5s silence hold (`SEND_HOLD_MS`) — never the engine's own end-of-utterance — decides the send, so breathing and mid-thought pauses keep the mic open and continued speech merges into one message; an engine end or error before the hold elapses sends the buffered speech. The loop runs speak-digest → open mic → send heard speech as the next user message → next turn, with two bounded silence rounds: the first speaks a nudge and reopens the mic, the second stands the loop down. A permission denial speaks the reason once and stops.
- **ui-voice** also registers `settings.general.item` (id `voice-speak-replies`, order 15): the "Falar respostas" row. It writes one field, `ui-voice.speakReplies` (`on`/`off`), through the Host settings API, so the choice survives reloads in `$DSH_HOME/settings.yaml`. The mic button and the settings row mirror the same scope value through two independent store handles — one handle per registration, per the [slot registration rule](../architecture/2026-07-22-slot-type-chain-implementation.md); the scope subscription is each handle's only writer.
- **ui-listen** registers `conversation.chat.assistant-actions` (id `listen`, order 5): a per-assistant-message read-aloud button. It extracts the message's text blocks from the session snapshot and speaks them with `speechSynthesis`, preferring a `pt-BR` voice, then any `pt` voice, then the first available voice; a second click cancels.

Spoken replies carry no third-party dependency of their own: the spoken-replies toggle gates whether the assistant reply is spoken at all, and off the separate neural preference (adjacent work in the same package: the "Voz neural" row and the `/api/voice.tts` host route with its own fallback) the digest speaker and the read-aloud button use `speechSynthesis` only.

Locale: both packages register complete pt-BR maps for their namespaces (`voice`, `listen`) under every UI language key the locale runtime serves, so a missing key fails loud instead of rendering an empty label.

Rendering and hook discipline: the bound `useSession` selector is a uSES hook; both components read it in render and close over the snapshot in their handlers (calling it inside an event handler throws "Invalid hook call"). Unmount paths guard `speechSynthesis` with a typeof check because jsdom and engines without the API reach cleanup with no synthesis present.

## Alternatives considered

**Speaking replies through the host TTS route by default.** Rejected for this feature: the constraint is browser-native synthesis; the neural route stays a separate preference the user opts into.

**An agent-loop change to emit spoken turns.** Rejected: the loop is closed to feature work; slots and settings are the sanctioned seats ("Plugins, not loop changes").

**One module-level store handle for the speakReplies mirrors.** Rejected: module-level handles are de-facto singletons; HMR and disposal need one handle per registration, each with its own scope subscription.

**Reading the session selector inside event handlers.** Rejected: uSES hooks run only during render; handlers close over the render-time snapshot.

**pt-BR strings only in one locale map.** Rejected: every UI language key the runtime serves carries the full pt-BR copy, so switching UI language cannot blank a voice label.

## Testing

51 focused specs across the two packages: apply suites assert the slot rows by component identity and the locale maps' completeness; the host suite round-trips `speakReplies` through the settings service; component suites drive the mic loop against a stubbed SpeechRecognition (result shape `{ resultIndex, results }` accumulating like the real engine, stubs installed before mount, fake timers advancing the 5s silence hold — the merge case proves a mid-speech pause does not send and continued speech lands as one message, and engine-end and engine-error cases send the buffered speech before the hold elapses), pin the read-aloud button's speak, stop, unmount-cancel, and unsupported-engine behavior, and pin the settings row's menu pick (the menu closes on select; the callback, not the closed menu, is the assertion). `pnpm run test:gui` is green on both packages; the repo-wide run's remaining red lives in untouched packages whose node-env specs import a rebuilt browser-only `lib/client.js`.

## Consequences

A pt-BR owner can run the harness hands-free: dictate, hear the digest, answer by voice. The spoken-replies choice is durable user settings, not session state. Chrome and Edge implement Speech Recognition through their vendors' cloud services, so dictation audio leaves the browser through that engine; engines without the API degrade to typing, and the mic button states that plainly. Silence nudges are fixed sentences; generating them per turn would add an API turn per silence round.
