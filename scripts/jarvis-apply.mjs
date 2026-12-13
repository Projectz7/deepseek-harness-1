/**
 * Fast incremental apply for the jarvis-addons branch.
 *
 * After `git rebase upstream-base`, run `node scripts/jarvis-apply.mjs`.
 * It touches only the additive layer: the profile row, the add-on types and
 * bundles, and the web frontend. It never runs the full repository build.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const profile = join(homedir(), '.dsh', 'profiles', 'web', 'cordis.patch.yml')
const PACKAGES = [
  ['@deepseek-ai/dsh-client-ui-jarvis', 'bundle'],
  ['@deepseek-ai/dsh-jarvis-fabrica', 'bundle'],
  ['@deepseek-ai/dsh-jarvis-screen', 'bundle'],
  ['@deepseek-ai/dsh-jarvis-generation', 'bundle'],
  ['@deepseek-ai/dsh-jarvis-tool-screen', 'bundle'],
  ['@deepseek-ai/dsh-jarvis-browser', 'bundle'],
]

function step(label, command, args) {
  process.stdout.write(`[jarvis] ${label}\n`)
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) throw new Error(`${label} failed (${String(result.status ?? result.signal)})`)
}

// 1) Ensure the additive rows exist in the user profile only.
mkdirSync(join(homedir(), '.dsh', 'profiles', 'web'), { recursive: true })
let patch = existsSync(profile) ? (await import('node:fs')).readFileSync(profile, 'utf8') : ''
const rows = [
  ['ui-jarvis', '@deepseek-ai/dsh-client-ui-jarvis'],
  ['jarvis-fabrica', '@deepseek-ai/dsh-jarvis-fabrica'],
  ['jarvis-screen', '@deepseek-ai/dsh-jarvis-screen'],
  ['jarvis-generation', '@deepseek-ai/dsh-jarvis-generation'],
  ['jarvis-tool-screen', '@deepseek-ai/dsh-jarvis-tool-screen'],
  ['jarvis-browser', '@deepseek-ai/dsh-jarvis-browser'],
]
const missing = rows.filter(([id]) => !patch.includes(`id: ${id}`))
if (missing.length > 0) {
  patch = patch.trimEnd() + '\n\n# Additive Jarvis surfaces — user layer only.\n- insert:\n'
    + missing.map(([id, name]) => `    - id: ${id}\n      name: '${name}'\n`).join('')
  writeFileSync(profile, patch)
  process.stdout.write(`[jarvis] profile rows added: ${missing.map(r => r[0]).join(', ')}\n`)
}

// 2) Dependencies only when the lockfile disagrees with the workspace.
step('deps', 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline'])

// 3) Add-on host types and browser bundles; no full-repo tsc/tsdown pass.
step('host types', 'pnpm', ['exec', 'tsc', '-b', 'tsconfig.host.json'])
for (const [name, script] of PACKAGES) {
  const out = resolve(root, 'packages', name === '@deepseek-ai/dsh-client-ui-jarvis' ? 'client/ui-jarvis' : name.startsWith('@deepseek-ai/dsh-jarvis-') ? `host/${name.slice('@deepseek-ai/dsh-jarvis-'.length)}` : '', 'lib/client.js')
  if (existsSync(out)) rmSync(out, { force: true })
  step(`bundle ${name}`, 'pnpm', ['--filter', name, 'run', script])
}
step('web frontend', 'pnpm', ['--filter', '@deepseek-ai/dsh-web-frontend', 'run', 'build'])
step('build record', 'node', ['--import', 'tsx/esm', 'scripts/jarvis-record.mjs'])

process.stdout.write('[jarvis] apply complete — add-ons only, official bundles untouched.\n')
