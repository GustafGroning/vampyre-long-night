# @vampyre/server

Spelservern: kör motorn bakom Supabase (edge function `game`). Plan: `docs/backend/server-plan.md` (lobbyn: `docs/backend/campaign-lobby-plan.md`), beslut P1–P37: `docs/decisions/server.md`.

```sh
npm test -w @vampyre/server            # logiken mot MemoryStore (+ Postgres om GAME_TEST_PG_URL är satt)
npm run typecheck -w @vampyre/server
npm run build:function -w @vampyre/server   # bundlar till supabase/functions/game/index.js
npm run dev:server -w @vampyre/server       # lokal server på :8787 med demokampanjen och en lobbykampanj
npm run gm -w @vampyre/server -- status <campaignId>   # GM-verktyg, se scripts/gm.ts
```

| Fil | Innehåll |
|---|---|
| `src/api.ts` | Operationerna och deras svar. Bara typer; webben importerar `@vampyre/server/api`. |
| `src/handle.ts` | Logiken: behörighet, `buildPlayerView`, `submitActions`, `resolveRound`. Ingen HTTP, ingen databas. |
| `src/chat.ts` | Chattarna (C1–C14): synlighet, dubblettregeln, "Ask the GM", ringklockan och kroken för combat-chattar (`openCombatChat`, `closeCombatChat`). |
| `src/campaigns.ts` | Kampanjer utan admin (P32–P37): GM-roll per kampanj (`gm_set_role`), inbjudningslänkar (`gm_invite*`, `invite_info`, `invite_join`), `gm_delete_lobby` och taket för nya kampanjer. |
| `src/gm.ts` | GM-vyns operationer (`gm_overview`, granskning `gm_close_round`/`gm_preview`/`gm_review_save`/`gm_approve`, `gm_rundown`, `gm_society`, `gm_schedule_debate`, `gm_kick`), beslut G1–G12 i `docs/decisions/gm.md`. |
| `src/roundTimer.ts` | Rondens klocka (RT1–RT8 i `docs/decisions/round-timer.md`): `round_tick` (pg_cron, ingen inloggning), `gm_round_settings`, `advanceRound`. |
| `src/store.ts` | `Store`-gränssnittet (en metod per atomisk operation). |
| `src/memoryStore.ts` | Store i minnet, samma semantik som SQL-funktionerna. Tester och dev-server. |
| `src/supabaseStore.ts` | Store mot Supabase: RPC via `fetch`, Auth admin-API. |
| `src/http.ts` | Request → Response, CORS, felformat. |
| `src/edge.ts` | Deno-ingången för edge-funktionen. |
| `scripts/gm.ts` | GM-verktyg på kommandoraden mot Supabase. |
| `scripts/dev-server.ts` | Lokal server (Node) med testkonton. |
