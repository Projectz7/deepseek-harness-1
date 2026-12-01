/**
 * Additive Jarvis screen plugin: read-only capture and desktop input behind
 * host-local routes. Registered only in the user profile layer.
 * @module @deepseek-ai/dsh-jarvis-screen
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { captureScreen, desktopInput, type InputAction } from './screen.ts'

export const name = 'jarvis-screen'

export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (scope: Context) => {
    const disposeCapture = scope.webServer.register({
      kind: 'exact',
      path: '/api/jarvis/screen',
      handler: (_req: IncomingMessage, res: ServerResponse) => {
        captureScreen().then((frame) => {
          res.statusCode = 200
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({
            width: frame.width,
            height: frame.height,
            image: `data:image/png;base64,${frame.bytes.toString('base64')}`,
          }))
        }).catch((error) => {
          res.statusCode = 500
          res.end(String(error instanceof Error ? error.message : error))
        })
      },
    })
    const disposeInput = scope.webServer.register({
      kind: 'exact',
      path: '/api/jarvis/screen/input',
      handler: (req: IncomingMessage, res: ServerResponse) => {
        const chunks: Buffer[] = []
        req.on('data', (chunk) => { chunks.push(Buffer.from(chunk)) })
        req.on('end', () => {
          try {
            const action = JSON.parse(Buffer.concat(chunks).toString('utf8')) as InputAction
            void desktopInput(action).then(() => {
              res.statusCode = 200
              res.end('{}')
            }).catch((error) => {
              res.statusCode = 500
              res.end(String(error instanceof Error ? error.message : error))
            })
          } catch {
            res.statusCode = 400
            res.end('invalid input action')
          }
        })
      },
    })
    ctx.effect(() => () => { disposeCapture(); disposeInput() })
  })
}
