import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { decompressZstdFrame, scanZstdFrames } from '@deepseek-ai/dsh-session-persistence-jsonl/src/zstd.ts'

const binScript = fileURLToPath(new URL('./fixtures/plugins-driver.ts', import.meta.url))
const configPath = fileURLToPath(new URL(
  '../../../../examples/headless-agent/tests/fixtures/interaction/command-plugins/cordis.yml',
  import.meta.url,
))
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))
// tsx transforms the whole fixture tree per spawn: measured 42s cold on the
// dev Windows machine, so the process budget keeps a full 2x margin and the
// vitest deadline tracks it.
const PROCESS_TIMEOUT_MS = 90_000
const TEST_TIMEOUT_MS = PROCESS_TIMEOUT_MS + 15_000

const EXTENSION_IDS = ['screen-capture', 'tool-screen', 'browser', 'tool-browser'] as const
const EXTENSION_TOOLS = ['screen_capture', 'site_explorer'] as const

interface CommandStep {
  readonly type: 'command'
  readonly line: string
  readonly kind: string
  readonly text: string
}

interface RosterStep {
  readonly type: 'roster'
  readonly label: string
  readonly names: string[]
}

type DriverStep = CommandStep | RosterStep

interface PersistedEvent {
  readonly type: string
  readonly data?: Record<string, unknown>
}

/** Payload of one persisted event; every session event carries one. */
function payload(event: PersistedEvent): Record<string, unknown> {
  if (event.data === undefined) throw new Error(`persisted ${event.type} event has no payload`)
  return event.data
}

/** Text of one persisted session log, decoding every concatenated Zstandard frame. */
async function readPersistedLog(file: string): Promise<string> {
  const content = await readFile(file)
  if (!file.endsWith('.zstd')) return content.toString('utf8')
  const scan = scanZstdFrames(content)
  if (scan.tornStart !== undefined) throw new Error(`persisted session log has a torn Zstandard frame: ${file}`)
  const decoded: Buffer[] = []
  for (const frame of scan.frames) {
    decoded.push(await decompressZstdFrame(content.subarray(frame.start, frame.end)))
  }
  return Buffer.concat(decoded).toString('utf8')
}

/** Event lines for the single session log the fixture composition persists. */
async function persistedEvents(cwd: string): Promise<PersistedEvent[]> {
  const root = join(cwd, '.sessions')
  const files = await readdir(root, { recursive: true })
  const log = files.find(file => file.endsWith('.jsonl') || file.endsWith('.jsonl.zstd'))
  if (log === undefined) throw new Error('the fixture composition persisted no session log')
  const lines = (await readPersistedLog(join(root, log))).trimEnd().split('\n')
  return lines.slice(1).map(line => JSON.parse(line) as PersistedEvent)
}

describe('/plugins command through a real cordis.yml and headless process', () => {
  it('loads and unloads the jarvis extensions with their tools visible to the agent', async () => {
    let events: PersistedEvent[] = []
    const { stdout, stderr } = await runLoaderSmoke({
      label: 'command-plugins',
      tempDirPrefix: 'command-plugins-e2e-',
      binScript,
      libBinScript: binScript,
      configPath,
      binArgs: [configPath],
      tsconfigPath: repoTsconfig,
      processTimeoutMs: PROCESS_TIMEOUT_MS,
      inspect: async (cwd) => {
        events = await persistedEvents(cwd)
      },
    })
    expect(stderr).toBe('')

    const steps = stdout.trimEnd().split('\n').map(line => JSON.parse(line) as DriverStep)
    expect(steps.map(step => step.type)).toEqual([
      'command', 'command', 'roster', 'command', 'command', 'roster',
    ])
    const commandAt = (index: number): CommandStep => {
      const found = steps[index]
      if (found === undefined || found.type !== 'command') {
        throw new Error(`driver step ${index} is not a command record: ${JSON.stringify(found)}`)
      }
      return found
    }
    const rosterAt = (index: number): RosterStep => {
      const found = steps[index]
      if (found === undefined || found.type !== 'roster') {
        throw new Error(`driver step ${index} is not a roster record: ${JSON.stringify(found)}`)
      }
      return found
    }
    const beforeExt = commandAt(0)
    const load = commandAt(1)
    const afterLoadRoster = rosterAt(2)
    const afterExt = commandAt(3)
    const unload = commandAt(4)
    const afterUnloadRoster = rosterAt(5)

    // Extensions never load at boot: a clean open shows every sense parked.
    expect(beforeExt.kind).toBe('success')
    for (const id of EXTENSION_IDS) expect(beforeExt.text).toContain(`[ ] ${id}`)

    // The jarvis group mounts every extension in its own fiber and reports
    // each by name; loading means wanting, so the group tools re-enable.
    expect(load.kind).toBe('success')
    for (const id of EXTENSION_IDS) expect(load.text).toContain(`- ${id}: loaded.`)
    expect(load.text).toContain('Done. The agent can use the new tools from the next turn.')
    for (const tool of EXTENSION_TOOLS) expect(afterLoadRoster.names).toContain(tool)

    expect(afterExt.kind).toBe('success')
    for (const id of EXTENSION_IDS) expect(afterExt.text).toContain(`[x] ${id}`)

    // Unload disposes the mounted fibers; dependents go before their deps and
    // the contributed tools leave the agent-visible roster.
    expect(unload.kind).toBe('success')
    for (const id of EXTENSION_IDS) expect(unload.text).toContain(`- ${id}: unloaded.`)
    for (const tool of EXTENSION_TOOLS) expect(afterUnloadRoster.names).not.toContain(tool)

    // The command lifecycle is durable: each execution pairs command/run with
    // command/done in the session log, and the persisted args keep the raw
    // remainder after the command name, spaces included.
    const runs = events.filter(event => event.type === 'command/run')
    const dones = events.filter(event => event.type === 'command/done')
    expect(runs).toHaveLength(4)
    expect(dones).toHaveLength(4)
    expect(runs.map(event => payload(event)['args'])).toEqual([
      ' ext', ' load jarvis', ' ext', ' unload jarvis',
    ])
    expect(runs.every(event => payload(event)['name'] === 'plugins')).toBe(true)
    expect(dones.every(event => payload(event)['kind'] === 'success')).toBe(true)
    expect(dones.map(event => payload(event)['commandId']))
      .toEqual(runs.map(event => payload(event)['commandId']))
  }, TEST_TIMEOUT_MS)
})
