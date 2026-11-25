/**
 * Fábrica IA host path: the four fixed FABRICA-*.md parsers fold
 * model-written Markdown tolerantly (missing file → `present: false`,
 * unparsable line → skipped), the rotator probe folds network failures into
 * `ok: false`, and the GET route answers the JSON status over a real
 * WorkspaceRegistry — 400 from the query schema, 404 for an unknown
 * workspace, 500 for read failures beyond missing files. Token totals ride
 * the attached session's tokenUsage projection and stay absent otherwise.
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import UserQuestionService from '@deepseek-ai/dsh-user-questions'
import WorkspaceRegistry from '@deepseek-ai/dsh-workspace'
import type { WorkspaceId } from '@deepseek-ai/dsh-host-apiproxy/api'
import { createApiProxy, toFetchHandler } from '@deepseek-ai/dsh-host-apiproxy'
import type { ApiProxy, ApiProxyDefaults } from '@deepseek-ai/dsh-host-apiproxy'
import { MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import {
  DEFAULT_FABRICA_ROTATOR_HEALTH_URL, EMPTY_FABRICA_DAILY, EMPTY_FABRICA_PLAN, EMPTY_FABRICA_REPORT,
  EMPTY_FABRICA_STATE, FABRICA_FILE_NAMES, localDateIso, parseDailySteps, parsePlanProgress,
  parseReportExcerpt, parseStateExcerpt, probeFabricaRotator, readFabricaFile,
} from '../src/fabrica-ia.ts'

const STATUS_URL = 'http://host/api/fabrica'

const PLAN = [
  '# FABRICA-PLANO',
  '1. [x] Etapa 1: levantar requisitos.',
  '2. [ ] Etapa 2: implementar o parser do plano.',
  '3. [X] Etapa 3: escrever os testes.',
  '4. [ ] Etapa 4: rodar os gates.',
  '5. [ ] Etapa 5: escrever o relatório final desta diretiva.',
  '',
].join('\n')

const STATE = [
  '# FABRICA-ESTADO',
  '',
  'Ciclo 2 em andamento. Falta cobrir a rota HTTP e o widget; depois disso,',
  'resta apenas a documentação para o próximo ciclo retomar sozinho.',
  '',
].join('\n')

const TODAY_ISO = localDateIso(new Date())

const DIARIO = [
  '# FABRICA-DIARIO',
  '',
  `## ${TODAY_ISO} — sessão matinal`,
  '- [x] Parser do plano dobrado e testado',
  '- [x] Rota /api/fabrica verde no harness',
  '- [ ] Cobertura do widget ainda pendente',
  '',
  '## 2026-01-01 — sessão antiga',
  '- [x] Passo de um dia anterior que não pode contar hoje',
  'Relatório antigo: bootstrap do preset finalizado.',
  '',
].join('\n')

const RELATORIO = '# FABRICA-RELATORIO\n\nDiretiva concluída com 26 etapas fechadas.\n'

/** The booted harness roots created during this spec file's run. */
const roots: string[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }
})

describe('Fábrica IA parsers', () => {
  it('folds plan steps and keeps the first unfinished step as nextStep', () => {
    expect(parsePlanProgress(PLAN)).toEqual({
      present: true,
      totalSteps: 5,
      doneSteps: 2,
      nextStep: 'Etapa 2: implementar o parser do plano.',
    })
  })

  it('answers no nextStep when every step is done, and zero steps for prose only', () => {
    const done = parsePlanProgress('1. [x] a\n2. [x] b\n')
    expect(done).toEqual({ present: true, totalSteps: 2, doneSteps: 2 })
    expect(parsePlanProgress('# sem passos\napenas texto')).toEqual({ present: true, totalSteps: 0, doneSteps: 0 })
    expect(EMPTY_FABRICA_PLAN).toEqual({ present: false, totalSteps: 0, doneSteps: 0 })
  })

  it('trims the state excerpt and bounds it to 600 characters', () => {
    const parsed = parseStateExcerpt(`${'x'.repeat(700)}\n\n`)
    expect(parsed.present).toBe(true)
    expect(parsed.excerpt?.length).toBe(600)
    expect(parseStateExcerpt('   ').excerpt).toBeUndefined()
    expect(EMPTY_FABRICA_STATE).toEqual({ present: false })
  })

  it('counts only today dated steps and keeps the last non-empty log lines', () => {
    const parsed = parseDailySteps(DIARIO, TODAY_ISO)
    expect(parsed.present).toBe(true)
    expect(parsed.stepsToday).toBe(2)
    expect(parsed.entries).toEqual([
      '- [x] Parser do plano dobrado e testado',
      '- [x] Rota /api/fabrica verde no harness',
      '- [ ] Cobertura do widget ainda pendente',
      '## 2026-01-01 — sessão antiga',
      '- [x] Passo de um dia anterior que não pode contar hoje',
      'Relatório antigo: bootstrap do preset finalizado.',
    ])
  })

  it('answers zero steps for today while still tailing the log', () => {
    const parsed = parseDailySteps(DIARIO, '2030-01-01')
    expect(parsed.stepsToday).toBe(0)
    expect(parsed.entries.length).toBeGreaterThan(0)
    expect(EMPTY_FABRICA_DAILY).toEqual({ present: false, stepsToday: 0, entries: [] })
  })

  it('bounds the report excerpt to 400 characters', () => {
    const parsed = parseReportExcerpt(`${'y'.repeat(500)}`)
    expect(parsed.excerpt?.length).toBe(400)
    expect(parseReportExcerpt(RELATORIO).excerpt).toBe(RELATORIO.trim())
    expect(EMPTY_FABRICA_REPORT).toEqual({ present: false })
  })

  it('labels the local calendar date, not UTC', () => {
    expect(localDateIso(new Date(2026, 7, 11, 23, 59))).toBe('2026-08-11')
  })

  it('reads a missing file as undefined and an existing file as text', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-fabrica-parse-'))
    roots.push(root)
    const controller = new AbortController()
    expect(await readFabricaFile(join(root, 'FABRICA-PLANO.md'), controller.signal)).toBeUndefined()
    writeFileSync(join(root, FABRICA_FILE_NAMES.plan), PLAN)
    expect(await readFabricaFile(join(root, FABRICA_FILE_NAMES.plan), controller.signal)).toBe(PLAN)
  })

  it('folds a refused health probe into ok:false and rethrows only cancellation', async () => {
    const controller = new AbortController()
    const refused = await probeFabricaRotator('http://127.0.0.1:9/health', controller.signal)
    expect(refused.ok).toBe(false)
    expect(refused.reason).toContain('rotator inacessível')
    controller.abort()
    await expect(
      probeFabricaRotator(DEFAULT_FABRICA_ROTATOR_HEALTH_URL, controller.signal),
    ).rejects.toThrow()
  })
})

/** Compose the API over the real session/agent/storage/workspace services. */
async function buildApi(seams: Pick<ApiProxyDefaults, 'probeFabricaRotator' | 'readFabricaFile'> = {}) {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(UserQuestionService)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend())
  const storageDomain = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', storageDomain)
  ctx.provide('storageDomain', storageDomain)
  ctx.provide('sessionPersistence', { list: () => Promise.resolve([]) } as never)
  await ctx.plugin(WorkspaceRegistry)
  const api: ApiProxy = createApiProxy(ctx, {
    defaultModelSelection: () => ({ provider: 'p', model: 'm' }),
    cwd: '/tmp',
    probeFabricaRotator: async () => ({ ok: true, health: { status: 'ok' } }),
    ...seams,
  })
  return { ctx, api }
}

/** One registered workspace over a fresh temp root seeded with the given files. */
async function seedWorkspace(
  ctx: Context,
  files: Partial<Record<keyof typeof FABRICA_FILE_NAMES, string>>,
): Promise<WorkspaceId> {
  const root = mkdtempSync(join(tmpdir(), 'dsh-fabrica-route-'))
  roots.push(root)
  for (const [key, body] of Object.entries(files) as [keyof typeof FABRICA_FILE_NAMES, string][]) {
    writeFileSync(join(root, FABRICA_FILE_NAMES[key]), body)
  }
  const workspace = await ctx.workspaceRegistry.create(root)
  return workspace.id
}

describe('Fábrica IA fetch route', () => {
  it('rejects requests without workspaceId with the schema 400', async () => {
    const { api } = await buildApi()
    const response = await toFetchHandler(api).fetch(new Request(STATUS_URL))
    expect(response.status).toBe(400)
    expect(await response.text()).toBe('missing or invalid workspaceId query parameter')
  })

  it('answers 404 for an unknown workspace id', async () => {
    const { api } = await buildApi()
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=ws-none`),
    )
    expect(response.status).toBe(404)
    expect(await response.text()).toBe('workspace not found')
  })

  it('reads the four fixed files over a registered workspace', async () => {
    const { ctx, api } = await buildApi()
    const workspaceId = await seedWorkspace(ctx, { plan: PLAN, state: STATE, daily: DIARIO, report: RELATORIO })
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}`),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/json')
    const status = await response.json() as {
      plan: { present: boolean; totalSteps: number; doneSteps: number; nextStep?: string }
      state: { present: boolean; excerpt?: string }
      daily: { present: boolean; stepsToday: number; entries: string[] }
      report: { present: boolean; excerpt?: string }
      rotator: { ok: boolean; health?: unknown }
    }
    expect(status.plan).toEqual({
      present: true, totalSteps: 5, doneSteps: 2, nextStep: 'Etapa 2: implementar o parser do plano.',
    })
    expect(status.state.excerpt).toContain('Ciclo 2 em andamento')
    expect(status.daily.stepsToday).toBe(2)
    expect(status.report.excerpt).toBe(RELATORIO.trim())
    expect(status.rotator).toEqual({ ok: true, health: { status: 'ok' } })
    expect('tokens' in status).toBe(false)
  })

  it('keeps an empty workspace status with every section absent', async () => {
    const { ctx, api } = await buildApi()
    const workspaceId = await seedWorkspace(ctx, {})
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}`),
    )
    expect(response.status).toBe(200)
    const status = await response.json() as Record<string, unknown>
    expect(status.plan).toEqual(EMPTY_FABRICA_PLAN)
    expect(status.state).toEqual(EMPTY_FABRICA_STATE)
    expect(status.daily).toEqual(EMPTY_FABRICA_DAILY)
    expect(status.report).toEqual(EMPTY_FABRICA_REPORT)
  })

  it('folds a rotator probe failure into ok:false with its reason', async () => {
    const { ctx, api } = await buildApi({
      probeFabricaRotator: async () => ({ ok: false, reason: 'HTTP 503' }),
    })
    const workspaceId = await seedWorkspace(ctx, {})
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}`),
    )
    const status = await response.json() as { rotator: { ok: boolean; reason?: string } }
    expect(status.rotator).toEqual({ ok: false, reason: 'HTTP 503' })
  })

  it('rides the attached session tokenUsage projection when present', async () => {
    const { ctx, api } = await buildApi()
    const session = ctx.sessions.create(SessionId('fabrica-tokens-1'))
    ctx.provide('sessionProjections', {
      snapshot: () => ({
        asOfSeq: 3,
        values: { tokenUsage: { uncachedInputTokens: 11, outputTokens: 22, cacheReadTokens: 33, cacheWriteTokens: 44 } },
      }),
    } as never)
    const workspaceId = await seedWorkspace(ctx, { plan: PLAN })
    const response = await toFetchHandler(api).fetch(
      new Request(
        `${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}&sessionId=fabrica-tokens-1`,
      ),
    )
    expect(response.status).toBe(200)
    const status = await response.json() as { tokens?: Record<string, number> }
    expect(status.tokens).toEqual({
      uncachedInputTokens: 11, outputTokens: 22, cacheReadTokens: 33, cacheWriteTokens: 44,
    })
    expect(session.id).toBe(SessionId('fabrica-tokens-1'))
  })

  it('omits tokens for a sessionId that is not attached', async () => {
    const { ctx, api } = await buildApi()
    const workspaceId = await seedWorkspace(ctx, {})
    const response = await toFetchHandler(api).fetch(
      new Request(
        `${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}&sessionId=fabrica-absent-1`,
      ),
    )
    const status = await response.json() as Record<string, unknown>
    expect('tokens' in status).toBe(false)
  })

  it('answers 500 when a read fails beyond a missing file', async () => {
    const { ctx, api } = await buildApi({
      readFabricaFile: async () => {
        throw new Error('EACCES: permission denied')
      },
    })
    const workspaceId = await seedWorkspace(ctx, { plan: PLAN })
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}`),
    )
    expect(response.status).toBe(500)
    expect(await response.text()).toBe('fabrica IA failed to read the workspace files')
  })

  it('mirrors the status for HEAD without a body', async () => {
    const { ctx, api } = await buildApi()
    const workspaceId = await seedWorkspace(ctx, { plan: PLAN })
    const response = await toFetchHandler(api).fetch(
      new Request(`${STATUS_URL}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'HEAD' }),
    )
    expect(response.status).toBe(200)
    expect((await response.arrayBuffer()).byteLength).toBe(0)
  })
})
