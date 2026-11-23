/**
 * Browser domain contract: host-side CDP tab handle exposed to the web client
 * over the authenticated RPC, so the embedded browser pane can attach, read
 * the shared tab, and detach. The Playwright connection itself stays on the
 * host (Node); only the small handle record crosses the wire.
 */

import type { RpcRequest, RpcResponse } from './rpc.ts'

/** One attached tab as seen by the client, keyed by the CDP target id. */
export interface BrowserTabHandle {
  /** CDP target id of the attached page; stable while the page lives. */
  targetId: string
  /** Last known URL of the attached page. */
  url: string
  /** Last known document title of the attached page. */
  title: string
}

/** Unary methods of the browser domain. */
export interface BrowserApi {
  /**
   * Read the currently attached tab handle, or null when no tab is attached.
   * Empty request payload (literal `{}`).
   */
  getTab(request: RpcRequest<{}>): Promise<RpcResponse<BrowserTabHandle | null>>

  /**
   * Attach the first page of a Chromium CDP endpoint as the shared tab.
   * The Playwright connection and its lifecycle stay on the host.
   * @param request - the CDP endpoint URL (e.g. http://127.0.0.1:9222).
   */
  attachViaCdp(request: RpcRequest<{ cdpUrl: string }>, signal: AbortSignal): Promise<RpcResponse<BrowserTabHandle>>

  /**
   * Forget the attached tab handle and CDP endpoint. Empty response value.
   */
  detach(request: RpcRequest<{}>): Promise<RpcResponse<{}>>

  /**
   * Navigate the attached tab to a URL (or attach the first CDP page when no
   * tab is attached yet). Used when the owner clicks an http(s) link in chat.
   * @param request - the absolute http(s) URL to open.
   */
  navigate(request: RpcRequest<{ url: string }>, signal: AbortSignal): Promise<RpcResponse<BrowserTabHandle>>
}
