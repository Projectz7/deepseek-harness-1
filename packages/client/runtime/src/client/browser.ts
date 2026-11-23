/**
 * Client-side `browser` face backed by the host browser RPC domain.
 * Mirrors the host BrowserService's read surface so the embedded browser-pane
 * widget can resolve `ctx.get('browser')` in the client fiber, while the real
 * Playwright/CDP connection stays on the host.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { IApiClient } from '@deepseek-ai/dsh-api-remotes/client'

/** One CDP-attached tab as seen by the client (matches the host RPC value). */
export interface ClientBrowserTab {
  targetId: string
  url: string
  title: string
}

/** The client browser face consumed by `ui-browser-tab`. */
export interface ClientBrowser {
  getTab(): ClientBrowserTab | null
  attachViaCdp(url: string): Promise<ClientBrowserTab>
  detach(): void
  getCdpUrl(): string | null
  /** Navigate the attached CDP tab to an absolute http(s) URL. */
  navigate(url: string): Promise<ClientBrowserTab>
}

/**
 * Create a client browser face over the RPC api. A local cache holds the
 * attached tab between renders (the RPC is the source of truth on boot).
 * @param api - client RPC api carrying the browser domain.
 * @returns the client browser face.
 */
export function createClientBrowser(api: IApiClient): ClientBrowser {
  let tab: ClientBrowserTab | null = null
  let cdpUrl: string | null = null
  // No boot-time RPC: a deployment that does not mount the browser domain
  // must still open cleanly. The tab is discovered when the owner attaches.
  return {
    getTab: () => tab,
    getCdpUrl: () => cdpUrl,
    async attachViaCdp(url: string): Promise<ClientBrowserTab> {
      const response = await api.browser.attachViaCdp({ cdpUrl: url })
      if (!response.result.ok) throw new Error(response.result.error.message)
      tab = response.result.value
      cdpUrl = url
      return tab
    },
    async navigate(url: string): Promise<ClientBrowserTab> {
      const response = await api.browser.navigate({ url })
      if (!response.result.ok) throw new Error(response.result.error.message)
      tab = response.result.value
      return tab
    },
    detach(): void {
      tab = null
      cdpUrl = null
      void api.browser.detach({})
    },
  }
}

/** Register the client browser face on the runtime fiber. */
export function provideClientBrowser(ctx: Context, api: IApiClient): () => void {
  return ctx.provide('browser', createClientBrowser(api))
}
