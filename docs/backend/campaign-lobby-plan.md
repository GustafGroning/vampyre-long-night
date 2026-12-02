# Välja vampyr till en kampanj: plan

Datum: 2026-12-02. Uppdrag: Trello-kortet "Character Creation":

> - Spelare ska kunna bygga sina egna vampyrer enligt reglerna i regeldokumentet.
> - Spelare ska kunna bestämma vilken vampyr de vill använda i vilken kampanj.

## Läget före

- **Bygga vampyrer** finns redan: motorn (`packages/engine/src/characters/`, K1–K14), servern (`characters`, `character_save`, `character_delete`, P16–P17) och webben ("My vampires", P18–P19). Kontrollerat mot Google Doc:et "Vampire the long night 2.0" (avsnittet *Build your vampire*, titlarnas startpaket, de 14 klanernas discipliner och EXP-uppgraderingarna) 2026-12-02: siffror och val stämmer med `content/titles.ts`, `clans.ts` och `expUpgrades.ts`. Ingen ändring behövs i reglerna.
- Att det inte gick att spara live (tråden "Fixa sparande av vampyrer") är driftsättningen: migrationen `20261126050000_character_backlogs.sql` och funktionen `game` är inte driftsatta. Ingen kodändring.
- **Välja vampyr till en kampanj** saknas. Motorn har lobbyn (`createLobby`, `assignTitle`, `eligibleCharacters`, `joinCampaign`, `leaveCampaign`, K12) och kampanjstarten (`buildCampaignInput`, K13), men servern skapar bara färdiga kampanjer ur ett `CreateGameInput` (demo) och kopplar användare till befintliga spelare. Ingen lobby lagras, och webben har inget val.

## Flödet

1. Admin skapar en kampanj i lobbyläge (`gm_create_lobby`). Kampanjen har status `setup` och ingen `GameState`.
2. GM ger varje spelare en titel med e-postadressen (`gm_assign_title`, K12). Spelaren blir medlem utan spelar-id och ser kampanjen på startsidan.
3. Spelaren ser sin titel och sina vampyrer som passar (`lobby`), väljer en (`lobby_choose`) eller bygger en ny med titeln förifylld och väljer den. Valet kan bytas eller tas tillbaka (`lobby_leave`) tills kampanjen startar.
4. GM ser lobbyn (`gm_lobby`) och startar kampanjen med en karta och en stad per spelare (`gm_start_campaign`, K13). Servern kör `buildCampaignInput` → `createGameState` → `startGame`, sparar state och första ronden och kopplar varje medlem till sitt spelar-id, i en transaktion.
5. Därefter är kampanjen som vilken kampanj som helst: "Open" på startsidan.

## Beslut (P21–P26 i `docs/decisions/server.md`)

- **P21** Lobbyn lagras som motorns `CampaignLobby` (jsonb) i `game_lobbies` med `revision` och `started_at`, en rad per kampanj. RLS utan policyer, RPC bara för service_role (P11).
- **P22** `CampaignSummary.stage`: `lobby` (status `setup`) eller `game`.
- **P23** Spelaren väljer bara bland vampyrer i sin backlog (`lobby_choose` med `characterId`). "Build a new …" i webben sparar först i backloggen och väljer sedan. Ett val ersätter ett tidigare (lämna + gå med i samma sparning).
- **P24** Spelaren ser bara sin egen titel och sitt eget val. GM ser alla (titel, förklädnad, vald vampyr). Archbishop-förklädnaden läcker inte till andra spelare.
- **P25** Placeringen anges per e-post av GM vid start. Karta: `british_isles` (standard) eller `test`.
- **P26** GM:s del sker med GM-verktyget på kommandoraden (`scripts/gm.ts`): `create-lobby`, `assign-title`, `lobby`, `start`. Webben visar GM:s lobby bara som lista. Ett GM-gränssnitt i webben ligger i BACKLOG.

## Steg

1. Migration `20261202100000_campaign_lobbies.sql` + SQL-test.
2. `packages/server`: Store-metoder (Memory, Supabase), operationer, tester. Dev-servern får en lobbykampanj.
3. Web: lobbypanel per kampanj på startsidan (titel, val, bygg ny), GM-lista.
4. GM-verktyget: nya kommandon.
5. Validera: tester, typecheck, SQL-test, webbläsare mot dev-servern.

## Utanför scope (BACKLOG)

GM-gränssnitt i webben för lobbyn, att spelaren själv anmäler sig till en kampanj, tak per titel (GM hanterar, K12).
