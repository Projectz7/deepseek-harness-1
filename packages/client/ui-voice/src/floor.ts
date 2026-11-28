/**
 * Deterministic speaking floor for the continuous voice loop, adapted from the
 * priority arbiter in `slchy/dsh-pet-wearable` (MIT). The owner always owns the
 * mic; background announcements and proactive speech yield to a reply and are
 * suppressed at night. This module is pure so the loop can consult it without
 * subscribing to any external source.
 */

/** Who currently holds the speaking floor, from strongest to weakest claim. */
export type Floor = 'user' | 'reply' | 'announce' | 'pet' | 'reflex'

/** Lower rank wins. A candidate may take the floor only with a lower rank. */
const RANK: Readonly<Record<Floor, number>> = {
  user: 0,
  reply: 1,
  reflex: 2,
  announce: 3,
  pet: 4,
}

/** Hours (local, inclusive start / exclusive end) where proactive speech stays quiet. */
export const QUIET_FROM_HOUR = 22
export const QUIET_TO_HOUR = 7

/** Silent rounds before the loop stands by instead of nudging again. */
export const MAX_SILENCE_ROUNDS = 2

/**
 * Whether a new claimant may take the floor from the current holder.
 * @param current - the current holder.
 * @param candidate - the claimant.
 */
export function canPreempt(current: Floor, candidate: Floor): boolean {
  return RANK[candidate] < RANK[current]
}

/** What the loop should do after a silent listening round. */
export type ProactiveDecision = 'nudge' | 'standby' | 'silent'

/**
 * Decide whether proactive speech is allowed after a silent round.
 * @param hour - local hour (0-23) used for the quiet window.
 * @param silentRounds - consecutive rounds without a heard utterance.
 * @param holder - current floor holder; an active owner or reply blocks speech.
 */
export function proactiveDecision(
  hour: number,
  silentRounds: number,
  holder: Floor = 'pet',
): ProactiveDecision {
  if (holder === 'user' || holder === 'reply') return 'silent'
  if (hour >= QUIET_FROM_HOUR || hour < QUIET_TO_HOUR) return 'standby'
  return silentRounds >= MAX_SILENCE_ROUNDS ? 'standby' : 'nudge'
}
