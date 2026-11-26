# @deepseek-ai/dsh-client-ui-listen

English | [中文](README.zh.md)

Read-aloud button on assistant chat messages: registers `conversation.chat.assistant-actions` (id `listen`, order 5) over `inject: ['slots', 'locale']`. Clicking extracts the message's text blocks from the session snapshot and speaks them through the browser's `speechSynthesis`, preferring a `pt-BR` voice, then any `pt` voice, then the first available voice; a second click cancels. Engines without the API render nothing. The [voice loop Agent Note](../../../.agents/notes/implemented/feature/2026-10-12-pt-br-voice-loop-and-spoken-replies.md) owns the surrounding pt-BR voice design.

The button reads the bound `useSession` selector in render and closes over the snapshot in its handler — the selector is a uSES hook and cannot run inside an event handler. The unmount cleanup guards `speechSynthesis` with a typeof check, so engines without the API tear down cleanly.

## Model Experience

### Read-aloud of logged assistant output

#### What the model sees

Nothing: the button renders after the fact and sends nothing; the spoken text is already-logged assistant output, and the `conversation.chat.assistant-actions` registration never emits prompt or schema content.

#### Token effect

Zero: synthesis adds no API turns; audio never touches the model transport.

#### KV Cache effect

None; this package neither assembles nor alters any provider request.

## Known Limitations and Deferred Work

- The spoken voice follows the pt-BR preference, not the resolved UI locale.
- A message is spoken whole; there is no chunking and no pause/resume control beyond cancel.
