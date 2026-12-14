# GM:s uppsättning: polering (2026-12-13)

Tråd "Polish GM campaign setup". Utgår från gaplistan `docs/ui/site-flows-gap-list.md` (gren `claude/project-thread-o25ett`), raderna G-c, G-d och G-g. Utanför: skapa kampanj, GM-roller och inbjudningar (annan tråd), rondernas deadline (annan tråd), SMTP.

## Research

- Kartredigeraren (`packages/web/src/gm-setup/MapEditor.tsx`) ändrar GM:s utkast (`CampaignSetupConfig`) via rena funktioner i `setupModel.ts`. Utkastet ligger i `GmCampaignSetup` och sparas med `gm_setup_save` i `CampaignLobby.setup` (jsonb, P27). Ingen historik: en felklickad "Remove city" eller ett drag går inte att ångra.
- Uppsättningen ligger kvar i lobbyn efter start (`game_lobbies`/`CampaignLobby.setup`), så GM:s tidigare kartor finns redan sparade, en per kampanj. Det enda sättet att återanvända dem i dag är att rita om.
- `gm_kick` (G11) fungerar redan i lobbyn (tar bort titel, val och medlemskap) men har ingen knapp i uppsättningen (BACKLOG).
- G-d: GM skriver egna debatter i GM-vyn (G10). Biblioteket är Jakobs innehåll; inget att bygga här. Debattschemat ligger i `GameState`, så det kan bara sättas efter start. Inte ändrat.

## Plan

1. **Ångra/gör om** (P30) för hela utkastet (karta, startstäder, artefakter). Ren historik i `setupModel.ts` (`History`, `record`, `undo`, `redo`, högst 100 steg). Ändringar med samma `merge`-nyckel i följd slås ihop till ett steg: ett drag av en stad, skrivning i samma fält. Knapparna "Undo"/"Redo" i uppsättningens sidhuvud, Ctrl/Cmd+Z och Ctrl/Cmd+Shift+Z (Ctrl+Y) utanför textfält. Titlar och spelare sparas direkt på servern och ingår inte (står i hint-texten).
2. **Återanvänd en karta** (P31):
   - Ny op `gm_map_sources` (GM för kampanjen): kartorna i GM:s andra kampanjer som har en sparad uppsättning, med kampanjens namn. Läser bara `userCampaigns` + `getLobby`; ingen migration.
   - "Start from"-väljaren får en grupp "From your other campaigns". Att byta karta rensar startstäderna som förut; artefakterna ligger kvar. Går att ångra.
   - **Kartfil:** "Download map" sparar kartan som JSON, "Load map from file" läser den (formen kontrolleras i webbläsaren med samma gränser som servern; servern kontrollerar igen vid sparning). Ger mallar som går att dela mellan GM:er och kampanjer utan databas.
   - Inget eget mallbibliotek i databasen nu: det kräver en migration och täcks av de två vägarna ovan. BACKLOG.
3. **Ta bort spelare i lobbyn** (G-g): görs i tråden "Let any player create and invite to campaigns", som äger `PlayersSection` (Remove-knapp via `gm_kick`, G11). Inte här, för att undvika krock.

## Validering

- Vitest: historikens funktioner, `parseMapFile`, `gm_map_sources` (behörighet, bara GM:s egna kampanjer, bara de med uppsättning), webbflödet (ångra borttagen stad, Ctrl+Z, karta från annan kampanj, kartfil).
- `npm test`, `npm run typecheck`.
- Ingen migration. Funktionen `game` måste driftsättas om (ny op).
