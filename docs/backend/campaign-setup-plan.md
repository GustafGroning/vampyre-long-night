# GM:s kampanjuppsättning: plan

Datum: 2026-12-06. Uppdrag: Trello-kortet "GM kampanj set up":

> - GM ska kunna sätta upp sina egna kartor för en kampanj. Tänker att man kanske kan använda städer som noder man kan sätta ut eller något.
> - GM ska kunna randomisera spelares titlar eller förbestämma vem som får vilken titel.
> - GM ska kunna randomisa vem som börjar med vilken artefakt eller bestämma själv.
> - GM ska kunna randomisa vilka trubbels och specials som städer har och sen kunna ändra eller välja också.
> - GM ska kunna randomisa vem som börjar vart eller bestämma det själv innan kampanjen börjar.
> - Där GM sätter inner cirkel spelare i början ska det alltid finnas ett inner cirkel stronghold.
> - GM ska kunna bestämma vilka städer som börjar som anarch städer, vilka som är camarilla och vilka som är sabbat.

## Läget före

- Lobbyn (PR #21, P21–P26): admin skapar kampanjen i lobbyläge, GM ger titlar per e-post och startar med GM-verktyget på kommandoraden (`assign-title`, `start`). Kartan är `british_isles` eller `test`, placeringen per e-post. Startartefakterna dras alltid slumpvis (K9). Städerna får inga problems/specials vid start utom titlarnas startuppgraderingar.
- Stadens sekt räknas fram ur controllern (M3, `citySect`). En stad utan controller har ingen sekt, så GM kan inte säga att en okontrollerad stad är Anarch.
- Webben visar GM:s lobby bara som lista.

## Regler (Google Doc "Vampire the long night 2.0", läst 2026-12-06)

- Titel och stad ges av GM vid start; titelns startartefakt "GM will tell you what artifact you start with" (avsnittet om titlar).
- Städer har problems och specials i valfritt antal (stadsexemplet NYC: Sabbat presence, Anarch presence, Independent Gangrels in central park, Too many vampires; special Capital of the world).
- Domain: Justicar och Inner Circle har alla Camarilla-städer.
- **Saknas i dokumentet:** Inner Circle stronghold (namn, effekt), en lista över startproblem/-specials, hur många titlar av varje slag en kampanj ska ha, och vad en okontrollerad stads sekt betyder. Provisoriska val nedan, frågorna i BACKLOG.

## Modell

### Motorn
- `CityTemplate` får valfria `sect` (Faction) och `problems`/`specials` (`StartingFeature`: key, name, text). Kartmallen *är* GM:s stadsuppsättning: städer som noder med position, grannar, hamnar, stats, sekt och features.
- `City.allegiance?: Faction` i state (valfritt fält, gamla states fungerar). `citySect` = controllerns skenbara sekt, annars `allegiance`. Visas i `CityView.allegiance` och i kartvyns `faction` (publik information, som kartan).
- Nytt `src/setup/`: `CampaignSetupConfig` (karta, placering, artefakter per användare), slumpfunktioner som tar en seed (`randomizeTitles`, `randomizePlacements`, `randomizeArtifacts`, `randomizeCityFeatures`), `defaultTitleCounts`, `STARTING_FEATURE_LIBRARY` och `validateCampaignSetup`.
- `buildCampaignInput` tar `artifacts` per användare (GM:s val ersätter dragningen för den spelaren), sätter stadstitlarnas startstad till innehavarens skenbara sekt, och lägger alltid specialen `inner_circle_stronghold` i en Inner Circle-spelares startstad.

### Servern
- Utkastet sparas i lobbyn (`CampaignLobby.setup`, jsonb). Ingen migration.
- Nya operationer: `gm_setup_save` (spara utkastet), `gm_randomize_titles` (titelantal → titlar, platser som får annan titel töms), `gm_add_player` (medlem utan titel, för slumpade titlar). `gm_lobby` returnerar utkastet och en torrkörning av starten (`issues`). `gm_start_campaign` använder utkastet när anropet inte har egen karta/placering.

### Webben
- GM:s lobbyrad får "Set up campaign" → `GmCampaignSetup` (ny mapp `packages/web/src/gm-setup/`): spelare och titlar (sätt/slumpa), kartredigerare (lägg till/flytta/ta bort städer, grannar, hamnar, stats, sekt, problems/specials från biblioteket eller egna, slumpa features), startstäder (sätt/slumpa), startartefakter (sätt/slumpa), och Start med torrkörningens fel.
- Slumpningen för karta, placering och artefakter körs i webbläsaren med motorns funktioner och en slumpad seed; GM ser resultatet och kan ändra innan Save.

## Provisoriska val (BACKLOG, designerfrågor)

1. **Inner Circle stronghold:** special `inner_circle_stronghold`, "Inner Circle Stronghold", ingen mekanisk effekt än. Läggs i startstaden för varje Inner Circle-spelare (en per stad).
2. **Startfeatures:** biblioteket = problemen i regelbokens stadsexempel (som text, utan mekanik) + specials som motorn redan känner (Elysium, Camarilla Order, Secure Haven). Slumpning: varje stad får ett problem med 50 % och en special med 25 %.
3. **Titelfördelning:** GM anger antal; förslaget är 2 Inner Circle och resten fördelat Prince > Baron > Archbishop, Archbishops förklädnad slumpas Prince/Baron.
4. **Okontrollerad stads sekt:** `allegiance` gäller bara när ingen controller finns; den ändras inte när staden byter ägare.
5. **Startplacering slumpad:** stadstitlar får olika städer och föredrar städer med samma sekt; Inner Circle föredrar Camarilla-städer.

## Steg

1. Motorn: state/view-fält, `src/setup/`, `buildCampaignInput`, tester.
2. Servern: operationer, tester, GM-verktyget (`setup`-kommandon behövs inte; webben ersätter dem, CLI:t finns kvar).
3. Webben: `GmCampaignSetup`, tester.
4. Validera: `npm test`, `npm run typecheck`, webbläsare mot dev-servern.

## Utanför scope (BACKLOG)

Spara egna kartor för återanvändning mellan kampanjer, mekanik för startproblemen, sekt på okontrollerade städer i regler som räknar "Camarilla cities" (redan via `citySect`).
