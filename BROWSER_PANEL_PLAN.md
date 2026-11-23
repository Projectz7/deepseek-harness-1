# Plano de execução — Painel de Browser na Conversa (item 3 do Jarvis)

Objetivo: ativar o `ui-browser-tab` dentro da conversa, com o `browser` service exposto ao cliente via RPC, seguindo o contrato OpenCode (permissão por operação, conteúdo não-confiável, tab IDs explícitos).

## Checkpoint de segurança

Antes de cada etapa: `git rev-parse HEAD` → salvar hash. Se algo falhar no app: `git reset --hard <hash>` (só arquivos desta etapa). Nunca reverter commits anteriores.

## Etapas

- [x] Etapa 1 — RPC host `browser.*`: adicionar ao `RpcMethodMap` (`packages/host/apiproxy/src/api/rpc-map.ts`), schemas (`browser.schema.ts`), implementação (`browser.ts`), expor no `Api` (`api/index.ts`) e no handler HTTP (`fetch/handler.ts`). Métodos: `browser.getTab`, `browser.attachViaCdp`, `browser.detach`.
  - Teste: `pnpm run typecheck` + suite do apiproxy. ✅ typecheck 0, apiproxy 416/416 — commit `f7dff93b05`.
  - Reversão: `git reset --hard <hash anterior>`.

- [ ] Etapa 2 — Provider cliente `browser`: criar `packages/client/runtime/src/client/browser/provider.ts` expondo uma `HostObservable<BrowserTabHandle|null>` ligada ao RPC (getTab via polling ou event). Registrar no runtime do cliente.
  - Teste: typecheck + suite do runtime client.
  - Reversão: `git reset --hard <hash>`.

- [x] Etapa 3 — Ativar `ui-browser-tab`: mudar `inject` do client half para o provider cliente; registrar como row opt-in no `cordis.patch.yml` (não boot row — usar `/plugins load`); testar que o boot não quebra.
  - Teste: `verify-cordis-config` 136 + `test:gui` (só pré-existentes) + full build green + web boot smoke green — commit `4baadee3bf`.
  - Reversão: `git reset --hard <hash>`.

- [x] Etapa 4 — Wiring de links do chat: links `http(s)` na mensagem abrem aba no painel (padrão OpenCode: `tabs.open` com permissão, `focus: false` para abas do agente).
  - Teste: suite do ui-conversation + snapshot replay.
  - Reversão: `git reset --hard <hash>`.

- [x] Etapa 5 — Validação final: `pnpm run build` completo, `test:web` replay, commit.

## Regras

- Cada etapa modifica no máximo os arquivos listados.
- Nenhuma etapa mexe no boot sem teste de boot verde.
- Se o app apresentar erro, reverto para o último commit funcional antes de avançar.
