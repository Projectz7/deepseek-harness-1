import http from 'node:http'
import { Readable } from 'node:stream'
import { readFileSync, writeFileSync, statSync, appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const PORT = 3082
const UPSTREAM = 'https://integrate.api.nvidia.com'
const HERE = dirname(fileURLToPath(import.meta.url))
const KEYS_FILE = 'C:\\Users\\Dell - SV\\Documents\\Default Project\\z-fora-do-github\\nim-rotator-keys.json'
const LOG_FILE = join(HERE, 'nim-rotator.log')
const STICKY_MS = 5 * 60 * 1000
// Timeout de headers: mata fetch pendado (o travamento de 300s do sintoma).
const HEADERS_TIMEOUT_MS = 30_000
// Timeout sem bytes no corpo (stream SSE vivo mas silencioso).
const BODY_IDLE_TIMEOUT_MS = 60_000
// Quarentena: chave morta por 1h, sobrecarregada por 5min, rede instÃƒÂ¡vel por 1min.
const QUARANTINE_MS = {
  auth: 60 * 60 * 1000,
  overload: 5 * 60 * 1000,
  network: 60 * 1000,
}
// Status que indicam chave/quota ruim -> quarentena + failover imediato.
const KEY_DEAD = new Set([401, 402, 403])
const KEY_OVERLOADED = new Set([429, 500, 502, 503, 504, 524, 529])
// Status por problema do MODELO (a chave estÃƒÂ¡ boa) -> sem failover, erro claro.
const MODEL_BAD = new Set([404, 410])

let pool = []
let activeIdx = 0
let stickyUntil = 0
let keysMtime = 0

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`
  console.log(line)
  try { appendFileSync(LOG_FILE, line + '\n') } catch {}
}

function loadKeys() {
  const raw = JSON.parse(readFileSync(KEYS_FILE, 'utf8'))
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('arquivo de chaves vazio ou invalido')
  const prev = new Map(pool.map((e) => [e.label, e]))
  pool = raw.map((e) => {
    const old = prev.get(e.label)
    return { label: String(e.label), key: String(e.key), quarantinedUntil: old ? old.quarantinedUntil : 0 }
  })
  if (activeIdx >= pool.length) activeIdx = 0
  keysMtime = statSync(KEYS_FILE).mtimeMs
  log(`chaves carregadas: ${pool.map((e) => e.label).join(', ')}`)
}

function reloadIfChanged() {
  try {
    if (statSync(KEYS_FILE).mtimeMs !== keysMtime) {
      const before = new Set(pool.map((e) => e.label))
      loadKeys()
      const after = new Set(pool.map((e) => e.label))
      const diff = [...after].filter((l) => !before.has(l)).concat([...before].filter((l) => !after.has(l)))
      log(`HOT-RELOAD de chaves aplicado${diff.length ? ` (mudanca: ${diff.join(', ')})` : ''}`)
    }
  } catch (err) {
    log(`falha ao recarregar chaves: ${err.message}`)
  }
}

function healthy(entry) {
  return entry.quarantinedUntil <= Date.now()
}

function pickNext() {
  for (let i = 1; i <= pool.length; i++) {
    const idx = (activeIdx + i) % pool.length
    if (healthy(pool[idx])) return idx
  }
  return pool.reduce((best, e, i) => (e.quarantinedUntil < pool[best].quarantinedUntil ? i : best), 0)
}

function currentEntry() {
  const now = Date.now()
  const active = pool[activeIdx]
  if (active && healthy(active) && stickyUntil > now) return active
  activeIdx = pickNext()
  stickyUntil = now + STICKY_MS
  return pool[activeIdx]
}

function breakSticky() {
  stickyUntil = 0
}

function quarantine(entry, ms, why) {
  entry.quarantinedUntil = Date.now() + ms
  breakSticky()
  const until = new Date(entry.quarantinedUntil).toISOString()
  log(`QUARENTENA ${entry.label} por ${Math.round(ms / 60000)}min ate ${until} (${why})`)
}

function drainBody(upstream) {
  try { upstream.body?.cancel() } catch {}
}

const HOP_HEADERS = ['connection', 'content-encoding', 'content-length', 'transfer-encoding', 'keep-alive']

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

// Fetch com timeout de headers; se nada chegar em HEADERS_TIMEOUT_MS, aborta.
function fetchWithTimeout(url, init) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error(`sem resposta do gateway em ${HEADERS_TIMEOUT_MS / 1000}s`)), HEADERS_TIMEOUT_MS)
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

// Encaminha o corpo do upstream ao cliente matando o pipe se o stream morrer sem bytes.
function pipeWithWatchdog(upstream, res, entry) {
  if (!upstream.body) { res.end(); return }
  const source = Readable.fromWeb(upstream.body)
  let gotBytes = false
  const idleTimer = setInterval(() => {
    if (!gotBytes && !source.readableFlowing) return
  }, 5000)
  const idleKiller = setTimeout(() => {
    if (!gotBytes) {
      log(`stream sem bytes em ${BODY_IDLE_TIMEOUT_MS / 1000}s via ${entry.label} - matando resposta`)
      try { source.destroy() } catch {}
      if (!res.headersSent) res.writeHead(504, { 'content-type': 'application/json' })
      try { res.end(JSON.stringify({ error: { message: 'nim-rotator: stream do gateway ficou sem resposta (timeout)' } })) } catch {}
    }
  }, BODY_IDLE_TIMEOUT_MS)
  source.on('data', () => {
    if (!gotBytes) {
      gotBytes = true
      clearTimeout(idleKiller)
    }
  })
  source.on('error', (err) => {
    clearTimeout(idleKiller)
    clearInterval(idleTimer)
    log(`stream quebrou via ${entry.label}: ${err.message}`)
    try { res.destroy() } catch {}
  })
  source.on('close', () => { clearTimeout(idleKiller); clearInterval(idleTimer) })
  source.pipe(res)
}

// Corpo JSON explicativo quando o upstream vem vazio - o cliente nunca ve "404 (no body)".
function explanatoryBody(status, model, entry) {
  if (MODEL_BAD.has(status)) {
    return JSON.stringify({
      error: {
        message: `nim-rotator: o modelo "${model || '?'}" nao esta disponivel no endpoint NVIDIA (status ${status}). Escolha outro modelo - trocar de chave nao resolve.`,
        type: 'model_unavailable',
        code: status === 410 ? 'model_gone' : 'model_not_found',
      },
    })
  }
  return JSON.stringify({ error: { message: `nim-rotator: gateway NVIDIA respondeu ${status} via ${entry.label}`, type: 'upstream_error' } })
}

const KEYS_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Chaves do Rotator NIM</title>
<style>body{font-family:system-ui,sans-serif;background:#111;color:#eee;max-width:720px;margin:40px auto;padding:0 16px}
h1{font-size:20px} p{color:#aaa;font-size:14px} textarea{width:100%;height:220px;background:#1c1c1c;color:#eee;border:1px solid #444;border-radius:8px;padding:10px;font-family:monospace;font-size:13px}
button{margin-top:12px;background:#4f7cff;color:#fff;border:0;border-radius:8px;padding:10px 22px;font-size:15px;cursor:pointer}
#msg{margin-top:10px;font-size:14px;min-height:20px} #status{margin-top:6px;font-size:13px;color:#8c8}</style></head><body>
<h1>Chaves do Rotator NIM</h1>
<p>Cole abaixo a lista de chaves em JSON (mesma forma do arquivo). Ao salvar, o rotator aplica na hora, sem reiniciar nada. A chave em uso dura 5 minutos ou ate falhar (quota/erro), aih troca sozinha.</p>
<textarea id="keys" spellcheck="false"></textarea><br>
<button onclick="salvar()">Salvar chaves</button>
<div id="msg"></div><div id="status"></div>
<script>
async function carregar(){
  const r = await fetch('/keys.json'); const j = await r.json();
  document.getElementById('keys').value = JSON.stringify(j, null, 2);
  document.getElementById('status').textContent = 'Chaves ativas: ' + j.map(e=>e.label).join(', ');
}
async function salvar(){
  const m = document.getElementById('msg');
  try {
    const arr = JSON.parse(document.getElementById('keys').value);
    if (!Array.isArray(arr) || !arr.length || arr.some(e=>!e.label || !String(e.key).startsWith('nvapi-'))) throw new Error('formato: [{"label":"nvidia-1","key":"nvapi-..."}]');
    const r = await fetch('/keys.json', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(arr) });
    if (!r.ok) throw new Error(await r.text());
    m.style.color = '#8c8'; m.textContent = 'Salvo e aplicado no ato. Nao precisa reiniciar nada.';
    carregar();
  } catch(e){ m.style.color = '#f88'; m.textContent = 'Erro: ' + e.message; }
}
carregar();
</script></body></html>`

try { loadKeys() } catch (err) {
  log(`ERRO FATAL ao carregar ${KEYS_FILE}: ${err.message}`)
  process.exit(1)
}

const server = http.createServer(async (req, res) => {
  if (req.url === '/health') {
    const now = Date.now()
    const status = pool.map((e, i) => `${e.label}${i === activeIdx ? '*' : ''}:${e.quarantinedUntil > now ? 'quarentena' : 'ativa'}`).join(' ')
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(`nim-rotator ok | ${status}`)
    return
  }

  if (req.url === '/keys') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(KEYS_PAGE)
    return
  }

  if (req.url === '/keys.json') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(
        pool.map((e) => ({ label: e.label, key: e.key })), null, 2))
      return
    }
    if (req.method === 'POST') {
      const body = (await readBody(req)).toString('utf8')
      try {
        const arr = JSON.parse(body)
        if (!Array.isArray(arr) || arr.length === 0 || arr.some((e) => !e || !String(e.label) || !String(e.key || '').startsWith('nvapi-'))) {
          res.writeHead(400).end('formato invalido: [{"label":"nvidia-1","key":"nvapi-..."}]')
          return
        }
        writeFileSync(KEYS_FILE, JSON.stringify(arr, null, 2) + '\n')
        reloadIfChanged()
        if (statSync(KEYS_FILE).mtimeMs === keysMtime) log('chaves atualizadas pelo painel web')
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      } catch (err) {
        res.writeHead(400).end('JSON invalido: ' + err.message)
      }
      return
    }
  }

  reloadIfChanged()
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = Buffer.concat(chunks)

  let model = ''
  try { model = String(JSON.parse(body.toString('utf8')).model || '') } catch {}
  const modelNote = model ? ` [${model.slice(0, 80)}]` : ''

  for (let attempt = 0; attempt < pool.length; attempt++) {
    const entry = currentEntry()
    try {
      const upstream = await fetchWithTimeout(UPSTREAM + req.url, {
        method: req.method,
        headers: {
          'content-type': req.headers['content-type'] || 'application/json',
          accept: req.headers.accept || '*/*',
          authorization: `Bearer ${entry.key}`,
        },
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      })

      if (KEY_DEAD.has(upstream.status)) {
        drainBody(upstream)
        log(`${req.method} ${req.url}${modelNote} -> ${upstream.status} na chave ${entry.label} (chave morta)`)
        quarantine(entry, QUARANTINE_MS.auth, `status ${upstream.status}`)
        continue
      }
      if (KEY_OVERLOADED.has(upstream.status)) {
        drainBody(upstream)
        const retryAfter = Number(upstream.headers.get('retry-after')) || 0
        const ms = upstream.status === 429
          ? Math.max(retryAfter * 1000, QUARANTINE_MS.overload)
          : QUARANTINE_MS.overload
        log(`${req.method} ${req.url}${modelNote} -> ${upstream.status} na chave ${entry.label} (sobrecarga, failover)`)
        quarantine(entry, ms, `status ${upstream.status}`)
        continue
      }
      // 404/410: problema do modelo, nao da chave - devolve erro claro sem queimar as outras chaves.
      if (MODEL_BAD.has(upstream.status)) {
        const raw = upstream.body ? await upstream.text().catch(() => '') : ''
        const detail = raw.trim().slice(0, 300)
        log(`${req.method} ${req.url}${modelNote} -> ${upstream.status} (modelo indisponivel) via ${entry.label}${detail ? ` :: ${detail}` : ''}`)
        res.writeHead(upstream.status, { 'content-type': 'application/json; charset=utf-8' })
        res.end(raw.trim() ? raw : explanatoryBody(upstream.status, model, entry))
        return
      }

      res.writeHead(upstream.status, {
        ...Object.fromEntries([...upstream.headers].filter(([h]) => !HOP_HEADERS.includes(h.toLowerCase()))),
        'x-rotator-key': entry.label,
        'x-rotator-attempt': String(attempt),
      })
      pipeWithWatchdog(upstream, res, entry)

      const stickyNote = attempt === 0 ? '' : ` (failover apos ${attempt} chave(s))`
      log(`${req.method} ${req.url}${modelNote} -> ${upstream.status} via ${entry.label}${stickyNote}`)
      return
    } catch (err) {
      // Timeout de headers e falha de rede nao sao culpa da chave (mesmo upstream
      // para todas): so status comprovam culpa. Avanca sem prender nada.
      log(`rede/gateway falhou via ${entry.label}: ${err.message}${modelNote} (sem quarentena)`)
      continue
    }
  }

  log(`${req.method} ${req.url}${modelNote} -> 503 TODAS as chaves em quarentena`)
  res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({
    error: {
      message: 'nim-rotator: todas as chaves do pool estao em quarentena (credito esgotado ou gateway fora). Recarregue chaves em http://127.0.0.1:3082/keys',
      type: 'all_keys_quarantined',
    },
  }))
})

server.listen(PORT, '127.0.0.1', () => {
  log(`nim-rotator v3 no ar em http://127.0.0.1:${PORT} - ${pool.length} chaves, sticky 5min, headers 30s, idle 60s, painel em /keys`)
})
