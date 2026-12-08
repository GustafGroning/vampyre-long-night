# Beslut: aktionernas effekter

**Datum:** 2026-11-19
**Status:** Fattade av Claude. Designfrågor (märkta ⏸️) står som unresolved i `BACKLOG.md`, eftersom lead game designern inte är tillgänglig live; motorn använder valet här tills vidare. Övriga är provisoriska standardval; ändra raden här och koden i `packages/engine/src/effects/` om du vill annorlunda.
**Plan:** [`docs/engine/effects-plan.md`](../engine/effects-plan.md) · **Bygger på:** [`catalog.md`](catalog.md), [`round.md`](round.md), [`views.md`](views.md)

## Snabböversikt: de beslut som påverkar spelet mest

| # | Fråga | Valt |
|---|---|---|
| E6 ⏸️ | Bleed i en stad som inte är någons domän (okontrollerad)? | 1D10×5, som "annan vampyrs domän". |
| E7 ⏸️ | Gäller taket "inte mer än stadens blood flow" alla bleeds? | Ja, också Bleed the Enemy, Aaron's Feeding Razor m.fl. |
| E8 ⏸️ | Picky eater: vilka bleeds, och tappar staden hela beloppet? | Bara aktionen Bleed. Staden tappar hela, spelaren får 10 mindre. |
| E10 ⏸️ | Får en controller i torpor stadens blood flow? | Ja. |
| E15 ⏸️ | Hide ger +5 stealth, men Rule of Three säger max +3 per källa. | Hide får hela +5. |

---

## E1. Effekter ligger separat från katalogen
**Beslut:** Effekterna ligger i `src/effects/` som `EFFECTS[actionId] = { resolve, resume? }` och läggs på katalogens definitioner med `withEffects` i `ACTION_CATALOG`. `stubbedActionIds()` listar aktioner som saknar effekt.
**Motivering:** Katalogen räknas från spelarens vy och används av klienten; effekterna läser hela state vid upplösning. Att hålla dem isär gör gränsen tydlig och visar vad som återstår för definition of done.

## E2. Effektevents går bara till den agerande spelaren
**Beslut:** Events som beskriver utfallet (`moved`, `bled`, `income_pending`, `city_income`, `bleed_income`, `other_income`) har standardpubliken: den agerande spelaren (M18). Andra får veta att aktionen gjordes via `action_observed` (V12) och ser publika följder i vyn (t.ex. stadens blood flow, V5).
**Motivering:** Utfallet (tärningar, belopp) är inte något observatören ser: "they might notice the effects of the action" (gd:925) gäller publika värden.

## E3. Förflyttningen kontrolleras vid upplösning
**Beslut:** Move, Sail, minionernas Move/Sail och Archon Movement kontrollerar målet mot var utföraren är när entryn löses. Går det inte (inte grannstad, för långt, storm, ingen gemensam havsregion) misslyckas entryn och kostnaden återbetalas.
**Motivering:** K4 och gd:95.

## E4. Sail och storm
**Beslut:** Sail kräver att båda städerna är hamnar och delar minst en havsregion som inte har storm denna rond (`storm.untilEndOfRound >= round` = storm). Delar de flera regioner räcker det att en är lugn.
**Motivering:** gd:1184 "move to any other port city that shares the same sea region. You can't sail in a sea region with a storm."

## E5. Archon Movement
**Beslut:** Högst två steg längs grannskap (kortaste väg), som i katalogen (K19). Mellanstaden spelar ingen roll.

## E6. Bleed utanför domänen ⏸️
**Beslut:** Bleed ger 2D10×5 i egen domän (`domainCityIds`) och 1D10×5 i alla andra städer, även okontrollerade.
**Motivering:** gd:1138 nämner bara "your domain" och "another vampire's domain". En okontrollerad stad är ingen domän; att ge 1D10×5 där är det försiktiga valet. Designfråga i BACKLOG.

## E7. Bleed sänker stadens blood flow resten av ronden, med tak ⏸️
**Beslut:** En bleed lägger en `CityModifier` (`bloodFlow`, −belopp, `source: bleed:<entryId>`, gäller ronden ut). Beloppet kapas vid stadens kvarvarande blood flow (efter tidigare bleeds samma rond). Taket gäller alla aktioner som bleedar, inte bara Bleed. Spelaren får beloppet i fas 5b. Utgångna stadsmodifiers tas bort i fas 5d.
**Motivering:** gd:895 (Bleed-nyckelordet), gd:1138 ("You can't gain more blood than the city's blood flow"). Att bara Bleed skulle ha taket vore konstigt, eftersom blood flow inte kan bli negativ. Designfråga i BACKLOG.

## E8. Picky eater ⏸️
**Beslut:** Ventrues curse ("Get −10 blood on every Bleed action", gd:845) gäller bara aktionen Bleed. Staden tappar hela beloppet; spelaren får 10 mindre (lägst 0).
**Motivering:** Texten säger "Bleed action". Bleed the Enemy är en minionaktion och Aaron's Feeding Razor en artefaktaktion. Designfråga i BACKLOG.

## E9. Stadens inkomst (fas 5a)
**Beslut:** Controllern får stadens nuvarande blood flow (efter rondens bleeds). Contested städer ger ingen inkomst (gd:507). En bränd controller får inget.
**Motivering:** gd:955 "gain the cities current blood flow".

## E10. Controller i torpor ⏸️
**Beslut:** En controller i torpor får sina städers blood flow och sin väntande inkomst.
**Motivering:** Regelboken säger bara att en vampyr i torpor inte kan contesta eller få VP (gd:513, gd:927). Designfråga i BACKLOG.

## E11. Väntande inkomst
**Beslut:** Inkomst från aktioner samlas i `RoundResolution.scratch.income` per spelare och betalas i 5b (bleeds) och 5c (övrigt). En spelare som bränts under ronden får ingen inkomst.
**Motivering:** gd:95 "income comes at the start of the next round" och gd:955–957. Scratch är JSON och överlever en paus för strid (M11).

## E12. (M)Presence kör den valda aktionens effekt
**Beslut:** (M)Presence löser den valda faction actionens effekt med samma entry (valen ligger i samma params, K9). Är den valda aktionen en stubb löses (M)Presence utan effekt.

## E13. Monstrous
**Beslut:** Nosferatus curse ("The Move action costs +5 blood", gd:804) läggs på vampyrens Move i katalogen. Minionernas Move påverkas inte.
**Motivering:** "The Move action" är vampyrens personal action.

---

## Steg 2 (2026-11-19)

## E14. Personliga buffar gäller ronden ut
**Beslut:** Watchful Eyes (+1 intercept), In the Shadows (+1 stealth), Blood for Blood (+1 strength) och Hide (+5 stealth) lägger en `StatModifier` med källan `action:<id>` som gäller till slutet av ronden. Aktioner senare samma rond observeras och jagas med den nya staten (M18). Buffen gäller vampyren, inte dess minions.
**Motivering:** "for this turn" (gd:1141–1147, gd:1176).

## E15. Hide och Rule of Three ⏸️
**Status:** Gustaf 2026-11-19: behåll +5 tills vidare; frågan till designern står kvar i BACKLOG.
**Beslut:** Hide ger hela +5 stealth (`ignoresRuleOfThree`).
**Motivering:** Rule of Three säger "never more than +3 in any stat from any single source" (gd:529–531), men Hide säger uttryckligen +5. Den specifika regeln får gå före den allmänna; annars vore Hide bara +3. Designfråga i BACKLOG.

## E16. Get a Minion
**Beslut:** Minionen hamnar i vampyrens stad, får `acquiredRound` = ronden (ingen upkeep den ronden, gd:217) och ett genererat namn ("Ghoul 7"). The broken pyramid (Tremere-curse, gd:832) stoppar Lvl 3 redan i katalogen och igen vid upplösning.
**Motivering:** Regeln säger inte var minionen hamnar; vampyrens stad är det naturliga. Namnet saknar regel; gränssnittet kan låta spelaren byta namn senare.

## E17. Bestow Gifts
**Beslut:** +1 level på en egen minion, högst 3 (högst 2 för The broken pyramid). Är minionen inte längre spelarens, eller redan på max, misslyckas aktionen.

## E18. Awaken: vem och var
**Beslut:** Man väcker sig själv i torpor, eller en annan vampyr som är i torpor i samma stad när aktionen löses. Annars misslyckas aktionen. Salubri (Healers and scholars, gd:817) ger två ticks på målet. Vid `required` ticks blir vampyren aktiv.
**Motivering:** gd:1170.

## E19. Vad målet för Awaken får veta
**Beslut:** Målet får `torpor_progress` (ticks, krav, vaken) men inte vem som väckte. Den som väckte får `awaken_done` utan målets progress.
**Motivering:** Torpor är dolt (V4); att avslöja aktören skulle gå förbi Awakens stealth (+3).

## E20. Control the Masquerade är permanent
**Beslut:** Control the Masquerade ändrar stadens permanenta `masquerade`, inte en modifier.
**Motivering:** Regeln anger ingen tidsgräns.

## E21. Masquerade violation lagas vid 5
**Beslut:** När Control the Masquerade gör stadens effektiva masquerade 5 tas en aktiv violation bort, med ett publikt event.
**Motivering:** gd:915 "until the masquerade violation has been mended by giving the city that triggered the violation 5/5 MS". Violation är publik (V5/V6).

---

## Minions (2026-11-27)

Källa: Long Night 2.0, MINIONS. Plan: [`docs/engine/minions-plan.md`](../engine/minions-plan.md).

## E22. Vilka minionaktioner som löses nu
**Beslut:** Alla minionaktioner som inte kräver strid har effekt: Sabotage, Partner in Crime, Move the Master, Suicide Mission, Hide and Spy, Keep an Eye on Them, Build on the Master's Kingdom, Follow Them, Sabbat Interrogations och The Master's Will, plus Recruit a Primogen. Bodyguard, Guard the Master, Archons Attack och Hide the Master väntar på strid och Diablerie (steg 3). Suicide Mission räknas som automatisk: "The GM rolls a D4" är ett seedat slag, inget GM-omdöme.

## E23. Rekryteringskostnad
**Beslut:** Kostnaden är typens pris för leveln (Get a Minion, Recruit a Primogen). A cursed kiss (Hecata) lägger på +10 blood. The broken pyramid (Tremere) stoppar Lvl 3 även för Recruit a Primogen.
**Motivering:** "Recruiting a minion costs +10 blood" gäller all rekrytering. Byggt här i stället för i steg 7 eftersom det sitter i rekryteringskostnaden.

## E24. Hunt roll ⏸️
**Beslut:** Jägaren slår D4 + sin intercept, målet D4 + sin stealth. Jakten lyckas om jägarens summa är strikt högre; lika misslyckas. Slagen görs med entryns delström (M9), jägaren först. Modifiers från klaner, discipliner och artefakter är inte med än (BACKLOG).
**Motivering:** Ordlistan "Hunt": "If the score is higher than the hunted vampires or minions stealth your action can continue." Designfråga i BACKLOG (lika, och att meningen säger "stealth" fast målet också slår).

## E25. Ghoulens Sabotage är permanent
**Beslut:** −1 stability (lägst 0) eller −1 intercept (lägst 0) på stadens permanenta värde, i minionens stad.
**Motivering:** Ingen tidsgräns i regeln, samma som Control the Masquerade (E20).

## E26. Partner in Crime
**Beslut:** Resten av ronden får varje vampyraktion spelaren gör +X stealth (X = ghoulens effektiva level), om ghoulen och vampyren är i samma stad när aktionen observeras. Bonusen gäller bara aktionens stealth, inte vampyrens stealth mot hunt rolls, och bara aktioner efter ghoulens aktion. Flera ghouls räknas var för sig (Rule of Three per ghoul). Ligger i `scratch.partnerInCrime`.
**Motivering:** "Increases the stealth of each action you performed by +X … the rest of the turn, if you are in the same city."

## E27. Hide and Spy
**Beslut:** Eyen får +2 stealth och +2 intercept (källa `action:hide_and_spy`) som går ut efter nästa rond. Nästa rond får minionen inte agera: katalogen ger `minion_resting` och upplösningen stoppar entryn. Spärren känns igen på modifiern (`minionIsResting`), så inget nytt fält i state behövs.

## E28. Follow Them
**Beslut:** Gäller resten av ronden. Är målet inte i Archonens stad när aktionen löses händer inget. Varje förflyttning av målet via Move, Sail, minionernas Move, Archon Movement eller Move the Master flyttar Archonen dit, och dess egna följare efter. Archonens spelare får `follow_triggered` utan `playerId`/`entryId`, så att eventet inte avslöjar vems aktion som flyttade målet. Följarens förflyttning observeras inte separat.

## E29. Keep an Eye on Them
**Beslut:** Hunt roll mot den namngivna vampyren. Är den inte i Eyens stad räknas det som en misslyckad jakt med exakt samma event, så att svaret inte avslöjar var den är. Tärningarna loggas bara för GM. Svaren: blood just då (efter rondens betalningar), artefakterna vampyren bär (inte de som dess minions bär), och om dess VP är strikt högre än ens egen. En misslyckad jakt ger ingen återbetalning.

## E30. Build on the Master's Kingdom
**Beslut:** Antalet val är minionens effektiva level när aktionen löses. Stability och masquerade stannar vid 5 (masquerade 5 lagar en violation, E21). Intercept och influence har inget tak. Elysium, Camarilla Order och Secure Haven läggs som specials (`PRIMOGEN_SPECIALS`) och får byggas flera gånger (K11). Elysiums röst och de andra specialernas skydd läses när röstningen, Troublemaker och Attack byggs.

## E31. Sabbat Interrogations ⏸️
**Beslut:** Basen i minionens stad tappar en level, en Lvl 1-bas förstörs; utan bas får staden −1 stability. Archonens spelare får veta vilket som hände.
**Motivering:** Stability är publik, så spelaren kan ändå se om staden tappade stability; att säga vilket utfallet blev läcker inget nytt. Designfråga i BACKLOG (får Sabbat veta vem som gjorde det).

## E32. Loyal to the Prince och Camarilla Loyal ⏸️
**Beslut:** I fas 4b bränns en Primogen vars ägare inte har effektiv titel Prince och skenbar sekt Camarilla, och en Archon vars ägare inte har effektiv titel Justicar. En dold Archbishop förklädd till Prince behåller sin Primogen. NPC-ägda och brända ägares minions bränns.
**Motivering:** Regeln säger inte när kontrollen görs; slutet av ronden låter en Prince som går Anarch eller ger bort en Primogen se följden samma rond. Att bränna en dold Archbishops Primogen skulle avslöja förklädnaden.

## E33. Archon-loyalty utan missions ⏸️
**Beslut:** I fas 4c tappar varje Archon en loyalty counter, även den rond den rekryterats, och bränns vid 0. Inget stoppar det, eftersom missions är borttagna ur spelet (Gustaf 2026-11-19). The Master's Will ger +3.
**Motivering:** "At the end of every round they lose one loyalty counter unless the Justicar has completed a mission." Utan missions gäller huvudregeln. En start-Archon lever alltså 3 ronder om Justicaren inte gör The Master's Will (30 blood). Designfråga i BACKLOG.

## E34. Level up = Grow in Power, flera köp i en aktion (Trello "EXP")
**Beslut:** Vampyren levlar under kampanjen med aktionen Grow in Power, som regelboken säger (gd:1167, 2.0: "Get 1 EXP for every 50 blood spent. Spend the EXP as you make this action."). Spelaren väljer i entryn hur många uppgraderingar (`count`) och sedan varje uppgradering (`upgrade_1` …) med disciplin där det behövs (`discipline_1` …). Kostnaden är 50 blood (`rules.bloodPerExp`) gånger summan av uppgraderingarnas EXP. Samma uppgraderingar, kostnader och max +3 per stat som vid skapandet (`content.expUpgrades`); taket 12 EXP räknar skapandets EXP (`exp.spentTotal`). `exp.unspent` används inte: EXP sparas aldrig.
**Motivering:** Regeltexten låter en Grow in Power köpa flera uppgraderingar. Ett eget level up-steg i ronden (kortets förslag, som builds i Diplomacy) är en designändring och står som öppen fråga i BACKLOG.

## E35. Alla uppgraderingar syns i valet, med skäl när de inte går
**Beslut:** `ParamOption.disabledReason`: alternativet visas men går inte att välja och räknas inte som giltigt värde (`optionValues`). Grow in Power visar alla sex uppgraderingarna med "N EXP, X blood" och regeltexten; de som inte går (taket, max +3, inga discipliner kvar, plats för senare köp i samma aktion) är gråade med skälet. Tidigare Grow in Power-entries i listan räknas in (`statusBeforeEntry`).
**Motivering:** Kortet: "En spelare ska kunna se vilka alternativ de har när de spenderar EXP."

## E36. Köpen kontrolleras igen vid upplösning; allt eller inget
**Beslut:** Effekten (`effects/growInPower.ts`) går igenom köpen i ordning mot vampyrens state just då. Går något köp inte, eller räcker poolen inte till My treasure, misslyckas hela aktionen och blood återbetalas (C11). En disciplin som lärs tidigare i samma aktion får bemästras (som K7 vid skapandet). Stat-köpen läggs som permanenta modifiers med källa `exp:<key>`, samma källa som vid skapandet, så att max +3 räknas över hela kampanjen.
**Motivering:** Spelaren ska aldrig betala för en uppgradering den inte får.

## E37. My treasure under kampanjen
**Beslut:** Artefakten dras seedat ur kampanjens artefaktpool (`holder: pool`, utan artefakter som kräver ett val, K14) och bärs av vampyren. Bara spelaren får veta vilken (event `exp_spent`). Andra ser bara att Grow in Power gjordes, om de ser aktionen.
**Motivering:** Samma pool som startartefakterna (characters/setup.ts).

---

## Inner Circle (2026-12-06)

Källa: Long Night 2.0, "Only inner circle members can perform the following actions" och VP-avsnittet "Inner circle". Trello-kortet "Inner Cirkel". Kod: `packages/engine/src/effects/innerCircle.ts`. Bottomless Wealth byggdes i steg 1 (inkomst 250 i 5c; förbudet mot förflyttning ligger i utkastanalysen, `movement_forbidden`).

## IC1. Reward Loyalty
**Beslut:** Titeln läses som omvärlden ser den när aktionen löses. En Prince får +1 royal privilege direkt (kan spenderas från nästa rond, eftersom spenderingen anges vid inlämning). En Justicar får 50 blood i fas 5c. Är målet varken Prince eller Justicar då misslyckas aktionen och kostnaden återbetalas. Målet får veta vad det fick (`loyalty_reward_received`), inte av vem, och dess inkomstpost saknar entry-id. En dold Archbishop förklädd till Prince belönas som en Prince.
**Motivering:** "Royal favor" i regeln = royal privilege (enda Prince-resursen med det namnet). 2.0:s rondordning lägger "income from other sources" i slutet av ronden. Att inte avslöja givaren följer Awaken (E19): aktionen har Stealth +1, så den är tänkt att kunna döljas. Designfråga i BACKLOG.

## IC2. Fifth Tradition
**Beslut:** Står utföraren i en Camarilla-stad (stadens skenbara sekt, M3) när aktionen löses, ser hen resten av ronden varje aktion som controllern av den staden och av varje angränsande Camarilla-stad skulle se via stadens intercept (startstad, destination och målstäder, samma regel som `controllerSees` i `view/audience.ts`). Det gäller oavsett om staden har en aktiv controller. Städerna låses när aktionen löses (utföraren kan flytta efteråt). Gäller bara aktioner som löses efter Fifth Tradition, som Partner in Crime (E26). Annars misslyckas den och kostnaden återbetalas. Ligger i `scratch.fifthTradition`.
**Motivering:** Motorn har ingen historik över vad en controller "skulle ha sett" tidigare i ronden; observationen räknas i ögonblicket (M18). Designfråga i BACKLOG (hela ronden eller resten).

## IC3. Punish Treason
**Beslut:** Målet måste vara skenbart Camarilla när aktionen löses (en dold Archbishop förklädd till Camarilla kan straffas, så inget avslöjas). I fas 4b tappar målet 25 blood, högst ner till 0, och bara en gång per rond även om flera Inner Circle straffar det. Målet får `treason_penalty` utan givare. Ett mål i torpor tappar också blood; ett bränt gör inte det.
**Motivering:** "at the end of the round" = fas 4b (player end effects). "A vampire can only lose blood as a result of this action once per round."

## IC4. Pardon
**Beslut:** Målet måste ha en blood hunt när aktionen löses, annars misslyckas den. I fas 4b tas blood hunten bort med ett publikt event `blood_hunt_cancelled`. Inner Circle får benåda sig själv.
**Motivering:** Aktionen är Can't be hidden och blood hunts är publika i vyn (`bloodHunt` på varje spelare). Regeln utesluter inte en själv; katalogen tillät det redan (`includeSelf`).

## IC5. +3 VP varannan rond
**Beslut:** M20: i fas 2c i rond 2, 4, 6 och 8 får varje Inner Circle (sann titel, inte bränd) +3 VP med regeln `title:inner_circle` i ledgern. Startens 3 VP bokförs redan vid skapandet (`start`).

## IC6. Inte byggt här
Replacement-debatter när en Inner Circle förlorar titeln eller bränns, Sabbats 10 VP för att bränna en Inner Circle (väntar på strid, steg 3), Signet of King Saul (artefakt, steg 6) och ett Inner Circle-stronghold vid kampanjstart (Trello "GM kampanj set up") ligger i BACKLOG.

---

## Sabbat (2026-12-06, `src/effects/sabbat.ts`, plan `docs/engine/sabbat-plan.md`)

## SB1. Sabbat Sabotage är permanent ⏸️
**Beslut:** −1 masquerade (lägst 0) eller −1 intercept (lägst 0) på stadens permanenta värde. En violation triggas inte här; det hör till effektsteg 7.
**Motivering:** Samma som Ghoulens Sabotage (E25): ingen tidsgräns i regeln.

## SB2. Basernas löpande effekter ⏸️
**Beslut:** "+X stealth on all sabbat faction action targeting the city" gäller aktioner med krav på sekt Sabbat eller titel Archbishop, och läggs på aktionens stealth vid observationen (M18). Riktar aktionen sig mot flera städer (Spreading the Truth of Cain) gäller lägsta level, 0 om någon stad saknar bas. En bas som byggs i samma aktion räknas inte. Inkomsten är 5 blood per level summerat över alla baser, till varje Sabbat-spelare (sann sekt, även torpida, inte brända) i fas 5c, event `sabbat_base_income`. "Adjacent at all times" används av Conquer in the Name of Cain!; andra Sabbat-aktioner har inget grannkrav.

## SB3. Build the Base ⏸️
**Beslut:** Ny Lvl 1-bas om staden har förklädnadens sekt (skenbar sekt hos controllern), annars bara +1 level i en befintlig bas, högst 3. En exponerad Archbishop har ingen förklädnad och bygger i Sabbat-städer. Kontrolleras igen vid upplösning. Event `sabbat_base_built` till alla Sabbat-spelare.

## SB4. Burn the Weak! träffar alla minions ⏸️
**Beslut:** D4 för varje minion i staden med effektiv level ≤ basens, även Sabbats egna; D4 > level bränns. Ägaren får `minion_burned` utan att få veta vem.
**Motivering:** Texten säger "every minion", medan Shovelhead uttryckligen säger "non-sabbat". Designfråga i BACKLOG.

## SB5. Shovelhead Attack! ⏸️
**Beslut:** D4 per minion som inte ägs av en Sabbat-spelare (NPC-minions räknas). −2 stability och −2 masquerade permanent, −25 blood flow som modifier den här och nästa rond, 2 VP, basen till Lvl 1.

## SB6. Archbishop-VP för brända minions ⏸️
**Beslut:** 1 VP per minion som en spelare utanför Sabbat ägde och som bränns av Burn the Weak! eller Shovelhead Attack!. Gäller också dolda Archbishops. VP för strid, violations och erövrade städer väntar på effektsteg 3, 5 och 7.

## SB7. Call a Crusade! ⏸️
**Beslut:** Förklädnaden tas bort (`disguise = null`) och eventet `archbishop_exposed` är publikt. Titeln förblir Archbishop (4 actions), och vampyren **behåller sina städer**, som nu syns som Sabbat-städer. +250 blood i fas 5c, +1 action nästa rond (`actionBudgetModifiers`), och två Lvl 2-minions i vampyrens stad av typer spelaren väljer (Ghoul, Harpy eller Eye).
**Motivering:** "lose their disguise and the title that goes with it" säger inget om städerna, och Conquer/"captures another city" förutsätter att en exponerad Archbishop kan ha städer. Minionernas typ står inte i regeln; spelarens eget val räknas som automatiskt. Båda är designfrågor i BACKLOG.

## SB8. Esbat: 2X D10 ⏸️
**Beslut:** "Bleed it for X2,D10s" läses som 2·X D10 (X = basens level), med samma tak och Picky eater som andra bleeds (E7, E8). VP-läget bleedar staden ändå men ger ingen blood; VP = (det spelaren hade fått) / 20, avrundat nedåt.

## SB9. Conquer in the Name of Cain! ⏸️
**Beslut:** 2.0:s värden, Cost 15 och Stealth +0 (game_design.txt hade 100 och Can't be hidden). Bara exponerad Archbishop. Målet ska vara en grannstad eller en stad med Sabbat-bas, inte en egen stad. Vampyren flyttar dit och läggs till som contestant; själva striden om staden (fas 4a) byggs i effektsteg 5. Eventet `city_contested` är publikt (contest syns ändå på staden).

## SB10. Sabbat-baser som hittas ⏸️
**Beslut:** Se S25 och V22. Den som får `action_observed` för en löst Build the Base, Burn the Weak!, Spreading the Truth of Cain, Shovelhead Attack! eller Esbat hittar basen i målstaden (efter effekten). Sabbat Interrogations som sänker en bas ger också kunskap.

---

## Klanernas boons och curses (2026-12-06)

Trello-kortet "Clan Boons & Curses: frågor till designern" med Jakobs svar (2026-12-03). Regeltexten i Long Night 2.0 ("THE CLANS"). Plan: `docs/engine/clan-rules-plan.md`. Koden: `src/catalog/clans.ts` (listan) och `src/effects/clans.ts` (upplösningen). ⏸️ = provisoriskt, frågan står i BACKLOG.

## CL1. Klanreglerna slås upp på trait-nyckeln
**Beslut:** Reglerna frågar `clanHasTrait(content.clans, clan, '<key>')`, inte efter klanen. Testernas standardklan är Brujah, vars regler båda kräver strid och alltså inte påverkar blood eller stats.
**Motivering:** Content kan byta boon/curse utan kodändring. Med Ventrue som standard fick alla tester +10 blood per rond.

## CL2. Ventrue wealth i fas 5c
**Beslut:** +10 blood i fas 5c ("other income"), efter aktionernas inkomst. Gäller även i torpor, inte bränd.

## CL3. Domän utan titel
**Beslut:** En vampyr utan titel har ingen domän (`domainCityIds` = []). Justicar och Inner Circle: alla Camarilla-städer. Påverkar Bound by earth, Bleed (1D10 utanför domänen) och aktioner som väljer stad i domänen.
**Motivering:** Jakobs svar 2026-12-03. Tidigare var en titellös vampyrs domän dess kontrollerade städer.

## CL4. Over ambitious
**Beslut:** Fas 1a sparar `bloodAfterPayingLastRound` = blood direkt efter att aktionerna betalats (före upkeep). Nästa rond får en Lasombra inte använda Trifle om blood nu (i början av ronden, vid inlämning) är lägre. Fältet hette `bloodAtEndOfLastRound` och sattes aldrig; äldre sparade states saknar det och räknas som `null`.
**Motivering:** Jakobs svar: jämför blood efter betalning med blood i början av nästa rond.

## CL5. Obsession ⏸️
**Beslut:** Alltid en artefakt (`ObsessionTarget` har bara `artifact`). Dras seedat när kampanjen skapas: helst en artefakt som någon annan redan har (spelare, minion, NPC, stad), annars ur poolen, aldrig en egen. "Own" = vampyren eller en egen minion bär den. −10 i fas 4b annars. Finns inga artefakter blir obsessionen `null` och cursen gör inget.
**Motivering:** Jakob: "obsession alltid handlar om artefakter som finns i kampanjen". En poolartefakt kan vara nästan omöjlig att få tag i, därför i spel först.

## CL6. Blood mage
**Beslut:** Är listans enda Thaumaturgy-aktion (B eller M) en, kostar den ingen action point och använder inte rondens Trifle. Två eller fler: ingen är gratis via Blood mage (den första (B) kan fortfarande vara Trifle).

## CL7. Socialites ⏸️
**Beslut:** Faction actions kostar 5 mindre, aldrig under 0, efter debatternas ändringar. Gäller inte Give och Buy Votes, där kostnaden är blood som ges bort eller köper röster per 10. Brujah debate (−10, staplas per vunnen strid, golv 0) byggs med strid.

## CL8. Hated by kindred
**Beslut:** "Gift" i regeltexten är Give. En Salubri får högst en Give per rond; den andra är ett listfel (`max_per_round`).

## CL9. Masters of shadows ⏸️
**Beslut:** Rondens första Oblivion-aktion (B eller M) av en Lasombra får ett extra val: en annan egen vampyraktion i listan som blir Undetectable. Minionaktioner och aktioner som är Can't be hidden eller redan Undetectable går inte att välja. Gäller om Oblivion-entryn inte ströks i fas 1a, oavsett ordning i listan och om Oblivion sedan misslyckas.
**Motivering:** Jakob: spelaren väljer, inte en minionaktion. När valet görs och om Oblivion måste lyckas säger inte regeln.

## CL10. Blood-curses i fas 4b ⏸️
**Beslut:** Decadence −5, A need for speed −5, Bound by earth −10, Obsession −10, i fas 4b. Blood går aldrig under 0. A need for speed: en egen lyckad Move eller Sail räknas, inte att någon annan flyttar en; vampyrer i torpor drabbas inte (de kan inte flytta). Bound by earth gäller även i torpor.
**Motivering:** Jakob: "Bara Move actionen räknas" (svar på Dominate-frågan). Sail är också vampyrens egen förflyttning.

## CL11. Madness of prophecy
**Beslut:** I fas 4b, före blood-curserna: 25 % (seedad delström `madness/<spelare>`) att en aktiv Malkavian flyttas till en slumpad grannstad (landvägen). Bara spelaren får eventet.

## CL12. Stealth, intercept och hunt rolls ⏸️
**Beslut:**
- Always listening: efter en lyckad Obfuscate, (M)Obfuscate, Hide eller In the shadows får Nosferatun +1 intercept ronden ut. Staplas inte inom ronden.
- Seduction: Eye och Archon har −1 intercept när de observerar en aktion som Ministry-vampyren själv gör, och i hunt rolls mot vampyren.
- Apex predators: +1 på Gangrelns egna hunt rolls (som jägare).
- Master thieves: +1 stealth på Steal an artifact. Det finns ingen "Hunt for blood" i 2.0.

## CL13. Prophecy of madness ⏸️
**Beslut:** I fas 4b, efter allt annat, får varje Malkavian (inte bränd) en uppgift: först en kategori bland dem som har något att säga, sedan en uppgift. Kategorierna enligt Jakob: artefakter andra spelare bär (bara sådana spelaren inte redan vet om; blir kunskap i Artifacts-fliken), andra spelares position, andra minions position (owner, typ, level), Sabbat-baser, andra spelares blood, andra spelares VP, lyckade aktioner andra spelare gjort denna rond. Eventet `prophecy` går bara till Malkavianen.

## CL14. Minions som dödas: Necromancers och Flesh artist ⏸️
**Beslut:** `killMinion` bränner en minion som dödas av strid eller en annan effekt. Necromancers: ägaren får en Lvl 1 Ghoul i vampyrens stad, utan upkeep den ronden. Flesh artist: den som dödar en annan spelares minion får 10/20/30 blood efter level. Räknas inte som dödad: obetald upkeep, Primogen/Archon som lämnar (Loyal to the Prince, Camarilla Loyal, loyalty 0), Give och stöld. Idag dödar bara en misslyckad Suicide Mission; strid och Flesh artists utlösare kommer med effektsteg 3.
**Motivering:** Jakob: "if a minion is killed (av combat eller annan effekt)". Obetald upkeep skulle annars ge en gratis ghoul varje rond.
