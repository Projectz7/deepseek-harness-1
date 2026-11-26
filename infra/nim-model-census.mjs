// Censo automatico de modelos NIM: roda no boot do Hermes (antes do `dsh web`),
// testa os candidatos ao vivo via o rotator local e reescreve o bloco de modelos
// do settings.yaml entre os marcadores NIM-MODELS-BEGIN/END. Se o modelo do
// agent-default-model ou do subagent-executor morreu, resgata para um vivo
// (light para conversa, heavy para trabalho pesado).
// Lista de candidatos: nim-model-candidates.json (editavel, sem codigo).

import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const CANDIDATES_FILE = join(HERE, 'nim-model-candidates.json')
const LOG_FILE = join(HERE, 'nim-model-census.log')
const SETTINGS_FILE = join(process.env.USERPROFILE ?? '', '.dsh', 'settings.yaml')
const ROTATOR = 'http://127.0.0.1:3082'
// Generoso de proposito: modelos vision/550b podem passar de 25s a frio;
// um falso negativo aqui remove um modelo saudavel do Hermes.
const TEST_TIMEOUT_MS = 60_000
const BEGIN = '# <<<NIM-MODELS-BEGIN>>> (gerado pelo nim-model-census.mjs - nao editar entre os marcadores)'
const END = '# <<<NIM-MODELS-END>>>'

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(line)
  try { appendFileSync(LOG_FILE, line + '\n') } catch {}
}

async function testModel(id) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS)
  const started = Date.now()
  try {
    const res = await fetch(`${ROTATOR}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: id, messages: [{ role: 'user', content: 'diga ok' }], max_tokens: 8 }),
      signal: controller.signal,
    })
    if (res.ok) return { id, alive: true, code: res.status, ms: Date.now() - started }
    const detail = await res.text().catch(() => '')
    return { id, alive: false, code: res.status, ms: Date.now() - started, detail: detail.slice(0, 200) }
  } catch (err) {
    return { id, alive: false, code: 0, ms: Date.now() - started, detail: String(err?.message ?? err).slice(0, 200) }
  } finally {
    clearTimeout(timer)
  }
}

function yamlBlock(entries) {
  return entries.map((e) => [
    `        - id: ${e.id}`,
    `          name: ${e.name}`,
    '          contextWindow: 131072',
    `          maxTokens: ${e.maxTokens}`,
  ].join('\n')).join('\n')
}

// Duas tentativas: cold start do NIM as vezes estoura a primeira.
async function testModelWithRetry(id) {
  const first = await testModel(id)
  if (first.alive) return first
  await new Promise((r) => setTimeout(r, 3_000))
  const second = await testModel(id)
  return second.alive ? second : first
}

const candidates = JSON.parse(readFileSync(CANDIDATES_FILE, 'utf8'))
if (!Array.isArray(candidates) || candidates.length === 0) throw new Error('lista de candidatos vazia')

// Espera o rotator acordar (o bat o sobe pouco antes; 10 tentativas x 2s).
let rotatorUp = false
for (let i = 0; i < 10; i++) {
  try {
    const res = await fetch(`${ROTATOR}/health`, { signal: AbortSignal.timeout(3_000) })
    if (res.ok) { rotatorUp = true; break }
  } catch {}
  await new Promise((r) => setTimeout(r, 2_000))
}
if (!rotatorUp) throw new Error('rotator nao respondeu a health em 20s')

const results = await Promise.allSettled(candidates.map((c) => testModelWithRetry(c.id)))
const alive = []
for (let i = 0; i < candidates.length; i++) {
  const c = candidates[i]
  const r = results[i]
  if (r.status === 'fulfilled' && r.value.alive) {
    alive.push(c)
    log(`VIVO   ${c.id} (${r.value.ms}ms)`)
  } else {
    const v = r.status === 'fulfilled' ? r.value : { code: 0, detail: String(r.reason).slice(0, 200) }
    log(`MORTO  ${c.id} (HTTP ${v.code}) ${v.detail ?? ''}`)
  }
}
if (alive.length === 0) throw new Error('nenhum candidato vivo - settings mantido sem alteracao')

const settings = readFileSync(SETTINGS_FILE, 'utf8')
const block = `${BEGIN}\n${yamlBlock(alive)}\n${END}`
let next
if (settings.includes(BEGIN) && settings.includes(END)) {
  const start = settings.indexOf(BEGIN)
  const end = settings.indexOf(END) + END.length
  next = settings.slice(0, start) + block + settings.slice(end)
} else {
  // Primeira execucao: insere os marcadores logo apos "models:" do provider nvidia.
  const anchor = '      models:\n'
  const at = settings.indexOf(anchor)
  if (at === -1) throw new Error('bloco models: nao encontrado no settings.yaml')
  next = settings.slice(0, at + anchor.length) + block + '\n' + settings.slice(at + anchor.length)
}

// Resgate dos cerebros: default -> light vivo; subagent -> heavy vivo.
const pick = (role) => alive.find((c) => c.role === role) ?? alive[0]
const rescue = (text, key) => {
  const re = new RegExp(`(${key}:[\\s\\S]{0,200}?model: )([^\\s"']+)`, 'm')
  const m = text.match(re)
  if (!m) return text
  const current = m[2]
  if (alive.some((c) => c.id === current)) return text
  const replacement = key === 'subagent-executor' ? pick('heavy') : pick('light')
  log(`RESGATE ${key}: ${current} (morto) -> ${replacement.id}`)
  return text.replace(re, `$1${replacement.id}`)
}
next = rescue(next, 'agent-default-model')
next = rescue(next, 'subagent-executor')

writeFileSync(SETTINGS_FILE, next)
log(`settings.yaml atualizado: ${alive.length} modelo(s) vivo(s) no bloco entre marcadores`)
console.log('=== CENSO OK ===')
