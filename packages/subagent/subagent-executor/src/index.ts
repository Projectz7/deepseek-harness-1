/**
 * Model selection background delegations run on: the "executor brain" a
 * delegation tool hands its children, absent to inherit the calling agent's
 * route.
 *
 * The same layering as `agent-default-model`: an optional composition entry is
 * the base of a Settings section, and a mounted settings provider layers the
 * user's choice over it live. The consumer is `tool-subagent`, which resolves
 * one override per delegation — an explicit per-call route beats the
 * composition's own `agentOptions`, which beats this selection; when none names
 * a brain the child inherits its parent's (resolveChildAgentOptions).
 *
 * Deliberately no `reasoningEffort`: `AgentOptions` cannot carry one, so a
 * saved effort would be silently dropped — the executor runs the provider's
 * per-model default.
 *
 * @module @deepseek-ai/dsh-subagent-executor
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Model selection background delegations run on, absent to inherit the calling agent's. */
    subagentExecutor: SubagentExecutorConfig
  }
}

/** Settings namespace carrying the delegation executor selection. */
export const SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE = settingsNamespace('subagent-executor')

/** Stored and composed executor selection; either half alone reads as unset. */
export interface SubagentExecutorSettings {
  /** Registered provider route. */
  provider?: string
  /** Provider-owned model id. */
  model?: string
}

/** Schema of the executor settings section. */
export const SUBAGENT_EXECUTOR_SETTINGS_SCHEMA: z<SubagentExecutorSettings> = z.object({
  provider: z.string(),
  model: z.string(),
})

/** The user-writable slice of this plugin's config. */
export interface Config extends SubagentExecutorSettings {}

/** Runtime schema for the plugin config; an empty entry means "inherit". */
export const Config: z<Config> = z.object({
  provider: z.string(),
  model: z.string(),
})

/**
 * Owns the delegation executor selection independently of any delegation tool.
 * The composition entry remains usable without a settings provider; when one
 * is mounted, its user layer is read live.
 */
export class SubagentExecutorConfig extends Service {
  private source: () => SubagentExecutorSettings

  // A loader row without `config:` applies the plugin with undefined config
  // (same shape as auto-approve's apply default): "no default brain" is a
  // valid deployment, not a misconfiguration to fail loud over.
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'subagentExecutor')
    const entry: SubagentExecutorSettings = {
      ...config.provider === undefined ? {} : { provider: config.provider },
      ...config.model === undefined ? {} : { model: config.model },
    }
    this.source = () => entry
    installSettingsSection(ctx, SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE, SUBAGENT_EXECUTOR_SETTINGS_SCHEMA, entry, {
      setSource: (current) => { this.source = current },
      // Every consumer reads through currentSelection(), so no registration-level
      // fact needs rebuilding when the settings document changes.
      onChange: () => {},
    })
  }

  /**
   * Read the current executor selection.
   * @returns a detached provider/model route, or undefined when delegations
   * should inherit the calling agent's (either half alone reads as unset).
   */
  currentSelection(): { provider: string; model: string } | undefined {
    const current = this.source()
    if (current.provider === undefined || current.model === undefined) return undefined
    return { provider: current.provider, model: current.model }
  }

  /**
   * Save the complete executor selection. Without a settings provider this is
   * a no-op and the composition entry remains current.
   * @param next - resolved selection accepted by the picker.
   * @returns fulfillment after the optional settings write settles.
   */
  async saveSelection(next: { provider: string; model: string }): Promise<void> {
    await this.ctx.get('settings')?.replace(SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE, next)
  }

  /**
   * Clear the user's selection back to inherit; a non-empty composition entry
   * underneath remains effective.
   * @returns fulfillment after the optional settings write settles.
   */
  async clearSelection(): Promise<void> {
    await this.ctx.get('settings')?.replace(SUBAGENT_EXECUTOR_SETTINGS_NAMESPACE, {})
  }
}

export default SubagentExecutorConfig
