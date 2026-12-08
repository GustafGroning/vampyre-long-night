# Beslut: karaktärsskapande, backlog och anslutning till kampanj

**Datum:** 2026-11-18
**Status:** K1, K2, K12 och K14 kommer från Gustaf (K12 och K14 ändrade 2026-11-19). Övriga är Claudes provisoriska standardval; ändra raden här och koden i `packages/engine/src/characters/` om du vill annorlunda.
**Plan:** [`docs/engine/character-creation-plan.md`](../engine/character-creation-plan.md) · **Kod:** `packages/engine/src/characters/`

## Snabböversikt: de beslut som påverkar spelet mest

| # | Fråga | Valt |
|---|---|---|
| K1 | Vem väljer titel? | **GM** per kampanj (gd:658). I backloggen väljer spelaren fritt, men bara en karaktär med GM:s titel kan användas. |
| K2 | Justicar? | Inte valbar i V1 (Gustaf). Kan slås på per kampanj. |
| K7 | Vilka discipliner får bemästras? | Alla som karaktären har efter klan, startuppgradering och EXP-köp. |
| K12 | Hur får spelaren sin titel i en kampanj? | GM tilldelar titel (och förklädnad). Befintlig karaktär måste matcha, annars skapas en ny. |
| K14 | Ring of Tremere | Avstängd: ligger inte i slumppoolen förrän vi har ett sätt att välja disciplin. |

---

## K1. Titeln i backloggen och i kampanjen
**Beslut (Gustaf 2026-11-19):** I backloggen väljer spelaren titel fritt, eftersom karaktären inte hör till någon kampanj. I en kampanj bestämmer GM vilken titel varje spelare får (gd:658), och spelaren kan bara använda en karaktär med just den titeln (K12). Startstaden placeras av GM vid kampanjstart (K13).

## K2. Justicar finns inte i V1
**Beslut:** `V1_CREATABLE_TITLES = inner_circle, prince, baron, archbishop`. Justicars definition ligger kvar i content och kan tillåtas med `allowedTitles` (kampanj) eller `CharacterRulesOptions` (validering).
**Motivering:** Designern bygger om rollen (Gustaf). Att behålla definitionen gör att state, vyer och ronden inte behöver ändras.

## K3. Archbishop
**Beslut:** En Archbishop väljer förklädnad, Prince eller Baron, och byggs med förklädnadens startpaket: minions, bemästringar, startuppgraderingar, EXP, blood, Royal Privileges och startstad (SPEC A3). Sann sekt blir Sabbat, `disguise` får förklädnadens titel och sekt.

## K4. Bygget är en JSON med alla val
**Beslut:** `CharacterBuild` innehåller namn, koncept (fritext), klan, titel, förklädnad, minionpaket och val per plats (typ och namn), bemästrade discipliner, två startuppgraderingar och EXP-köp. `validateCharacterBuild` returnerar **alla** fel med en sökväg (`expPurchases[2].discipline`), så att ett UI kan visa dem live. `deriveCharacter` ger det färdiga resultatet.
**Motivering:** Samma mönster som `validateState`. Ett halvfärdigt bygge är UI-state och sparas inte.

## K5. Startuppgraderingar
**Beslut:** Exakt två olika alternativ ur titelpaketet (gd:672). Valet anger alternativets index och typ, plus underval: disciplin (Gain another discipline), stat (+1 Strength/Stealth/Intercept enligt titelns lista), minion (typ och namn, level från paketet) eller special (Baron). Stat-uppgraderingen har källan `creation:stat_upgrade` (S7).

## K6. Extra discipline
**Beslut:** Både startuppgraderingen och EXP-köpet tillåter valfri disciplin som karaktären inte redan har (gd:855). Två köp av samma disciplin är fel.

## K7. Bemästring
**Beslut:** Titelns bemästringar (gd:669) och EXP-köpet Mastered discipline får gälla vilken disciplin karaktären har, även en som lärts in i samma bygge. Ordningen i listan spelar ingen roll: inlärning räknas före bemästring. En disciplin kan bara bemästras en gång.
**Motivering:** Regelboken begränsar inte titelns bemästringar till klanens discipliner. Ett bygge är ett val i sin helhet, inte en sekvens.

## K8. EXP
**Beslut:** Kostnaderna ligger i `content.expUpgrades` (gd:855–860). Summan av köpen ska vara **exakt** titelns start-EXP (gd:676: "You must spend all EXP"). Stat-köpen får göras högst 3 gånger var (gd:857–859). Spenderad EXP bokförs i `Player.exp.spentTotal` och räknas mot taket 12 (gd:861).

## K9. Slumpartefakter
**Beslut:** Titelns artefakt (Inner Circle) och varje My treasure dras vid kampanjstart, inte vid skapandet. Kampanjens artefakter är standard en av varje artefakt med `inRandomPool`; de blandas med `deriveSeed(seed, 'creation', 'artifacts')` och delas ut i platsordning. Resten blir kampanjens pool. Räcker inte poolen är det ett fel.
**Motivering:** En backlog-karaktär ska kunna användas i flera kampanjer, och artefakterna är unika inom en kampanj.

## K10. Backlog
**Beslut:** `CharacterBacklog` per användare (`ownerId` är plattformens id). Bara giltiga karaktärer sparas, med id `character-<n>` från en räknare som aldrig återanvänds och en `version` som räknas upp vid ändring. Motorn lagrar inget; plattformen sparar backloggen.

## K11. Kampanjen får en kopia
**Beslut:** När en spelare går med kopieras bygget till platsen (med karaktärs-id och version). Senare ändringar eller borttagning i backloggen påverkar inte kampanjen. Samma karaktär får användas i flera kampanjer samtidigt.
**Motivering:** Kampanjer är isolerade (SPEC B5). En karaktär i backloggen är en mall, inte en levande vampyr.

## K12. Lobbyn
**Beslut (Gustaf 2026-11-19):** GM ger varje spelare en titel med `assignTitle` (för Archbishop också förklädnaden, Prince eller Baron). Kampanjens tak per titel hanteras alltså av GM och modelleras inte i motorn. `joinCampaign` tar `{ kind: 'existing', characterId }` eller `{ kind: 'new', build }`: en befintlig karaktär måste ha exakt den tilldelade titeln och förklädnaden, annars får spelaren skapa en ny. En ny karaktär sparas också i backloggen. `eligibleCharacters` listar backloggens karaktärer som passar. Övriga regler: en plats per användare, högst `maxPlayers` (20), och en spelare som redan gått med kan inte få en annan titel utan att först lämna (`leaveCampaign`).

## K13. Kampanjstart
**Beslut:** `buildCampaignInput` tar lobbyn, en seed, kartan och GM:s placering per användare och ger `CreateGameInput` för `createGameState`. Stadstitlar (Prince, Baron, förklädd Archbishop) kontrollerar staden de placeras i, och stadsuppgraderingarna (+25 blood flow, +2 intercept, Anarch-specials) läggs på den. Två stadstitlar kan inte dela startstad. Player-id delas ut i anslutningsordning.
**Ändring i delad kod:** `PlayerSetup.startingCityUpgrades` (valfritt) i `state/create.ts`; specials blir `CityFeature` med `data.origin = 'starting_upgrade'`.

## K14. Ring of Tremere är avstängd
**Beslut (Gustaf 2026-11-19):** Ringen kräver att man väljer disciplin när man får den (gd:420), och det finns inget flöde för det än. Den har `inRandomPool: false` och kan inte dras som startartefakt eller ligga i en kampanjs pool (`buildCampaignInput` nekar den). Uppföljning i BACKLOG.md.

## K15. GM väljer startartefakter
**Beslut:** `buildCampaignInput` tar `artifacts` per användare. GM:s lista ersätter dragningen för den spelaren, oavsett antal (GM kan ge fler eller färre än titeln ger; gränssnittet visar titelns antal). Samma artefakt får inte ges till två spelare, och Ring of Tremere kan inte ges (K14). Artefakterna GM gett tas bort ur leken innan resten dras. `randomizeArtifacts` drar titelns antal per plats i förväg så att GM ser resultatet.
**Motivering:** Long Night 2.0: "If your title begins the game with an artifact the GM will tell you what artifact you start with."

## K16. Stadens sekt vid start
**Beslut:** `CityTemplate.sect` → `City.allegiance` (valfritt fält; gamla states saknar det). `citySect` = controllerns skenbara sekt (M3), och för en stad utan controller `allegiance`. Stadstitlarnas startstäder får alltid innehavarens skenbara sekt (en förklädd Archbishop färgar som förklädnaden). `allegiance` ändras inte när staden byter controller. Sekten är publik: `CityView.allegiance` och kartvyns `faction`.
**Motivering:** Trello "GM kampanj set up": GM bestämmer vilka städer som börjar som Anarch-, Camarilla- och Sabbat-städer. Regler som räknar "Camarilla cities" (Inner Circle/Justicar-domän, debatter) går redan via `citySect`. Provisoriskt (BACKLOG): vad en okontrollerad stads sekt betyder i övrigt.

## K17. Startproblem och -specials
**Beslut:** `CityTemplate.problems`/`specials` (`StartingFeature`: key, name, text) blir `CityFeature` i `instantiateMap` med `data.origin = 'campaign_setup'`, id i stadsordning. Biblioteket `STARTING_FEATURE_LIBRARY`: problemen ur regelbokens stadsexempel (bara text) och de specials motorn känner (Elysium, Camarilla Order, Secure Haven) plus Capital of the world. GM kan skriva egna. `randomizeCityFeatures`: varje stad får ett problem med 50 % och en special med 25 %.
**Motivering:** Long Night 2.0 har ingen lista. Provisoriskt (BACKLOG).

## K18. Inner Circle Stronghold
**Beslut:** `buildCampaignInput` lägger alltid specialen `inner_circle_stronghold` i en Inner Circle-spelares startstad (en per stad, även om två delar stad). Ingen mekanisk effekt än.
**Motivering:** Trello "GM kampanj set up". Effekten saknas i Long Night 2.0 (BACKLOG).

## K19. Slumpade titlar
**Beslut:** `randomizeTitles(users, counts, seed)` delar ut exakt `counts` (summan måste vara antalet användare); en Archbishop får förklädnaden Prince eller Baron slumpad. `defaultTitleCounts(n)` föreslår 2 Inner Circle och resten jämnt på Prince, Baron och Archbishop (rest till Prince, sedan Baron). GM ändrar antalen.
**Motivering:** Trello-kortet. Regelboken anger ingen fördelning (BACKLOG).

## K20. Slumpade startstäder
**Beslut:** `randomizePlacements`: stadstitlar först, i olika städer, och helst en stad med samma skenbara sekt, annars en stad utan sekt, annars vilken ledig som helst. Inner Circle föredrar Camarilla-städer och kan dela stad. Alla slumpfunktioner tar en seed (`deriveSeed(seed, 'setup', …)`), så samma seed ger samma resultat.

## K21. Vampyrer byggda före kampanjen (Trello "skapa vampyrer innan kampanj")
**Beslut (Jakob på Trello-kortet, 2026-11-26):** Spelaren väljer titel när vampyren byggs och kan ha flera vampyrer med olika titlar. I en kampanj väljer spelaren en av sina vampyrer med titeln GM gav (samma modell som K12; inget ändras i motorn eller servern).
**Gränssnittet gör regeln synlig:** "My vampires" och byggaren förklarar att GM ger titeln i kampanjen och att man därför bygger en vampyr per titel. Lobbyn listar spelarens vampyrer med annan titel (de går inte att välja) och erbjuder "Base a new <titel> on this vampire": ett nytt bygge med GM:s titel där namn, koncept och klan kopieras och resten (minions, discipliner, uppgraderingar, EXP, som alla beror på titeln) väljs om. Originalet ändras inte (`rebuildWithTitle` i `packages/web/src/characters/CharacterBuilder.tsx`).
**Motivering:** Kortets oro var att spelaren bygger vampyrer och sedan inte förstår varför de inte går att välja. Att ändra titeln på originalet i lobbyn skulle ta det från andra kampanjer med den gamla titeln.

## Inte med än
- Toreador-obsessionen (C8) dras i `createGameState` sedan 2026-12-06 (CL5).
- Justicar-missions.
- GM-godkännande av karaktärer (SPEC B2 nämner det som alternativ).
