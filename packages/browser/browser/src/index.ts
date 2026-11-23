/**
 * Browser service: holds CDP-attached tab handle for autonomous navigation.
 * @module @deepseek-ai/dsh-browser
 */
import { Service, type Context } from '@deepseek-ai/cordis'

export interface BrowserTabHandle {
  targetId: string
  url: string
  title: string
}

/**
 * Holds the shared-browser tab handle and CDP endpoint that the picker
 * attaches, so tools can act on the user's tab without a provider registry.
 */
export class BrowserService extends Service {
  private tab: BrowserTabHandle | null = null
  private cdpUrl: string | null = null

  constructor(ctx: Context) {
    super(ctx, 'browser')
  }

  /**
   * Store the tab handle chosen by the user; later calls act on it.
   * @param tab - The shared tab handle to store.
   */
  attach(tab: BrowserTabHandle): void { this.tab = tab }
  /** Forget the attached tab handle and CDP endpoint. */
  detach(): void { this.tab = null; this.cdpUrl = null }
  /**
   * Return the attached tab handle, or null when nothing is attached.
   * @returns The stored tab handle, or null.
   */
  getTab(): BrowserTabHandle | null { return this.tab }

  /**
   * Store or clear the Chrome DevTools Protocol endpoint used for live actions.
   * @param url - The CDP endpoint, or null to clear it.
   */
  setCdpUrl(url: string | null): void { this.cdpUrl = url }
  /**
   * Return the stored CDP endpoint, or null when none was set.
   * @returns The stored CDP endpoint, or null.
   */
  getCdpUrl(): string | null { return this.cdpUrl }

  /**
   * Connect over CDP and attach the first page as the shared tab.
   * On connection failure, keeps the endpoint and attaches a placeholder handle.
   * @param cdpUrl - The Chrome DevTools Protocol endpoint to connect to.
   * @returns The attached tab handle.
   */
  async attachViaCdp(cdpUrl: string): Promise<BrowserTabHandle> {
    this.cdpUrl = cdpUrl
    try {
      const { chromium } = await import('playwright')
      const browser = await chromium.connectOverCDP(cdpUrl)
      const contexts = browser.contexts()
      const page = contexts[0]?.pages()[0]
      if (page === undefined) throw new Error('No page found via CDP')
      const handle: BrowserTabHandle = { targetId: cdpUrl, url: page.url(), title: await page.title().catch(() => cdpUrl) }
      this.tab = handle
      return handle
    } catch (error: unknown) {
      const handle: BrowserTabHandle = { targetId: cdpUrl, url: cdpUrl, title: `CDP ${cdpUrl}` }
      this.tab = handle
      this.ctx.logger.warn(`browser: CDP attach fallback for ${cdpUrl}: ${String(error)}`)
      return handle
    }
  }

  /**
   * Navigate the CDP-attached page to an absolute http(s) URL, reusing the
   * stored endpoint. Reconnects per call: the service owns only the handle,
   * never a long-lived Playwright connection.
   * @param url - absolute http(s) URL to open.
   * @returns the refreshed tab handle.
   */
  async navigate(url: string): Promise<BrowserTabHandle> {
    const cdpUrl = this.cdpUrl
    if (cdpUrl === null) throw new Error('browser: no CDP endpoint attached')
    const { chromium } = await import('playwright')
    const browser = await chromium.connectOverCDP(cdpUrl)
    const page = browser.contexts()[0]?.pages()[0]
    if (page === undefined) throw new Error('browser: no page found via CDP')
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    const handle: BrowserTabHandle = { targetId: cdpUrl, url: page.url(), title: await page.title().catch(() => url) }
    this.tab = handle
    return handle
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    browser: BrowserService
  }
}

/**
 * Service plugin entry. The default-exported Service self-provides
 * `browser` from its constructor — no manual `ctx.provide()` in an
 * apply body (that registers the same name twice and fails boot).
 */
export default BrowserService
