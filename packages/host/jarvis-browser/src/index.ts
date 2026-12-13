/**
 * Additive CDP browser tools with a permission-first gate. The shared tab is
 * attached on demand from an existing browser's remote debugging port; no
 * profile, credential store or shipped browser package is modified.
 * @module @deepseek-ai/dsh-jarvis-browser
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const name = 'jarvis-browser'
export const inject = ['tools']

export interface Config {
  /** Remote-debugging endpoint of the user's browser (Chrome --remote-debugging-port). */
  cdpUrl?: string
  /** Maximum characters kept in one page-content result. */
  maxOutputChars?: number
  /** Actions refused before any tab I/O (e.g. evaluate). */
  deniedActions?: string[]
  /** Actions routed through the approval seam before dispatch. */
  confirmActions?: string[]
}

export const Config: z<Config> = z.object({
  cdpUrl: z.string().default('http://127.0.0.1:9222'),
  maxOutputChars: z.number().default(12000),
  deniedActions: z.array(z.string()).default([]),
  confirmActions: z.array(z.string()).default([]),
})

function actionOf(args: unknown): string {
  if (typeof args !== 'object' || args === null || !('action' in args)) return ''
  return String((args as { action?: unknown }).action ?? '')
}

export function apply(ctx: Context, config: Config): void {
  const denied = new Set(config.deniedActions ?? [])
  const confirm = new Set(config.confirmActions ?? [])
  const maxChars = config.maxOutputChars ?? 12000
  const cdpUrl = config.cdpUrl ?? 'http://127.0.0.1:9222'

  if (denied.size > 0 || confirm.size > 0) {
    ctx.on('tools/pre-execute', async (exec, next): Promise<PreToolDecision> => {
      if (exec.name !== 'site_explorer') return next()
      const action = actionOf(exec.arguments)
      if (action === '') return next()
      if (denied.has(action)) {
        return { kind: 'deny', reason: `site_explorer action "${action}" is denied by browser policy` }
      }
      if (confirm.has(action)) {
        return { kind: 'ask', reason: `site_explorer action "${action}" needs approval` }
      }
      return next()
    })
  }

  async function page(): Promise<import('playwright').Page | undefined> {
    try {
      const { chromium } = await import('playwright')
      const browser = await chromium.connectOverCDP(cdpUrl)
      const existing = browser.contexts()[0]?.pages()[0]
      if (existing !== undefined) return existing
      const context = browser.contexts()[0] ?? (await browser.newContext())
      return await context.newPage()
    } catch (error) {
      ctx.logger.warn(`jarvis-browser CDP attach failed: ${String(error)}`)
      return undefined
    }
  }

  ctx.tools.register(defineTool({
    name: 'site_explorer',
    description: 'Site Explorer over a shared browser tab through CDP: navigate, snapshot/source HTML, read console and evaluate JavaScript on a logged-in page.',
    parameters: {
      action: { type: 'string', required: true, enum: ['navigate', 'snapshot', 'source', 'console', 'evaluate'] },
      url: { type: 'string', description: 'URL for navigate' },
      text: { type: 'string', description: 'JavaScript expression for evaluate' },
    },
    output: { schema: { type: 'string' }, render: (_a, v: string) => [{ type: 'text', text: v }] },
    async execute(args) {
      const a = args as Record<string, unknown>
      const action = String(a.action)
      const tab = await page()
      if (tab === undefined) {
        return `No CDP tab available at ${cdpUrl}. Start Chrome with --remote-debugging-port=9222 and open the page to inspect.`
      }
      try {
        if (action === 'navigate') {
          const url = String(a.url ?? '')
          await tab.goto(url, { waitUntil: 'domcontentloaded' })
          return `Navigated to ${url}`
        }
        if (action === 'snapshot' || action === 'source') {
          const html = await tab.content()
          return html.slice(0, maxChars)
        }
        if (action === 'console') {
          const logs = await tab.evaluate(() => (window as unknown as { __dshLogs?: unknown }).__dshLogs ?? [])
          return `Console: ${JSON.stringify(logs)}`
        }
        if (action === 'evaluate') {
          const result = await tab.evaluate(String(a.text ?? ''))
          return JSON.stringify(result).slice(0, maxChars)
        }
        return `Unknown action ${action}`
      } catch (error) {
        return `site_explorer ${action} failed: ${String(error)}`
      }
    },
  }))
}
