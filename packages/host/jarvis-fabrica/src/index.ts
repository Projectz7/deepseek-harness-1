/**
 * Additive Fábrica IA host plugin. Contributes cycle progress to the model
 * prompt and serves the same status to the Jarvis panel over a read-only route.
 * @module @deepseek-ai/dsh-jarvis-fabrica
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-workspace'
import { formatFabricaContext, readFabricaStatus } from './fabrica.ts'

export const name = 'jarvis-fabrica'
export const inject = ['systemPrompt', 'sessions', 'workspaceRegistry']

export function apply(ctx: Context): void {
  ctx.systemPrompt.context({
    name: 'jarvis:fabrica-status',
    order: 105,
    text: context => formatFabricaContext(readFabricaStatus(context.agent?.session.header.cwd)),
  })
  ctx.inject(['webServer'], (scope: Context) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: '/api/jarvis/fabrica',
      handler: (req: IncomingMessage, res: ServerResponse) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        const id = url.searchParams.get('sessionId')
        const session = id === null ? undefined : ctx.sessions.get(id as never)
        const cwd = session?.header.cwd ?? ctx.workspaceRegistry.list()[0]?.path
        const status = readFabricaStatus(cwd)
        res.statusCode = 200
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ ...status, spoken: formatFabricaContext(status) }))
      },
    }))
  })
}
