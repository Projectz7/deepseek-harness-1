/** Delegation executor settings layered over a real settings provider. */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SubagentExecutorConfig, { SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE } from '../src/index.ts'
import { SettingsProvider } from '@deepseek-ai/dsh-settings'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'

/** The smallest real provider: one in-memory document, always writable. */
class MemorySettings extends SettingsProvider {
  doc: Record<string, unknown> = {}

  get writable(): boolean {
    return true
  }

  protected load(): Promise<Record<string, unknown>> {
    return Promise.resolve(structuredClone(this.doc))
  }

  protected persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.doc = { ...this.doc, [ns]: structuredClone(section) }
    return Promise.resolve()
  }
}

async function boot(config?: { provider?: string; model?: string }): Promise<{
  ctx: Context
  settingsFiber: Context['fiber']
  executor: SubagentExecutorConfig
}> {
  const ctx = new Context()
  const settingsFiber = ctx.plugin(MemorySettings)
  await settingsFiber.await()
  await ctx.plugin(SubagentExecutorConfig, config ?? {})
  return { ctx, settingsFiber, executor: ctx.subagentExecutor }
}

describe('SubagentExecutorConfig', () => {
  it('reads undefined when nothing names a brain', async () => {
    const bench = await boot()
    expect(bench.executor.currentSelection()).toBeUndefined()
    await bench.ctx.fiber.dispose()
  })

  it('resolves the composition entry', async () => {
    const bench = await boot({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    expect(bench.executor.currentSelection()).toEqual({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.ctx.fiber.dispose()
  })

  it('resolves the user layer over the composition entry', async () => {
    const bench = await boot({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.executor.saveSelection({ provider: 'kimi', model: 'kimi-k3' })
    expect(bench.executor.currentSelection()).toEqual({ provider: 'kimi', model: 'kimi-k3' })
    await bench.ctx.fiber.dispose()
  })

  it('reads undefined when the effective section is missing either half', async () => {
    // Empty composition entry: a partial user write cannot borrow a provider
    // half from nowhere, so AgentOptions gets no route and delegations inherit.
    const bench = await boot()
    await bench.settingsFiber.ctx.settings.replace(SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE, {
      model: 'kimi-k3',
    })
    expect(bench.executor.currentSelection()).toBeUndefined()
    await bench.ctx.fiber.dispose()
  })

  it('layers a hand-written partial section over the composition entry', async () => {
    // Same per-field merge as agent-default-model: the composition may pin the
    // provider while the user layer swaps the model.
    const bench = await boot({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.settingsFiber.ctx.settings.replace(SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE, {
      model: 'kimi-k3',
    })
    expect(bench.executor.currentSelection()).toEqual({ provider: 'nvidia', model: 'kimi-k3' })
    await bench.ctx.fiber.dispose()
  })

  it('clears the user selection back to the composition entry', async () => {
    const bench = await boot({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.executor.saveSelection({ provider: 'kimi', model: 'kimi-k3' })
    await bench.executor.clearSelection()
    expect(bench.executor.currentSelection()).toEqual({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.ctx.fiber.dispose()
  })

  it('clears to inheritance when the composition entry is empty', async () => {
    const bench = await boot()
    await bench.executor.saveSelection({ provider: 'kimi', model: 'kimi-k3' })
    await bench.executor.clearSelection()
    expect(bench.executor.currentSelection()).toBeUndefined()
    await bench.ctx.fiber.dispose()
  })

  it('falls back to the composition entry when the settings provider detaches', async () => {
    const bench = await boot({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.executor.saveSelection({ provider: 'kimi', model: 'kimi-k3' })
    await bench.settingsFiber.dispose()
    expect(bench.executor.currentSelection()).toEqual({ provider: 'nvidia', model: 'z-ai/glm-5.3' })
    await bench.ctx.fiber.dispose()
  })

  it('keeps the composition entry when no settings provider is mounted', async () => {
    const ctx = new Context()
    await ctx.plugin(SubagentExecutorConfig, { provider: 'p', model: 'm' })
    await ctx.subagentExecutor.saveSelection({ provider: 'other', model: 'other' })
    expect(ctx.subagentExecutor.currentSelection()).toEqual({ provider: 'p', model: 'm' })
    await ctx.fiber.dispose()
  })
})
