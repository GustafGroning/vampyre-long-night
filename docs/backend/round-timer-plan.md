# Plan: rondens klocka och spelarens rondflöde (2026-12-13)

Mål: ett spel ska gå från rond till rond utan att GM eller Gustaf gör något, och spelarna ska se deadline och när kampanjen startat. Gaplistan: `docs/ui/site-flows-gap-list.md` (G-h, S-c, S-f, S-g). Glömt lösenord och SMTP ingår inte (Gustaf 2026-12-13). Kampanjskapande och inbjudningar görs i en annan tråd. Beslut RT1–RT8: `docs/decisions/round-timer.md`.

## Flöde

```
pg_cron (varje minut) ── net.http_post ──> edge function game {"op":"round_tick"}
                                              │
                              game_due_rounds(now)   (auto_resolve, öppen, deadline passerad eller alla låsta)
                                              │
                    för varje: advanceRound ─ game_close_round (atomisk)
                                              └ commitReviewed (= gm_approve: granskningen läggs på,
                                                 nästa rond öppnas med round_hours)
```

Spelarnas `status`-polling gör samma sak när deadline har passerat (RT5).

## Delar

| Del | Fil |
|---|---|
| Migration: `game_states.auto_resolve`, `round_hours`; `game_round_settings(_save)`, `game_due_rounds`, `game_user_rounds` | `supabase/migrations/20261213130000_round_timer.sql`, test `supabase/tests/round_timer.test.sql` |
| Cron-jobbet (körs en gång manuellt, inte migration) | `supabase/cron/round_tick.sql` |
| `round_tick`, `gm_round_settings`, `advanceRound` | `packages/server/src/roundTimer.ts` |
| `commitReviewed` (utbruten ur `gm_approve`) | `packages/server/src/gm.ts` |
| `campaigns` med `round`, `status` med `deadline`/`autoResolve`, `screen.window.autoResolve` | `packages/server/src/handle.ts`, `api.ts` |
| Rondraden, startsidans rad | `packages/web/src/round/` |
| Startsidans polling, kontosektionen | `packages/web/src/Root.tsx`, `src/account/ChangePassword.tsx` |
| GM:s inställningar | `packages/web/src/gm/RoundSettings.tsx` (i rondfliken) |
| Lokal server: tick var 30:e sekund, `/dev/password` | `packages/server/scripts/dev-server.ts` |

## Driftsättning (Gustaf)

1. Kör migrationen `20261213130000_round_timer.sql` i SQL Editor.
2. Bygg och driftsätt om funktionen `game` (`npm run build:function -w @vampyre/server`, sedan `supabase functions deploy game`).
3. Kör `supabase/cron/round_tick.sql` (kopian i projektfilerna `backend/pending/` har adress och nyckel ifyllda).
4. Kontrollera efter någon minut: `select status_code, content from net._http_response order by created desc limit 3;` ska ge 200 och `{"checked":0,...}`.
5. Testkampanj får `auto_resolve = false` av migrationen. Slå på i GM-vyn (Round settings) om den ska gå av sig själv.
