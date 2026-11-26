#!/usr/bin/env node
/**
 * Snapshot-only Loader driver for the `/plugins` command REAL-composition
 * smoke: boot the fixture composition through the app bin glue, drive the
 * command lifecycle through the real commands service against the root
 * agent, and stream each settled execution and tool-roster probe as
 * canonical JSONL. No model call runs.
 *
 * `USERPROFILE`/`HOME` redirect to the isolated cwd before boot: the command
 * plugin persists `~/.dsh/plugins.json` through `os.homedir()`, which ignores
 * the smoke harness's `DSH_HOME`, and the smoke must not touch the real
 * owner file.
 * @module @deepseek-ai/dsh-command-plugins/tests
 */

import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { boot, installFailLoud, loadEnv, resolveConfigPath } from '@deepseek-ai/dsh-app-boot'
import type { CommandExecution } from '@deepseek-ai/dsh-commands'

const isolatedHome = resolve(process.cwd(), '.dsh-home')
process.env.USERPROFILE = isolatedHome
process.env.HOME = isolatedHome

const NAME = 'command-plugins-driver'
const [configPath] = process.argv.slice(2)
if (configPath === undefined) {
  throw new Error(`${NAME}: expected <config-path>`)
}

function rootAgent(ctx: Context): Agent {
  const agents = ctx.get('agents')?.roots() ?? []
  const [agent] = agents
  if (agent === undefined) throw new Error(`${NAME}: fixture composition exposes no root agent`)
  return agent
}

async function runCommand(ctx: Context, agent: Agent, line: string): Promise<void> {
  const commands = ctx.get('commands')
  if (commands === undefined) throw new Error(`${NAME}: commands service missing`)
  const execution: CommandExecution | undefined = await commands.execute(
    agent,
    line,
    [],
    new AbortController().signal,
  )
  if (execution === undefined) throw new Error(`${NAME}: "${line}" did not resolve to a registered command`)
  process.stdout.write(`${JSON.stringify({
    type: 'command',
    line,
    kind: execution.result.kind,
    text: execution.result.text,
  })}\n`)
}

function rosterProbe(ctx: Context, agent: Agent, label: string): void {
  const tools = ctx.get('tools')
  if (tools === undefined) throw new Error(`${NAME}: tools service missing`)
  const names = tools.schemas(agent).map(schema => schema.name)
  process.stdout.write(`${JSON.stringify({ type: 'roster', label, names })}\n`)
}

const uninstallFailLoud = installFailLoud(NAME)
let ctx: Context | undefined
try {
  loadEnv(NAME)
  ctx = await boot(NAME, resolveConfigPath(configPath, undefined))
  const agent = rootAgent(ctx)
  await runCommand(ctx, agent, '/plugins ext')
  await runCommand(ctx, agent, '/plugins load jarvis')
  rosterProbe(ctx, agent, 'after-load')
  await runCommand(ctx, agent, '/plugins ext')
  await runCommand(ctx, agent, '/plugins unload jarvis')
  rosterProbe(ctx, agent, 'after-unload')
  await ctx.sessions.flush(agent.session)
} catch (error: unknown) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
} finally {
  await ctx?.fiber.dispose()
  uninstallFailLoud()
}
