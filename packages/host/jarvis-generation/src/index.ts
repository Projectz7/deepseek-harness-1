/**
 * Additive image generation: one read-only prompt route backed by the keyless
 * Pollinations endpoint. No shipped generation capability is touched.
 * @module @deepseek-ai/dsh-jarvis-generation
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'

export const name = 'jarvis-generation'

const MAX_PROMPT = 800

export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (scope: Context) => {
    const dispose = scope.webServer.register({
      kind: 'exact',
      path: '/api/jarvis/image',
      handler: (req: IncomingMessage, res: ServerResponse) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        const prompt = (url.searchParams.get('prompt') ?? '').trim().slice(0, MAX_PROMPT)
        if (prompt === '') {
          res.statusCode = 400
          res.end('missing prompt')
          return
        }
        const width = Math.min(1024, Math.max(256, Number(url.searchParams.get('width') ?? 768)))
        const height = Math.min(1024, Math.max(256, Number(url.searchParams.get('height') ?? 768)))
        const target = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&nologo=true`
        fetch(target, { signal: AbortSignal.timeout(60_000) }).then(async (response) => {
          if (!response.ok) throw new Error(`generator HTTP ${String(response.status)}`)
          const bytes = Buffer.from(await response.arrayBuffer())
          res.statusCode = 200
          res.setHeader('content-type', 'image/jpeg')
          res.end(bytes)
        }).catch((error) => {
          res.statusCode = 502
          res.end(String(error instanceof Error ? error.message : error))
        })
      },
    })
    ctx.effect(() => () => { dispose() })
  })
}
