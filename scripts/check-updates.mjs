/**
 * Startup update check: fetch the remote and report how far the local branch
 * is from upstream. Never changes the working tree; `--apply` only fast-forwards
 * when there are no local commits, so a diverged branch always needs a human
 * decision. Designed to fail soft â€” a missing network must not block boot.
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
  console.log('[atualizaÃ§Ãµes] nÃ£o Ã© um repositÃ³rio git; pulando.')
  process.exit(0)
}

const fetch = git(['fetch', '--quiet', '--prune', 'origin'], FETCH_TIMEOUT_MS)
if (fetch.status !== 0) {
  console.log('[atualizaÃ§Ãµes] nÃ£o foi possÃ­vel consultar o GitHub (sem rede ou credencial); seguindo com a versÃ£o local.')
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
  console.log(`[atualizaÃ§Ãµes] branch ${branch} sem rastreamento remoto; nada para comparar.`)
  process.exit(0)
}

if (own?.behind === 0 && mainline === null) {
  console.log('[atualizaÃ§Ãµes] em dia com o GitHub.')
} else {
  if (own !== null && own.behind > 0) {
    console.log(`[atualizaÃ§Ãµes] GitHub tem ${own.behind} commit(s) novo(s) em ${upstream}.`)
  } else {
    console.log('[atualizaÃ§Ãµes] sem novidades na sua branch.')
  }
  if (mainline !== null && mainline.behind > 0) {
    console.log(`[atualizaÃ§Ãµes] a branch principal ${defaultBranch} estÃ¡ ${mainline.behind} commit(s) Ã  frente â€” exige migraÃ§Ã£o/manual.`)
  }
}
if (own !== null && own.ahead > 0) {
  console.log(`[atualizaÃ§Ãµes] vocÃª tem ${own.ahead} commit(s) local(is) ainda nÃ£o enviado(s) (git push origin ${branch}).`)
}

if (!APPLY) {
  console.log('[atualizaÃ§Ãµes] para trazer as novidades: node scripts/check-updates.mjs --apply')
  process.exit(0)
}

if (ahead > 0) {
  console.log('[atualizaÃ§Ãµes] histÃ³rico divergente: nÃ£o vou mesclar automaticamente. Decida entre merge e rebase.')
  process.exit(0)
}

const dirty = text(git(['status', '--porcelain'], 5000))
if (dirty !== '') {
  console.log('[atualizaÃ§Ãµes] hÃ¡ alteraÃ§Ãµes locais nÃ£o commitadas; nÃ£o vou mesclar.')
  process.exit(0)
}

const pull = git(['pull', '--ff-only', 'origin', branch], FETCH_TIMEOUT_MS)
if (pull.status !== 0) {
  console.log('[atualizaÃ§Ãµes] fast-forward nÃ£o foi possÃ­vel; mantendo a versÃ£o atual.')
} else {
  console.log('[atualizaÃ§Ãµes] atualizado por fast-forward.')
}
