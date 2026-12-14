# Backlog

Sidofynd som inte hör till pågående scope. Skriv var fyndet gjordes.

## Olösta designerfrågor (unresolved)

Frågor som bara lead game designern kan svara på. Designern är inte tillgänglig live (se CLAUDE.md), så arbetet fortsätter med det provisoriska valet. Format: fråga, provisoriskt val, var det används.

- [ ] **EXP: eget level up-steg i ronden?** Trello-kortet EXP föreslår att level ups blir ett eget steg i ronden, som builds i Diplomacy. Provisoriskt: nej, level up är aktionen Grow in Power som regelboken säger (en action, Trifle, 50 blood per EXP, flera uppgraderingar per aktion). Ett eget steg skulle ändra ekonomin (ingen action-kostnad) och tidpunkten (före/efter ronden). `docs/decisions/effects.md` E34, `packages/engine/src/catalog/levelUp.ts`. — hittad under: Trello EXP
- [ ] **EXP: My treasure när artefaktpoolen är tom?** Provisoriskt misslyckas hela Grow in Power-aktionen och blood återbetalas. E36–E37. — hittad under: Trello EXP
- [ ] **Inner Circle Stronghold: vad gör den?** Trello-kortet "GM kampanj set up" säger att den alltid finns där en Inner Circle-spelare börjar, men Long Night 2.0 beskriver den inte. Provisoriskt: specialen `inner_circle_stronghold` utan mekanisk effekt. `content/cityFeatures.ts`, K18. — hittad under: GM:s kampanjuppsättning
- [ ] **Vilka problems och specials kan en stad börja med, och vad gör problemen?** Regelboken har bara stadsexemplet (Sabbat presence, Anarch presence, Independent Gangrels, Too many vampires; Capital of the world). Provisoriskt: de som bibliotek, bara text, och slumpning 50 % problem / 25 % special per stad. `STARTING_FEATURE_LIBRARY`, K17. — hittad under: GM:s kampanjuppsättning
- [ ] **Hur många av varje titel har en kampanj?** Provisoriskt förslag (GM ändrar): 2 Inner Circle, resten jämnt Prince/Baron/Archbishop. `defaultTitleCounts`, K19. — hittad under: GM:s kampanjuppsättning
- [ ] **Vad betyder en okontrollerad stads sekt?** GM kan sätta Anarch/Camarilla/Sabbat på städer utan controller. Provisoriskt: den räknas som stadens sekt (t.ex. "Camarilla cities" för Inner Circle-domänen) tills någon kontrollerar staden, och ändras inte när staden byter ägare. K16. — hittad under: GM:s kampanjuppsättning

- [ ] **Chatt: får en vampyr i torpor skriva?** Provisoriskt ja (regelboken säger inget). Plan: `docs/backend/chat-plan.md` §6. — hittad under: in-game chat-planen
- [ ] **Chatt: ser man sektkanalens historik från före man gick med?** Provisoriskt ja, hela historiken. `docs/backend/chat-plan.md` §6. — hittad under: in-game chat-planen
- [ ] **Chatt: kanal för alla spelare?** Provisoriskt ja, "All players" (SPEC B10); news/Information highway hör till rondresultatet, inte chatten. `docs/backend/chat-plan.md` §6. — hittad under: in-game chat-planen
- [ ] **Röster för exponerad Sabbat/Archbishop i Vampiric Society.** Provisoriskt 0 (Archbishop-titelns värde i `content/titles.ts`). Används i `baseSocietyVotes`, beslut V18 i `docs/decisions/views.md`. — hittad under: kartvyn (PR #7)
- [ ] **Röster för Anarch-titlar (Baron) i Vampiric Society.** Provisoriskt 0 (content), medan en Anarch utan titel har 1, vilket är bakvänt. Används i `baseSocietyVotes`, beslut V18. — hittad under: kartvyn (PR #7)
- [ ] **Royal Privileges: får en Prince spendera flera i samma rond?** gd:923 säger "spend a royal privilege to gain 1 extra action for a round". Provisoriskt ja, +1 action per spenderad (motorns `budgetFrom`, M6 i `docs/engine/001_motorbeslut.md`). UI:t tillåter upp till innehavet (`RoyalPrivilegeControl` i `packages/web/src/components/ActionPanel.tsx`). — hittad under: Royal Privileges i UI
- [ ] **Stadens intercept: "lower" eller "lower or equal"?** 2.0 säger "lower or equal stealth to the city's intercept" under Stealth and intercept men "lower stealth than the city's intercept" under The Cities. Provisoriskt lower or equal (≥), som för vampyrer (M16). — `observerGroups` i `packages/engine/src/view/audience.ts` — hittad under: Cities-kortet

- [ ] **Masters of shadows: när gäller det?** Provisoriskt: valet görs på rondens första Oblivion-aktion vid inlämning och gäller om Oblivion-entryn inte ströks i fas 1a, oavsett ordning i listan och om Oblivion sedan misslyckas (CL9). `mastersOfShadowsIndex` i `packages/engine/src/catalog/clans.ts`. — hittad under: Clan Boons & Curses
- [ ] **A need for speed: räknas Sail?** Jakob: "Bara Move actionen räknas" (svar på frågan om Dominate). Provisoriskt räknas egen Move och Sail; vampyrer i torpor drabbas inte (CL10). `OWN_MOVES` i `packages/engine/src/effects/clans.ts`. — hittad under: Clan Boons & Curses
- [ ] **Socialites på Give och Buy Votes.** Båda är faction actions men kostnaden är blood som ges bort eller köper röster. Provisoriskt ingen rabatt där (CL7). `NOT_A_FEE` i `packages/engine/src/catalog/clans.ts`. — hittad under: Clan Boons & Curses
- [ ] **Obsession: vilka artefakter kan dras?** Provisoriskt en artefakt som någon annan har (spelare, minion, NPC, stad) före poolen, aldrig en egen; "own" inkluderar egna minions (CL5). `drawObsession` i `packages/engine/src/state/create.ts`. — hittad under: Clan Boons & Curses
- [ ] **Necromancers: räknas en Primogen/Archon som lämnar (Loyal to the Prince, loyalty 0) som dödad?** Provisoriskt nej, och inte heller obetald upkeep (CL14). `killMinion` i `packages/engine/src/effects/clans.ts`. — hittad under: Clan Boons & Curses
- [ ] **Prophecy of madness: fördelning.** Provisoriskt likvärdig chans per kategori (bland dem som har något att säga), sedan likvärdig per uppgift; artefakter spelaren redan vet om räknas inte (CL13). — hittad under: Clan Boons & Curses
- [ ] **Always listening: staplas det?** Provisoriskt +1 intercept en gång per rond även om flera av aktionerna görs (CL12). — hittad under: Clan Boons & Curses
- [ ] **Master thieves: "Hunt for blood".** Det finns ingen sådan aktion i 2.0. Provisoriskt gäller boonen bara Steal an artifact (CL12). — hittad under: Clan Boons & Curses
- [ ] **Debattbiblioteket.** Regeldokumentet har bara exemplet Camarilla Segregation. Provisoriskt tre platshållardebatter (A Tithe for the Tower, The Masquerade Slips, Control of the Ports) i `packages/engine/src/society/library.ts`, märkta `fromRulebook: false` (SOC2). Designern behöver skriva riktiga debatter. — hittad under: Vampiric Society
- [ ] **Vilket alternativ i Camarilla Segregation ger Inner Circle 1 VP?** Doc:et säger att varje debatt har ett sådant alternativ men exemplet anger inget. Provisoriskt "YES, WE MUST SEPARATE!" (SOC7). — hittad under: Vampiric Society
- [ ] **Ett gemensamt Inner Circle-alternativ eller ett per medlem?** "both Inner circle members will always have one option that gives them 1VP" kan läsas som att varje medlem har sitt eget. Provisoriskt ett gemensamt: vinner det får alla Inner Circle +1 VP (SOC7). — hittad under: Vampiric Society
- [ ] **Lika röster i en debatt.** Regeln säger inget. Provisoriskt seedad lottning bland de lika, även vid 0 röster (SOC8). — hittad under: Vampiric Society
- [ ] **När gäller en debatts effekter?** Provisoriskt: debatten avgörs i fas 2b samma rond som rösterna lämnas in; blood/VP/stadsstats direkt, kostnadsändringar på actions från nästa rond, och "3 turns" = de tre följande ronderna (SOC5). — hittad under: Vampiric Society
- [ ] **Camarilla segregation som special.** Modellerad som en permanent kostnadseffekt på de städer som var Camarilla när debatten avgjordes, inte som en `CityFeature` på städerna (syns i Vampiric Society-fliken, inte i stadens specials). Provisoriskt; flytta till en riktig special när stadsfliken visar specials. — hittad under: Vampiric Society
- [ ] **Reward Loyalty: får målet veta vem som belönade?** Provisoriskt nej: Prince/Justicar får veta vad de fick, inte av vem (IC1 i `docs/decisions/effects.md`, `rewardLoyalty` i `packages/engine/src/effects/innerCircle.ts`). "Royal favor" tolkas som royal privilege. — hittad under: Inner Circle
- [ ] **Fifth Tradition: hela ronden eller resten av ronden?** Provisoriskt bara aktioner som löses efter Fifth Tradition, och städerna låses där utföraren står då (IC2). — hittad under: Inner Circle
- [ ] **Punish Treason: får målet veta vem som straffade?** Provisoriskt nej, bara att det tappade 25 blood (IC3). — hittad under: Inner Circle

- [ ] **Anarch Revolt och dold information (AN6).** Räknas en dold Archbishops minions efter förklädnaden när revolten bränner "camarilla and sabbat minions"? Provisoriskt ja (annars avslöjar revolten Archbishopen). Den som revolterar får bara antalet brända, och får inte veta om controllern stod i staden. — `anarchRevolt` i `packages/engine/src/effects/anarch.ts` — hittad under: Anarchs-kortet
- [ ] **Anarch Revolt: räknas övertagandet med 5 counters som att "ta" staden (AN7)?** Regeln säger att en stad tas bara när controllern byts efter contest. Provisoriskt ja: Baron 6 VP, Prince 8, Archbishop 3 till varje Sabbat-medlem, en gång per stad, plus revoltens 1 VP. — `takeCity` i `packages/engine/src/effects/territory.ts` — hittad under: Anarchs-kortet
- [ ] **Anarch political hub och Anarch free press (AN11).** Specialerna kräver ett val varje rond. Provisoriskt gratisaktioner (0 blood, ingen action point, en per stad och rond, stealth 0), och Free press-minionen kommer när aktionen löses, inte vid rondens start. Behöver specialerna stealth, och är det ok att man missar dem om man glömmer aktionen? — `political_hub`, `free_press_recruit` i `packages/engine/src/catalog/actions/faction.ts` — hittad under: Anarchs-kortet

- [ ] **Sparkad spelares vampyr.** Provisoriskt ligger vampyren kvar och gör inget (tom lista) tills GM ger den till någon annan; den behåller VP, städer och minions. Alternativ: bränn den, eller gör städerna okontrollerade. G11 i `docs/decisions/gm.md`. — hittad under: GM-vyn
- [ ] **Måste en egen debatt ha ett Inner Circle-alternativ?** 2.0 säger "both Inner circle members will always have one option that gives them 1VP". Provisoriskt kräver motorn det även för GM:s egna debatter (G10). — hittad under: GM-vyn

## Motorbeslut (hittat under `docs/engine/001_motorbeslut.md`)

- [ ] **Kartdata saknas/motsägelsefull.** `docs/prototype/plans/001_map_improvement.md` listar 37 adjacency-par men säger 36; `007_campaign_setup.md` säger 34. Startvärden per stad (blood flow, stability, MS, intercept) och sea region per hamn finns inte i repot (prototypens `seed.js` följde inte med). Måste bekräftas med GM innan British Isles-kartan blir standardmall (SPEC Part C #14). — hittad under: docs/engine/001_motorbeslut.md
- [ ] **Regelboken säger emot sig själv om ≥/>** vid intercept mot stealth (gd:114/115/925 vs gd:498/913). Provisoriskt ≥ (M16). Rätta regelboken när Gustaf bekräftat. — hittad under: docs/engine/001_motorbeslut.md
- [ ] **Rundbreakdown i regelboken numrerar income-fasen som 4a–4c** (gd:955–957) och end-of-round hoppar från 4c till 4e. Kosmetiskt, men bör rättas. — hittad under: docs/engine/001_motorbeslut.md
- [ ] **Klan-synlighet:** prototypens backlog funderade på att dölja klan. Provisoriskt publikt (M2). — hittad under: docs/engine/001_motorbeslut.md

## State och typer (hittat under `docs/decisions/state.md`)

- [ ] **Regelbokens stavning av artefakter** (gd:411, 420, 422, 426): Vispers in a bottle, Ring of Tremer, Scepter of Venture, Ravanos boots. Normaliserat i koden (S18); rätta regelboken.
- [ ] **Kopierad text i Baron-avsnittet** (gd:551): "Princes can build influence in cities they control" står under Barons. Troligen kvar från Prince-avsnittet.
- [ ] **Rule of Three och avdrag** (gd:530): regeln nämner bara bonusar. Bekräfta att avdrag (Banu Haqim −1, Seduction −1) inte kapas (S7).

## Ronden (hittat under rondens skelett, `docs/engine/round-skeleton-plan.md`)
- [ ] Riktiga aktionseffekter: pågår i `src/effects/` (plan `docs/engine/effects-plan.md`). `stubbedActionIds()` listar det som återstår.
- [ ] Faserna 2a–2c, 4a–4d och 5a–5c är tomma krokar: contest-straff, storm, masquerade-kaskad, missions, start-of-turn-VP. (Inner Circles +3 VP i 2c och Punish Treason/Pardon i 4b är byggda, IC3–IC5.) (Klanernas boons och curses i 4b och 5c är byggda: CL1–CL14.) (Archon-loyalty och minionernas ägarkrav ligger i 4b/4c sedan minions-PR:en.) (Income från städer, bleeds och aktioner, 5a–5c, är byggt: E9–E11.)
- [ ] Fight for Control-strider som löses i fas 4a nästa rond (spänner över rondgränsen).
- [ ] Pending choices för målet (M8): fight/flee, acceptera Invite, återvända till contestad stad.
- [ ] Bränd minion kan lämna dinglande referenser (strider, effekter). Follow Them och Partner in Crime kontrollerar att minionen finns kvar. Behöver en gemensam `burnMinion` i state när de modellerna används.
- [ ] Brujah-rabatt mitt i ronden ska återbetalas i fas 5 (M7).
- [ ] `ActionDefinition` är data + TypeScript-handler; utvärdera "data + effektprimitiver" (SPEC B11) när några aktioner byggts (R19).
- [ ] Per-spelare-vyer ska filtrera `RoundResolution.events` (steg 4). Events saknar ännu `audience` (M18).

## Vampiric Society (hittat under `docs/decisions/society.md`)
- [ ] **Replacement-debatter** (Inner Circle/Justicar förlorar titeln) är inte byggda. `Debate.kind: 'replacement'` finns i typen. Inner Circles aktioner och VP är byggda (IC1–IC5); detta är det som återstår av titeln, tillsammans med Sabbats 10 VP för att bränna en Inner Circle (väntar på strid).
- [x] **GM-val av debatt:** GM väljer ur biblioteket eller skriver egna debatter per rond (G9–G10).
- [ ] **Pågående kampanjer:** en kampanj som startade före Vampiric Society får sin första debatt först när nästa rond öppnar (5d).
- [ ] **Actionpanelen** visar inte rösterna; fel om för många röster syns där, men röstläget bara i fliken.

## Vyer (hittat under `docs/engine/views-plan.md`)
- [ ] **Världseffekter i vyn:** `OngoingEffect` utan ägare syns inte för spelare. Behöver ett publik-fält på effekten (V13). Debatternas kostnadseffekter är lösta separat (`PlayerView.societyEffects`, SOC9).
- [ ] **Torpor publikt eller dolt?** Provisoriskt dolt (V4). Bekräfta mot hur Discord-spelet gjorde.
- [ ] **Vy av en pausad strid:** `RoundResolution` under `awaitingCombat` har ingen spelarvy. Byggs med combat.
- [ ] **Avslöjande aktioner:** Investigate, Search, Auspex m.fl. ska kunna göra dolda fält synliga för en spelare. För artefakter finns modellen nu (S24, V20); för blood, VP och actions (Keep an Eye on Them, Auspex) behövs samma sak när aktionerna byggs.
- [ ] **Kartan och strider/mål:** den som ser X attackera Y i A, eller är part i en strid, får inte Y/motståndaren på kartan än (V17). Bestäm när strid och Attack byggs. — hittad under: kartvyn (V15–V19)
- [x] **Debatterna heter fortfarande Ivory Tower** i koden (V9). Debatter och röstning byggda som Vampiric Society (`docs/decisions/society.md`). Kvar: fältet `ivoryTowerVotes` i `content/titles.ts` heter fortfarande så. — hittad under: kartvyn (V18)
- [x] **Move/Sail behöver `destination` och `targets`** (V16). Löst i katalogen: `targets` läses från valen och `destination` härleds från `moves` (K21). — hittad under: kartvyn
- [ ] **Motsägelse om controller-sikt:** gd:115 säger "target and originate", gd:498 "against or in". Tolkat som samma sak (startstad + målstäder).

## Karaktärsskapande (hittat under `docs/decisions/characters.md`)
- [ ] **Ring of Tremere är avstängd** (K14): den ligger inte i slumppoolen eftersom man ska välja disciplin när man får den (gd:420). Hitta ett sätt att hantera valet (startartefakt, Search, My treasure, stöld) och slå på den igen.

## Actionkatalog (hittat under `docs/decisions/catalog.md`)
- [ ] **Bundna discipliner:** Ring of Tremere och (M)Thaumaturgy-skapade artefakter har ingen aktion i katalogen; inte heller artefaktaktioner som (M)Thaumaturgy gett permanent (`grantedArtifactActions`) (K15).
- [ ] **Martinelli's Ring** ska ta bort Dementation så länge man bär den (gd:395).
- [ ] **(M)Presence-stealth** ska vara den valda aktionens; observationen läser idag `def.stealth` (0) (K9).
- [ ] **Känd information i målval:** när motorn vet vad en spelare garanterat vet (kartvyn), sortera kända mål "i samma stad" överst (K3).
- [ ] **Regelbokens rubrik "Bottles wealth of the camarilla"** (gd:1047) ska vara Bottomless Wealth. "Presens"/"Pressens" och "Visisetude" är också felstavade.
- [ ] **Dold aktör per aktion:** Gustaf 2026-11-19: vissa actions har en gömd aktör (man får veta att något hänt men inte vem, om man inte lyckas med en rullning), och det skiljer sig mellan actions. Regelboken säger inte vilka. Lägg ett fält på `ActionDefinition` (t.ex. `actorHidden`) i katalogen och låt observationen (`observersOfAction`) läsa det, när listan över vilka actions det gäller finns.

### Olösta designfrågor från actionkatalogen (väntar på lead game designer)
Designern är inte tillgänglig live (Gustaf 2026-11-19). Motorn bygger på det provisoriska valet tills vidare.
- [ ] **Unresolved: mål "i samma stad" (K3).** Ska dropdownen för Attack!, Diablerie, Dominate m.fl. lista alla vampyrer och minions (provisoriskt, läcker inga positioner) eller bara de spelaren vet är där?
- [ ] **Unresolved: (M) Presence (K9).** Får den utföra andra sekters faction actions utan titelkrav? Provisoriskt ja.
- [ ] **Unresolved: Thaumaturgy bas (K10).** Får man ge vilken disciplin som helst, eller bara en man själv har? Provisoriskt vilken som helst.
- [ ] **Unresolved: upprepade val (K11).** Får Anarch Revolt, Build on the Master's Kingdom och Organize Resistance välja samma effekt flera gånger? Provisoriskt ja.
- [ ] **Unresolved: not-fixed-actions** (`docs/engine/not-fixed-actions.md`): Wait and Strike, Dementation, (M) Dementation, Investigate, Investigate Eye, Troublemaker, Orders from the Top, Crown of Malkav och Hunt for Me ska byggas om så att de kan lösas utan GM.
- [ ] **Unresolved: missions är borttagna ur spelet** (Gustaf 2026-11-19). Recruit an Archon, Archon-loyalty (gd:332) och Justicar-VP behöver nya regler.
- [ ] **Unresolved: Chimerstry och (M) Chimerstry** byggs om.

### Olösta designfrågor från effekterna (väntar på lead game designer)
Beslut i `docs/decisions/effects.md`, kod i `packages/engine/src/effects/`.
- [ ] **Unresolved: Bleed i okontrollerad stad (E6).** gd:1138 ger 2D10×5 i egen domän och 1D10×5 i "another vampire's domain". Provisoriskt 1D10×5 i alla städer som inte är ens domän, även okontrollerade. — `bleed` i `src/effects/index.ts`
- [ ] **Unresolved: tak för bleed (E7).** Gäller "can't gain more than the city's blood flow" alla bleeds? Provisoriskt ja (Bleed the Enemy, Aaron's Feeding Razor m.fl.). — `bleedCity` i `src/effects/blood.ts`
- [ ] **Unresolved: Picky eater (E8).** Bara aktionen Bleed, och staden tappar hela beloppet medan spelaren får 10 mindre? Provisoriskt ja. — `bleedPenalty` i `src/effects/index.ts`
- [ ] **Unresolved: controller i torpor (E10).** Får man stadens blood flow i torpor? Provisoriskt ja. — `payCityIncome` i `src/effects/income.ts`
- [ ] **Unresolved: Hide och Rule of Three (E15).** Hide säger +5 stealth men Rule of Three max +3 per källa. Gustaf 2026-11-19: behåll +5 tills vidare, men fråga designern om det var avsikten. Rule of Three gäller actions enligt gd:532 (Protean-exemplet). — `hide` i `src/effects/index.ts`

- [ ] **Unresolved: Hunt roll vid lika (E24).** Ordlistan säger "If the score is higher than the hunted vampires or minions stealth". Provisoriskt: jägarens D4 + intercept måste vara strikt högre än målets D4 + stealth; lika misslyckas. — `huntRoll` i `src/effects/hunt.ts`
- [ ] **Unresolved: Archon-loyalty utan missions (E33).** Archons tappar en counter varje rond "unless the Justicar has completed a mission", men missions är borttagna. Provisoriskt tappar de alltid en, så en start-Archon bränns efter rond 3 om Justicaren inte gör The Master's Will. Behöver ny regel. — `archonLoyaltyPhase` i `src/effects/minions.ts`
- [ ] **Unresolved: när Loyal to the Prince/Camarilla Loyal kontrolleras (E32).** Provisoriskt i fas 4b, och en dold Archbishop förklädd till Prince behåller sin Primogen. — `minionAllegiancePhase` i `src/effects/minions.ts`
- [ ] **Unresolved: Burn the Weak! och egna minions (SB4).** "every minion in that city" medan Shovelhead säger "non-sabbat minions". Provisoriskt alla minions, även Sabbats egna. — `burnTheWeak` i `src/effects/sabbat.ts`
- [ ] **Unresolved: exponerad Archbishop och städerna (SB7).** "lose their disguise and the title that goes with it": behåller Archbishopen sina städer? Provisoriskt ja; staden blir en Sabbat-stad. — `callACrusade` i `src/effects/sabbat.ts`
- [ ] **Unresolved: Call a Crusade!s två Lvl 2-minions (SB7).** Vilken typ? Provisoriskt väljer spelaren Ghoul, Harpy eller Eye för var och en. — katalogen (`call_a_crusade`) och `callACrusade`
- [ ] **Unresolved: Esbat "X2,D10s" (SB8).** Provisoriskt 2·X D10 (X = basens level). Alternativ: X × (2D10). Samma väntevärde, olika spridning. — `esbat` i `src/effects/sabbat.ts`
- [ ] **Unresolved: Build the Base för exponerad Archbishop (SB3).** "a city that belongs to the same sect that matches your disguise": utan förklädnad, provisoriskt Sabbat-städer (eller befintlig bas). — `buildTheBase` och katalogen
- [ ] **Unresolved: basens stealth vid flera målstäder (SB2).** Spreading the Truth of Cain: provisoriskt lägsta level bland städerna. — `sabbatBaseStealthBonus` i `src/effects/sabbat.ts`
- [ ] **Unresolved: hur hittar andra en Sabbat-bas? (S25)** Provisoriskt: genom att se en basaktion (Build the Base, Esbat …) eller med Sabbat Interrogations. Prophecy of madness (Malkavian) ska också kunna ge "sabbat baser" när den byggs. Ser de leveln? Provisoriskt leveln när de hittade den. — `revealSabbatBases` i `src/round/resolve.ts`
- [ ] **Unresolved: Sabbat bases döps om till "Sabbat Schemes".** Kortet säger att designern byter namn; samtidigt heter extra-actions redan "Sabbat schemes" i 2.0. Gränssnittet säger "Sabbat base" och "Sabbat schemes" tills designern bestämt sig. — `packages/web`
- [ ] **Unresolved: Sabbat Interrogations (E31).** Får Archonens spelare veta om det fanns en bas, och får Sabbat veta att någon slog mot basen? Provisoriskt: spelaren får utfallet, Sabbat ser bara basens nya level i sin vy. — `sabbatInterrogations` i `src/effects/minions.ts`

## Minions (hittat under `docs/engine/minions-plan.md`)
- [ ] **Hunt roll-modifiers** saknas i `huntRoll`: Apex predators (+1), Animalism (+3 D4, bästa), Gangrel eye (omslag +1), Pumping Heart (−2 i egen domän), Orb of Ulain, (M)Obfuscate (nästa jakt misslyckas). Byggs med strid (steg 3).
- [ ] **Strid för minions (steg 3):** Bodyguard, Guard the Master, Archons Attack, Hide the Master, och traits Meek (kan inte vinna mot vampyrer) och Trained (+2 strength mot minions). Minion mot minion hoppar över förhandlingen.
- [ ] **Förlorad stad (steg 5):** den som tappar en stad (Anarch Revolt med 5 counters nu, Conquer m.fl. senare) ska få stadens blood flow nästa rond och tappa titeln om det var den enda staden. `takeCity` i `src/effects/territory.ts` skickar bara `city_lost`. — hittad under: Anarchs-kortet
- [ ] **MS 0 och Stability 0 från Anarch-aktioner:** Anarch Revolt och Organize Resistance kan sänka masquerade till 0, Anarch Sabotage stability till 0. Masquerade violation och problem skapas inte än (steg 7, problemtabell). — hittad under: Anarchs-kortet
- [ ] **Follow Them och andra förflyttningar:** Dominate, Expansion, Second Tradition m.fl. ska anropa (Anarch Highway och Anarch Revolt gör det sedan Anarchs-kortet) `triggerFollowers` (eller `relocatePlayer`) när de byggs.
- [ ] **Elysium-röster:** specialen ger "+1 vote in the Ivory Tower" men röstningen läser den inte än.
- [ ] **Följarens förflyttning observeras inte** (E28). Ska den som är i staden se Archonen komma?

### Olösta designfrågor från Artifacts-fliken (väntar på lead game designer)
Plan i `docs/ui/artifacts-tab-plan.md`, beslut S24 och V20–V21.
- [ ] **Unresolved: "in possession of" och minions.** Ger Look for Artifacts och Keep an Eye on Them även artefakter som målets minions bär? Provisoriskt nej, bara vampyrens egna. — `learnArtifactsOf` i `packages/engine/src/state/knowledge.ts`
- [ ] **Unresolved: (M) Auspex "learn the location of up to 5 artifacts".** Bara staden, eller också vem som bär den? Provisoriskt bäraren (spelare, minion, eller staden om den ligger där). — `learnArtifactHolder`, används när (M) Auspex byggs (effektsteg 4)
- [ ] **Unresolved: avslöjar en sedd artefaktaktion vilken artefakt det är?** Provisoriskt ja: den som ser aktionen ser artefaktens namn och vet att utföraren har den (V21).
- [ ] **Unresolved: Vestment of Vileness.** Zombien syns i player stats ("Players will still see the minion"). Ska andra därmed veta vem som har Vestment? Provisoriskt nej, ägaren visas som Unknown.

## Effekter (hittat under `docs/engine/effects-plan.md`)
- [ ] **Informationsaktioner ska skriva artefaktkunskap:** Look for Artifacts (vid lyckad hunt roll) och Keep an Eye on Them (frågan om artefakter) ska anropa `learnArtifactsOf`, (M) Auspex "locate" ska anropa `learnArtifactHolder` för varje namngiven artefakt (S24). Effekterna är stubbar tills hunt roll finns (steg 3–4). — hittad under: Artifacts-fliken
- [ ] **Blood för förlorad stad:** "If you lose control of a city you will gain the city's full blood flow at the start of the next round" (gd:521–522). Byggs när något kan byta controller (steg 5).
- [ ] **Summon the Storm** ska ge storm *från nästa rond*. `SeaRegion.storm` har bara `untilEndOfRound`, så en storm som sätts under ronden blockerar Sail redan samma rond. Behöver en startrond (eller en OngoingEffect som sätter stormen i fas 2). Byggs med Summon the Storm (steg 2).

- [ ] **Klanregler som väntar på strid** (steg 3): Assassins, Brujah debate (−10 på faction actions, staplas, golv 0), Frenzy, More beast than man, och Flesh artists utlösare (`killMinion` med `killer`). Se `docs/engine/clan-rules-plan.md`.

## Spelarens gränssnitt (hittat under Royal Privileges i UI)
- [ ] **Obsession och Prophecy syns inte i gränssnittet.** `PlayerView.me.obsession` finns men visas inte (passar i vampyrpanelen efter PR #24), och `prophecy`, `madness_moved`, `clan_blood_lost`, `clan_income` och `necromancers_ghoul` saknar en nyhetsvy. — hittad under: Clan Boons & Curses
- [ ] **Bild på vampyren i Artifacts-fliken** (Trello-kortet): visar namnet tills det finns porträtt. — hittad under: Artifacts-fliken
- [ ] **Royal Privileges förbrukas även när de inte ger en action.** Motorn (`royalPrivilegesSpent`) drar det begärda antalet även om ett tak (torpor, Invite to the Camarilla) gör att de inte ger någon action. UI:t stoppar plus-knappen vid `maxUseful` och varnar, men motorn borde kanske klampa mot taket. Logikfråga till Gustaf.
- [ ] **Inlämnade Royal Privileges vid omladdning.** När serverporten returnerar en inlämnad lista måste den också returnera `royalPrivilegesToSpend`, annars visar panelen 0. Hör till serverkopplingen.

## Spelservern (hittat under `docs/backend/server-plan.md`, beslut P1–P26)
- [x] **GM-gränssnitt i webben.** GM-vyn för startade kampanjer (G1–G12, `docs/ui/gm-view-plan.md`); lobbyn byggs i GM-setup-tråden. Konton skapas fortfarande med `scripts/gm.ts`.
- [ ] **GM-rättelser är ett litet set** (G4): blood, VP, stad, stadsvärde, controller. Saknas: minions (flytta, bränna, ge), artefakter, torpor, problems/specials. Lägg till när ett verkligt fel kräver det.
- [ ] **GM-verktyget på kommandoraden** har inte granskningen (`close`, `approve`); bara `resolve`.
- [ ] **Pausad upplösning (strid) kan inte återupptas.** `gm_resolve` sparar `RoundResolution` och sätter ronden till `suspended`, men det finns ingen operation för interrupt-svar och `continueResolution`. Byggs med combat (B6).
- [x] **Automatisk upplösning vid deadline** (M10): klart 2026-12-13, pg_cron → `round_tick` (RT1–RT6 i `docs/decisions/round-timer.md`).
- [ ] **Realtime i stället för polling** (P6). Kräver en tabell per spelare som får läsas, t.ex. en "ny rond"-signal utan innehåll.
- [ ] **Content per kampanj** (B4): server och klient använder `DEFAULT_CONTENT`.
- [ ] **Invites:** spelare kopplas med e-post av GM (`gm_assign`). Den gamla `invites`-tabellen används inte.
- [ ] **Osparat utkast mellan omladdningar:** bara den inlämnade listan finns kvar. Ett halvfärdigt utkast försvinner.
- [ ] **Gamla tabeller i Supabase** (`characters`, `rounds`, `actions`, `combats` m.fl.) och funktionerna `submit_action`, `gm_advance_round`, `create_campaign_with_gm` används inte och läcker via RLS om de fylls. Ta bort eller stäng när Gustaf ok:at.
- [ ] **Migrationerna från juni 2026** finns bara i projektet (`supabase_migrations.schema_migrations`), inte som filer. Hämta in dem så att `supabase db reset` fungerar lokalt.
- [x] (klart 2026-12-13, RT7) **Deadline syns inte på första sidan** (gapanalysen 2A/11). Servern skickar `window.deadline` i `screen`, men UI:t visar den inte.
- [ ] **Latent fel i `ActionComposer`:** text-steget anropar `onDone` två gånger (rad ~98). Ingen action har text-parametrar just nu (Chimerstry är borttagen), så det går inte att återskapa i gränssnittet. Kontrollera när en text-action kommer tillbaka.
- [x] **Gå med i en kampanj med en vampyr från kontot** (lobbyn, K12): byggt 2026-12-02, P21–P26 (`docs/backend/campaign-lobby-plan.md`).
- [x] **Lobbyn i GM-gränssnittet:** byggt 2026-12-06 (P27–P29, `docs/backend/campaign-setup-plan.md`): titlar, karta, startstäder, artefakter och start i webben.
- [x] **Spara GM:s kartor för återanvändning:** byggt 2026-12-13 (P31): karta från en annan kampanj där man är GM, och ladda ner/ladda in kartfil.
- [ ] **Kartbibliotek i databasen** (namngivna mallar per GM, delade mallar): inte byggt, kräver en migration. P31 täcker det med tidigare kampanjer och kartfiler; bygg om GM:erna saknar det.
- [x] **Kartredigeraren har ingen ångra-knapp:** byggt 2026-12-13 (P30), Undo/Redo för hela utkastet. Sparar fortfarande inte automatiskt; "Save setup" sparar allt.
- [x] **GM kan inte ta bort en spelare utan titel ur lobbyn:** "Remove" (`gm_kick`) i uppsättningen, 2026-12-13 (P34).
- [x] (klart 2026-12-13, RT7: startsidan pollar `campaigns`) **Startsidan märker inte när kampanjen startar:** spelaren i lobbyn får ladda om sidan (texten säger det).
- [ ] **Byte av vampyr flyttar spelaren sist i lobbyn** (`lobby_choose` = lämna + gå med), och ordningen bestämmer player-id vid start. Ingen spelpåverkan som vi vet, men om player-id-ordning får betydelse: behåll platsen vid byte.
- [ ] **Lösenordsåterställning och e-post** kräver egen SMTP i Supabase (P20). Tills dess: admin byter lösenord i dashboarden.
- [ ] **Självregistrering är öppen för alla som hittar sidan** (P20), och alla kan skapa kampanjer (P32, tak 10 i lobbyläge). Inför skarp drift: CAPTCHA i Supabase Auth om skräpkonton blir ett problem.
- [ ] **Spelaren kan inte lämna en kampanj själv** (bara GM tar bort). Och en GM i en startad kampanj kan bara lägga till GM:er bland befintliga medlemmar (`gm_set_role`), inte i GM-vyn i webben. — hittad under: inbjudningslänkar (P34–P36)
- [ ] **Inbjudningslänken gäller tills GM byter eller stänger av den** (ingen utgångstid). Lägg till utgångstid om länkar sprids. — hittad under: inbjudningslänkar (P35)
- [x] **GM utan spelare har ingen vy i webben** (P18): "Open GM view" (G1).

## Chattar (in-game chat, 2026-12-02)

- Automatiska sektkanaler (Camarilla/Anarch/Sabbat) och "All players" enligt planen §5 är inte byggda (C14). Sabbat-kanalen måste följa dold identitet. — hittad under: chattarna
- Combat-chattar följer `Combat.attacker/defender`. Ska minions som hjälper till (`assistingMinions`, Bodyguard) också få vara med i chatten? Inte nu: bara de två sidorna. — hittad under: automatiska combat-chattar (C15)
- Ringklockan kan också ersätta rondpollingen (`useRoundWatcher`): servern ringer när ronden löses. — hittad under: chattarna
- Chattens skrivfält hamnar delvis under skärmkanten på låga fönster (layouten för `.main-area`). — hittad under: chattarna

## Rondens klocka (2026-12-13)

- [ ] **Notis när en rond löses eller deadline närmar sig:** ingen mejlserver. Ringklockan (Realtime) kunde pinga spelarna när `round_tick` löst en rond. — hittad under: rondens klocka
- [ ] **En rond som väntar på GM (`held`) syns bara i GM-vyn:** GM får ingen signal om att automatisk upplösning stannade (rättelser som inte går ihop, strid). Kunde visas på startsidan för GM. — hittad under: rondens klocka
