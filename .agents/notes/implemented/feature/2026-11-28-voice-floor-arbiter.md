# Agent Note: Deterministic speaking floor for the voice loop

Status: implemented

English | [中文](2026-11-28-voice-floor-arbiter.zh.md)

## Problem

The continuous voice loop spoke its silence nudge unconditionally: after two empty rounds it stood by, but it could speak at any hour and had no notion of who owned the microphone. The upstream reference for this behavior is the Floor Arbiter in `slchy/dsh-pet-wearable` (MIT), where the owner outranks replies, background announcements and proactive speech, and quiet hours suppress unsolicited speaking. Our loop had barge-in by stop-phrase but no deterministic rule for when the assistant may volunteer a line.

## Decision

`packages/client/ui-voice/src/floor.ts` holds a pure arbiter: ranks `user(0) > reply(1) > reflex(2) > announce(3) > pet(4)`, a `canPreempt(current, candidate)` comparison, and `proactiveDecision(hour, silentRounds, holder)` that returns `nudge`, `standby` or `silent`. Proactive speech is suppressed from 22h to 07h and after two silent rounds, and never while the owner or a reply holds the floor. `VoiceControls.handleSilence` consults the arbiter before speaking; the fabrica and super-autonomous personas state the same priority in model-facing instructions. The client loop keeps its existing stop-phrase barge-in unchanged.

## Consequences

No new runtime dependency: the arbiter is a pure module with no subscription or service to own. The night rule changes observable behavior — the loop stands by quietly instead of nudging — so the existing silence assertions pin a daytime clock. A reflex can cut an announcement or a proactive line but never a reply or the owner, matching the reference state machine. Hour boundaries are local to the browser and intentionally fixed rather than configurable.

## Alternatives considered

- Installing `dsh-pet-wearable` or `dsh-voice-web` for the arbiter alone: rejected because it needs a WebSocket voice bridge and a DashScope key, far beyond a speaking-order rule.
- Encoding the priority only in the persona prompt: rejected because a model cannot be trusted to hold the floor deterministically.
- Keeping the unconditional nudge: rejected because it speaks over the owner at night and has no reply-aware behavior.

## Testing

`packages/client/ui-voice/tests/floor.client.spec.ts` pins preemption ranks, quiet window, silent-round limit and holder suppression; `voice-controls.client.spec.tsx` pins a daytime clock. Typecheck 0, 50 ui-voice tests.
