/**
 * Startup update check: fetch the remote and report how far the local branch
 * is from upstream. Never changes the working tree; `--apply` only fast-forwards
 * when there are no local commits, so a diverged branch always needs a human
 * decision. Designed to fail soft — a missing network must not block boot.
 */
import { spawnSync } from 'node:child_process'

const APPLY = process.argv.includes('--apply')
const FETCH_TIMEOUT_MS = 20_000

function git(args, timeout) {
  return spawnSync('git', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  })
}

function text(result) {
  return result.status === 0 ? (result.stdout ?? '').trim() : ''
}

const inside = git(['rev-parse', '--is-inside-work-tree'], 5000)
if (text(inside) !== 'true') {
  console.log('[atualizações] não é um repositório git; pulando.')
  process.exit(0)
}

const fetch = git(['fetch', '--quiet', '--prune', 'origin'], FETCH_TIMEOUT_MS)
if (fetch.status !== 0) {
  console.log('[atualizações] não foi possível consultar o GitHub (sem rede ou credencial); seguindo com a versão local.')
  process.exit(0)
}

const branch = text(git(['rev-parse', '--abbrev-ref', 'HEAD'], 5000))
const upstream = text(git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], 5000))
const defaultBranch = text(git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], 5000))

function countsAgainst(ref) {
  const counts = text(git(['rev-list', '--left-right', '--count', `${ref}...HEAD`], 5000)).split(/\s+/)
  return { behind: Number(counts[0] ?? 0), ahead: Number(counts[1] ?? 0) }
}

const own = upstream === '' ? null : countsAgainst(upstream)
const mainline = defaultBranch === '' || defaultBranch === upstream ? null : countsAgainst(defaultBranch)

if (own === null && mainline === null) {
  console.log(`[atualizações] branch ${branch} sem rastreamento remoto; nada para comparar.`)
  process.exit(0)
}

if (own?.behind === 0 && mainline === null) {
  console.log('[atualizações] em dia com o GitHub.')
} else {
  if (own !== null && own.behind > 0) {
    console.log(`[atualizações] GitHub tem ${own.behind} commit(s) novo(s) em ${upstream}.`)
  } else {
    console.log('[atualizações] sem novidades na sua branch.')
  }
  if (mainline !== null && mainline.behind > 0) {
    console.log(`[atualizações] a branch principal ${defaultBranch} está ${mainline.behind} commit(s) à frente — exige migração/manual.`)
  }
}
if (own !== null && own.ahead > 0) {
  console.log(`[atualizações] você tem ${own.ahead} commit(s) local(is) ainda não enviado(s) (git push origin ${branch}).`)
}

if (!APPLY) {
  console.log('[atualizações] para trazer as novidades: node scripts/check-updates.mjs --apply')
  process.exit(0)
}

if (ahead > 0) {
  console.log('[atualizações] histórico divergente: não vou mesclar automaticamente. Decida entre merge e rebase.')
  process.exit(0)
}

const dirty = text(git(['status', '--porcelain'], 5000))
if (dirty !== '') {
  console.log('[atualizações] há alterações locais não commitadas; não vou mesclar.')
  process.exit(0)
}

const pull = git(['pull', '--ff-only', 'origin', branch], FETCH_TIMEOUT_MS)
if (pull.status !== 0) {
  console.log('[atualizações] fast-forward não foi possível; mantendo a versão atual.')
} else {
  console.log('[atualizações] atualizado por fast-forward.')
}
