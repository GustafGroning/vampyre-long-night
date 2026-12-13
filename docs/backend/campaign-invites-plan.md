# Kampanjer utan admin och inbjudningslänkar (2026-12-13)

Gustafs beslut 2026-12-13: ingen SMTP/mejlserver nu, allt ska fungera utan mejl ("Glömt lösenord" ignoreras). Alla spelare ska kunna skapa kampanjer; GM är en roll per kampanj, inte på kontonivå. Gaplistan: `docs/ui/site-flows-gap-list.md` (G-a, G-b, G-f, G-g, S-e). Beslut P32–P37 i `docs/decisions/server.md`.

## Research (läget före)

- `gm_create_lobby` och `gm_create_campaign` krävde plattformsadmin (`user_roles`, `has_role`). Webben hade ingen "New campaign"; CLI `create-lobby`.
- GM-rollen fanns redan per kampanj (`campaign_members.role`), och alla GM-operationer kontrollerade bara den (`requireGm`). Flera GM per kampanj fungerade, men att lägga till en krävde SQL.
- `gm_add_player` kräver att kontot finns. Det fanns ingen väg in för spelaren själv.
- Självregistrering fungerar utan mejl (P20); `signUp` ger en session direkt när "Confirm email" är av.
- Supabase-projektet har en gammal tabell `public.invites` (per e-post, status, expires_at) som inte används. Den rörs inte; länkarna får en egen tabell enligt P11-mönstret.

## Plan (byggd)

1. **Alla skapar kampanjer (P32).** `gm_create_lobby` och `gm_create_campaign` kräver bara inloggning. Skaparen blir GM (som förut, i `game_create_lobby`). Tak: högst 10 kampanjer i lobbyläge där man är GM. Namn högst 80 tecken. Webben: "New campaign" på startsidan (namn, max spelare) öppnar uppsättningen direkt.
2. **Plattformsadmin behövs bara för `admin_create_user`** (CLI). Inget i spelet hänger på `user_roles` längre (P33).
3. **GM-roll per kampanj i webben (P34).** `gm_set_role { userId, role }`: en GM gör en medlem till GM eller tar bort rollen. Kampanjen har alltid minst en GM. Spelar-id och titel ligger kvar (en GM kan spela). Efter start kan en GM utan vampyr inte bli spelare. Uppsättningen: "Make GM" och "Remove" (gm_kick) per spelarrad, och en lista "Game masters" med "Remove as GM".
4. **Inbjudningslänk (P35).** En token per kampanj i `game_campaign_invites` (128 slumpbitar, unik). `gm_invite` (visa), `gm_invite_reset` (ny, gamla slutar gälla; bara före start), `gm_invite_revoke`. Webben: "Invite players" i uppsättningen med Copy link / New link / Turn off link. Adressen är `<sidan>?invite=<token>`.
5. **Gå med (P36).** `invite_info` visar kampanjens namn och om man kan gå med; `invite_join` gör en inloggad till spelare (utan titel) i lobbyn. Nekas efter start och när antalet spelare nått `maxPlayers` (GM räknas inte). Samma 404 för okänd, återkallad och felformad token. Webben sparar `?invite=` i localStorage vid sidladdning och tar bort det ur adressen; inloggningen säger att man är inbjuden; efter inloggning eller nytt konto visar startsidan "Join <kampanj>".
6. **Ta bort en kampanj som inte startat (P37).** `gm_delete_lobby`, så att taket i P32 inte låser fast någon och felskapade kampanjer kan städas. Två klick i webben.

## Migration

`supabase/migrations/20261213120000_campaign_invites.sql` (additiv): tabellen `game_campaign_invites`, `game_invite_get/set/lookup`, `game_delete_lobby`. Bara service_role (P11). SQL-test: `supabase/tests/campaign_invites.test.sql`. Gustaf kör den och driftsätter om `game`.

## Validering

- `packages/server/test/campaigns.test.ts` (14 tester), `supabaseStore.pg.test.ts` utökad och körd mot Postgres 16 med migrationerna.
- `packages/web/test/campaignEntry.test.tsx`: hela flödet (skapa, länk, logga in via länk, gå med, gör till GM, ta bort) mot `handle` + MemoryStore.
- Manuellt mot lokal dev-server med Playwright (skärmdumpar i projektfilerna `ui/gm-invite-link-2026-12-13.png`, `ui/join-by-invite-2026-12-13.png`).

## Inte med

- Mejl av alla slag (SMTP), "Forgot password".
- Gå med i en startad kampanj via länk (spelaren skulle sakna vampyr). GM kan lägga till GM:er i en startad kampanj bara via `gm_set_role` på befintliga medlemmar; webben har knapparna bara i uppsättningen.
- Lämna en kampanj själv (spelaren). GM kan ta bort spelare.
