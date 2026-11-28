/** Browser eval harness: state-based rewards and masked infrastructure failures. */
import { describe, expect, it } from 'vitest'
import { browserTasks, evaluateBrowserTask, type BrowserTask } from './browser-gym.ts'

describe('browserTasks', () => {
  it('ships deterministic seeds for checkout, login and price tasks', () => {
    const tasks = browserTasks()
    expect(tasks.map(task => task.id)).toEqual(['checkout-form', 'login-form', 'visible-price'])
    for (const task of tasks) expect(task.seedHtml).toContain('<html>')
  })

  it('rewards a valid success and a valid failure differently from a lost session', () => {
    const task = browserTasks()[0] as BrowserTask
    expect(evaluateBrowserTask(task, task.seedHtml)).toMatchObject({ reward: 1, maskSample: false })
    expect(evaluateBrowserTask(task, '<html><body>nothing</body></html>'))
      .toMatchObject({ reward: 0, maskSample: false })
    expect(evaluateBrowserTask(task, undefined))
      .toMatchObject({ reward: 0, maskSample: true, failureKind: 'session_lost' })
  })

  it('masks a verifier exception instead of turning it into a model failure', () => {
    const broken: BrowserTask = { id: 'broken', seedHtml: '', verify: () => { throw new Error('oops') } }
    expect(evaluateBrowserTask(broken, '<html/>'))
      .toMatchObject({ reward: 0, maskSample: true, failureKind: 'verifier_failed' })
  })
})
