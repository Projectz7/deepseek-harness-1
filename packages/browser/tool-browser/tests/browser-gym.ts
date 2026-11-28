/**
 * Keyless browser-navigation evaluation harness, adapted from the web session
 * lifecycle in NVIDIA NeMo Gym (Apache-2.0): a task seeds a page, an agent
 * drives it, and a verifier scores the resulting DOM state. Infrastructure
 * failures are masked instead of being reported as a valid zero reward.
 */

/** A reproducible browser task: fixed seed HTML plus a state-based verifier. */
export interface BrowserTask {
  readonly id: string
  readonly seedHtml: string
  readonly verify: (html: string) => boolean
}

/** Failure categories that must not be counted as a model failure. */
export type BrowserFailureKind = 'session_lost' | 'verifier_failed'

/** One scored rollout. `maskSample` excludes it from aggregate statistics. */
export interface BrowserRun {
  readonly taskId: string
  readonly reward: number
  readonly maskSample: boolean
  readonly failureKind?: BrowserFailureKind
}

const TASKS: readonly BrowserTask[] = [
  {
    id: 'checkout-form',
    seedHtml: '<html><body><form id="checkout"><input name="card"></form></body></html>',
    verify: html => /<form[^>]*id=["']checkout["']/.test(html) && /name=["']card["']/.test(html),
  },
  {
    id: 'login-form',
    seedHtml: '<html><body><form id="login"><input name="user"><input name="pass"></form></body></html>',
    verify: html => /<form[^>]*id=["']login["']/.test(html),
  },
  {
    id: 'visible-price',
    seedHtml: '<html><body><span class="price">R$ 42,00</span></body></html>',
    verify: html => /R\$\s*42,00/.test(html),
  },
]

/** All shipped tasks, keyed by id for a harness runner. */
export function browserTasks(): readonly BrowserTask[] {
  return TASKS
}

/**
 * Score one task against the page content observed after the agent's actions.
 * @param task - the seeded task.
 * @param pageContent - final page HTML; undefined means the session was lost.
 */
export function evaluateBrowserTask(task: BrowserTask, pageContent: string | undefined): BrowserRun {
  if (pageContent === undefined) {
    return { taskId: task.id, reward: 0, maskSample: true, failureKind: 'session_lost' }
  }
  try {
    return { taskId: task.id, reward: task.verify(pageContent) ? 1 : 0, maskSample: false }
  } catch {
    return { taskId: task.id, reward: 0, maskSample: true, failureKind: 'verifier_failed' }
  }
}
