/** Floor arbiter: deterministic preemption and quiet-window proactive speech. */
import { describe, expect, it } from 'vitest'
import {
  canPreempt,
  proactiveDecision,
  MAX_SILENCE_ROUNDS,
  QUIET_FROM_HOUR,
  QUIET_TO_HOUR,
  type Floor,
} from '../src/floor.ts'

describe('canPreempt', () => {
  it('lets the owner interrupt every other holder but never the reverse', () => {
    const others: Floor[] = ['reply', 'announce', 'pet', 'reflex']
    for (const holder of others) expect(canPreempt(holder, 'user')).toBe(true)
    expect(canPreempt('user', 'reply')).toBe(false)
  })

  it('lets a reply preempt background announcements and proactive speech', () => {
    expect(canPreempt('announce', 'reply')).toBe(true)
    expect(canPreempt('pet', 'reply')).toBe(true)
    expect(canPreempt('reflex', 'reply')).toBe(true)
    expect(canPreempt('reply', 'announce')).toBe(false)
  })

  it('lets a reflex cut any weaker holder', () => {
    expect(canPreempt('pet', 'reflex')).toBe(true)
    expect(canPreempt('announce', 'reflex')).toBe(true)
    expect(canPreempt('pet', 'announce')).toBe(true)
  })
})

describe('proactiveDecision', () => {
  it('nudges once during the day when nothing holds the floor', () => {
    expect(proactiveDecision(14, 1)).toBe('nudge')
  })

  it('stands by after the silent-round limit', () => {
    expect(proactiveDecision(14, MAX_SILENCE_ROUNDS)).toBe('standby')
    expect(proactiveDecision(14, MAX_SILENCE_ROUNDS + 3)).toBe('standby')
  })

  it('never speaks proactively in the quiet window', () => {
    expect(proactiveDecision(QUIET_FROM_HOUR, 1)).toBe('standby')
    expect(proactiveDecision(23, 1)).toBe('standby')
    expect(proactiveDecision(3, 1)).toBe('standby')
    expect(proactiveDecision(QUIET_TO_HOUR, 1)).toBe('nudge')
  })

  it('stays silent while the owner or a reply holds the floor', () => {
    expect(proactiveDecision(14, 1, 'user')).toBe('silent')
    expect(proactiveDecision(14, 1, 'reply')).toBe('silent')
    expect(proactiveDecision(QUIET_FROM_HOUR, 1, 'user')).toBe('silent')
  })
})
