# Agentes — PR Flow

Guia rápido para trabalhar neste repositório. Vocabulário de domínio (notebook day, briefing): **[CONTEXT.md](CONTEXT.md)**.

## Antes de mudar UI

1. **[docs/shadcn-for-agents.md](docs/shadcn-for-agents.md)** — usar **preferencialmente** componentes shadcn (`@/components/ui/*`); quando adicionar UI nova, começar por aqui.
2. **[docs/design-system.md](docs/design-system.md)** — chrome flat estilo Herdr (near-black, inset shell), acento ember só em ação/marca, `Surface`, pt-BR, e o que não misturar com cores de status de PR.

## Antes de validar dados (API, env, JSON externo)

1. **[docs/zod-validation.md](docs/zod-validation.md)** — usar **Zod** para query params, body JSON, respostas de terceiros e cache; ver quando é opcional e como nomear arquivos (vs. `schema.ts` do Drizzle).

Implementação dos tokens: `app/globals.css` (`.dark`).

## Antes de rodar testes, lint ou typecheck

1. **[docs/testing.md](docs/testing.md)** — rodar testes **só** via `npm test -- <arquivo>` / `npm run test:related -- <arquivos>` (nunca `npx vitest`: falta a flag `--experimental-sqlite` e os testes de banco quebram). Antes de entregar: `npm run check`.
2. O `git commit` passa pelo pre-commit (husky + lint-staged: ESLint nos staged, `tsc` no projeto, testes relacionados). Não use `--no-verify`; se falhar, corrija e faça um commit novo.

## Stack

- Next.js (App Router), React, TypeScript
- Tailwind v4 + shadcn/ui (`components/ui/`)
- SQLite + Drizzle (Journal, Dashboard/briefing, cache Jira). Arquivo em `data/pr-flow.sqlite` (`DATABASE_URL=file:./data/pr-flow.sqlite`)
- PRs via GitHub CLI / `GH_TOKEN`

## Rotas principais

| Rota | Módulo |
|------|--------|
| `/dashboard` | Hub + férias + eventos do dia (iCal Google) + deck de atalhos + streak do journal + briefing (IA, horária) |
| `/prs` | Minhas pull requests (monitor completo). As telas de PR não fazem polling rápido: `/api/prs/events` (SSE) avisa qual dataset mudou no cache (`modules/prs/lib/pr-dataset-events.ts`, chamado por quem grava) e a store do cliente faz o GET condicional; fica um poll de segurança de 60 s |
| `/prs/decisoes?repo=&pr=&ids=D1,D2` | Atalho (aberto pelo botão Decidir/Fazer da DM do cuidar-prs) para montar e postar no PR `jusfy/<repo>` o comentário: decisão (`**Vou fazer:** …` + marcador `<!-- pr-flow:decisao D1 aceito -->`), ação manual ("Já fiz" no lugar de "Aceitar") ou espera (só leitura, sem botão). À mão ainda valem `aceito D1`, `recuso D2`, `feito D3` e `D4: texto`. Item já comentado por você (e ainda não lido pela rotina) ou já fechado no estado do cuidar-prs aparece travado e o POST recusa com 409; os itens vêm do estado do `pr-care` (do `estado.json` da skill antiga enquanto a rotina não rodou aqui); POST em `/api/prs/decisions`, módulo `modules/pr-decisions/`. Layout: cabeçalho com título e review do PR (cache do monitor) e sha da rotina, cards com título, severidade, quem pediu, histórico, passos e resposta sugerida, botão "Copiar prompt para IA" (monta em `pr-decisions-handoff.ts` um prompt para um agente com acesso; ganha destaque quando o item traz `acesso_externo`, ex.: conferir algo em prd) (campos opcionais do item do pr-care, que o agente preenche) e painel lateral com progresso, "marcar tudo" e o comentário |
| `/prs/cuidar` | Rotina "Cuidar dos PRs" (antiga skill `cuidar-prs`): liga/desliga, intervalo, agente e modelo por PR, rodada avulsa e log das rodadas. Módulo `modules/pr-care/`, cron `cron:pr-care`, APIs em `/api/prs/care/{config,run,rounds,cards,jira-comment}`; `POST /api/prs/care/cards` é chamado pelo agente por PR para abrir o card do Jira que uma decisão aceita pediu (um por decisão) e avisa o dono por DM; `POST /api/prs/care/jira-comment` comenta no card do próprio PR o que uma decisão aceita pediu registrar |
| `/prs/reviews` | PRs em que sou revisor + Revisor IA (agente local revisa a fila filtrada e reage ✅/💬 no anúncio do canal) |
| `/processes` | Diagrama de sequência simplificado de cada rotina (Revisor IA, Cuidar dos PRs, decisões, syncs, lembretes, briefing); dados estáticos em `modules/process-map/lib/process-flows.ts`, atualizar quando um fluxo mudar |
| `/journal` | Notas markdown por dia |
| `/jira` | Tickets Jira atribuídos ao usuário |
| `/whiteboard` | Quadro (tldraw) salvo no SQLite (`whiteboard_records`); a aba sincroniza por `/api/whiteboard*` (SSE) e agentes editam pelo MCP (`*_whiteboard_*`); preset de cores em `modules/whiteboard/` |
| `/kanban` | Board singleton de colunas/cards (SQLite); UI + SSE em `/api/kanban*`; agentes editam pelo MCP (`*_kanban_*`); módulo `modules/kanban/` |
| `/settings/*` | Configurações em abas: `alerts`, `crons` (forçar execução com confirmação manual), `repositories`, `local-docker` |
| `/api/mcp` | Servidor MCP (PRs + Slack + DM ao dono + quadro + kanban) — ferramentas em `modules/mcp/lib/tools/` |

Redirect `/` → `/dashboard`.

Rodapé do sidebar: **Configurações** → abas Alertas, Crons, Repositórios, Ambiente local (`modules/settings/`; `/devtools/*` antigos redirecionam). Stack Jusfy local: `LOCAL_DOCKER_ROOT` + `JUSFY_ROOT` no `.env`; o app executa `docker compose` no host (requer CLI Docker acessível ao processo Node).

## Comandos

```bash
npm run dev           # http://localhost:3847 (host)
npm run docker:dev    # mesmo app no Docker com hot reload (sem rebuild)
npm run docker:up     # imagem de produção; ./data com UID do host
npm test                          # suíte inteira (~1 min); um arquivo: npm test -- tests/x.test.ts
npm run test:related -- <arquivos> # só testes afetados pelos arquivos
npm run lint                      # ESLint (eslint.config.mjs)
npm run typecheck                 # tsc --noEmit
npm run check                     # lint + typecheck + testes
npm run build
```

Ver `README.md` para `GH_TOKEN`, `GEMINI_API_KEY`, `JIRA_EMAIL`, `JIRA_TOKEN` e `GOOGLE_CALENDAR_ICAL_URL` (feed iCal secreto). Repositórios GitHub monitorados: cadastro em **Configurações → Repositórios** (tabela `monitored_repositories`); na primeira execução importa `MONITORED_REPOSITORIES` do `.env` se o banco estiver vazio. Crons: `modules/cron-scheduling/` (`startAllCrons` em `instrumentation.ts`). Jira sync 10 min (`DISABLE_JIRA_SYNC_CRON=1`). Briefing horário (`DISABLE_DASHBOARD_BRIEFING_CRON=1`). Cuidar dos PRs: `cron:pr-care` a cada minuto, rodada no intervalo configurado em `/prs/cuidar`, contado do fim da anterior (`DISABLE_PR_CARE_CRON=1`); módulo `modules/pr-care/`. Revisor IA: `cron:pr-ai-review` a cada minuto, ciclo no intervalo configurado em `/prs/reviews` (`DISABLE_PR_AI_REVIEW_CRON=1`); módulo `modules/pr-ai-review/`.

## Convenções de código

- **Idioma:** código (identificadores, rotas, módulos, comentários, descrições de teste) em **inglês**; **pt-BR** só em UI e mensagens ao usuário. Copy pt-BR centralizado em `modules/messages/pt-BR.ts`. Prompts LLM permanecem pt-BR (saída do produto). Ver também `docs/design-system.md`.
- UI nova fora do módulo PRs: `Surface` + shadcn; não criar terceiro estilo de card. Ver `docs/shadcn-for-agents.md`.
- Dados não confiáveis (request, env, APIs externas, `sessionStorage`): validar com **Zod** quando possível. Ver `docs/zod-validation.md`.
- Não commitar `.env`.
- Testes: Vitest em `tests/`; atualizar se mudar labels pt-BR ou `aria-label`. Como rodar e escrever: `docs/testing.md`.

## tlc-spec-lean

mutations: 3
