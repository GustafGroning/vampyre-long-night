# Supabase: spelservern

Plan och beslut: `docs/backend/server-plan.md`, `docs/decisions/server.md`. Projektets tidigare läge: `docs/backend/supabase-current-setup.md`.

| Fil | Innehåll |
|---|---|
| `migrations/20261121170000_game_server.sql` | Speltabellerna, RPC-funktionerna, `campaign_members.player_id`, ny INSERT-policy på `campaign_members`. Bygger på de åtta migrationerna från juni 2026 som finns i projektet men inte som filer här. |
| `migrations/20261126050000_character_backlogs.sql` | Spelarens vampyrer utan kampanj (`character_backlogs`, `game_backlog_get`, `game_backlog_save`), P16. |
| `migrations/20261202100000_campaign_lobbies.sql` | Kampanjens lobby (`game_lobbies`, `game_create_lobby`, `game_lobby_get`, `game_lobby_save`, `game_start_campaign`, `game_campaign_members`) och `stage` i `game_user_campaigns`, P21–P22. |
| `migrations/20261202150000_game_chat.sql` | In-game chattar (`game_chat_channels`, `game_chat_messages`, `game_chat_reads`, `game_chat_*`-RPC:er), `playerId` i `game_campaign_members`, och policyn på `realtime.messages` som låter en inloggad bara lyssna på `inbox:<sitt user-id>` (C1–C14 i `docs/decisions/chat.md`). |
| `migrations/20261213130000_round_timer.sql` | Rondens klocka: `game_states.auto_resolve`/`round_hours`, `game_round_settings(_save)`, `game_due_rounds`, `game_user_rounds` (RT1–RT8 i `docs/decisions/round-timer.md`). |
| `cron/round_tick.sql` | Schemalägger `round_tick` med pg_cron + pg_net varje minut. **Körs en gång manuellt**, inte en migration (RT1, RT4). |
| `functions/game/index.js` | Edge function `game`. **Genererad**, inte incheckad: `npm run build:function -w @vampyre/server`. |
| `config.toml` | Pekar ut bundlen som funktionens entrypoint. |
| `tests/` | Testar migrationen mot en lokal Postgres med en stub av Supabase-schemat. |

## Testa lokalt

```sh
bash supabase/tests/run.sh                 # kräver Postgres 16-binärer (initdb, pg_ctl) och att man inte är root
```

`packages/server/test/supabaseStore.pg.test.ts` kör hela serverflödet mot samma databas genom en PostgREST-shim. Starta en Postgres med stubben och migrationerna och sätt `GAME_TEST_PG_URL=postgres://…`; annars hoppas testet över.

## Driftsätta

1. Migrationerna i ordning: `supabase db push`, Supabase-connectorn (`apply_migration`) eller SQL Editor.
2. Funktionen: `npm run build:function -w @vampyre/server`, sedan `supabase functions deploy game` (läser `config.toml`). `verify_jwt` ska vara på.
3. Plattformsadmin behövs bara för GM-skriptets `create-user` (P33); kampanjer skapas av vem som helst i webben (P32). Admin: skapa användaren i dashboarden (Authentication → Users → Add user, med "Auto Confirm") och kör
   `insert into public.user_roles (user_id, role) select id, 'platform_admin' from auth.users where email = '<din e-post>';`
4. Resten med GM-skriptet (`packages/server/scripts/gm.ts`): `create-user`, `create-demo`, `assign`, `status`, `resolve`. En kampanj där spelarna väljer egna vampyrer: `create-lobby`, `assign-title` per spelare, `lobby`, `start` (P21–P26).
5. Självregistrering (P20): Authentication → Sign In / Providers → Email: "Allow new users to sign up" på och "Confirm email" av.
6. Chattarnas ringklocka (C8): Realtime → Settings → "Allow public access" av, så att bara privata kanaler (med policyn) finns. Utan Realtime fungerar chatten ändå, med polling.
7. Rondens klocka (RT1): kör `cron/round_tick.sql` i SQL Editor med projektets URL och anon-nyckel ifyllda. Kontroll: `select status_code, content from net._http_response order by created desc limit 3;`.
8. Webben: `VITE_SUPABASE_URL` och `VITE_SUPABASE_ANON_KEY` (publishable key) i `packages/web/.env.local`. Committa aldrig `.env`.
