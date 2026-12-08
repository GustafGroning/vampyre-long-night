# Beslut: Anarchs och Barons (AN)

Trello-kortet "Anarchs" (2026-12-06): "Spelare ska kunna skapa Barons med sina egna actions tillgängliga." Att skapa en Baron gick redan (karaktärsskapandet, lobbyn); det som saknades var att Anarch- och Baron-aktionerna gjorde något. Plan: `docs/engine/anarch-plan.md`. Koden: `packages/engine/src/effects/anarch.ts` och `territory.ts`.

Reglerna lästa i Google Doc:et "Vampire the long night 2.0" 2026-12-06 (The Anarchs, Barons, Anarch actions, A baron starts with, The Cities). De stämmer ord för ord med `docs/rules/game_design.txt` för de här delarna. Provisoriska val som designern måste bekräfta är märkta ⏸️ och står också i `BACKLOG.md`.

## AN1. Anarch Highway
**Beslut:** Upp till två egna minions flyttar till en stad som är granne till var och en av dem. Kontrollen görs igen vid upplösning (K4). En minion som inte kan flytta (bränd, inte granne längre) hoppas över; aktionen misslyckas och återbetalas bara om ingen kunde flytta. Varje förflyttning triggar Follow Them.

## AN2. Anarch Free Press
**Beslut:** Stadsmodifier +2 intercept som gäller resten av ronden (`expiresAfterRound` = ronden). Senare aktioner samma rond observeras med det nya värdet (M18).

## AN3. Anarch Mission
**Beslut:** Extra minionaktionen godkänns redan av utkastanalysen (`grantsMinionAction`, missionen måste stå före i listan). Effekten kollar bara att minionen fortfarande är spelarens.

## AN4. Anarch Sabotage
**Beslut:** −1 Stability eller −1 Intercept permanent, aldrig under 0, som Ghoul Sabotage. Ett problem vid Stability 0 skapas inte än (ingen problemtabell, se `not-fixed-actions.md`).

## AN5. Anarch Revolt: ordning
**Beslut:** Stadens Stability måste vara ≤ 1 när aktionen *löses* (annars misslyckas den och återbetalas). Ordningen: lägg en revolt counter (publikt), gör valen i ordning `choice1`…`choiceN` (N = antal counters, högst ett val per counter), ge vampyren 1 VP, och sänk stadens masquerade med 1. Samma val får väljas flera gånger (K11). "Gain 2 Ghouls or Harpies" är två val i katalogen.

## AN6. Anarch Revolt: dold information ⏸️
**Beslut:**
- *Bränn minions:* D4 per minion i staden vars ägare *synligt* är Camarilla eller Sabbat (förklädnaden räknas för en dold Archbishop, annars skulle revolten avslöja den). NPC-minions räknas inte. Slaget > minionens effektiva level = bränd. Ägaren får veta vilken minion och slaget; den som revolterar får bara antalet brända.
- *Driv ut controllern:* gäller bara om controllern står i staden när revolten löses. Hen tappar D100 blood direkt (högst det hen har) och flyttas i fas 4b till en slumpad grannstad (seedad), om hen fortfarande står där. Den som revolterar får inte veta om controllern var där.

## AN7. Ta en stad med 5 revolt counters ⏸️
**Beslut:** Revolten räknas som att "ta" staden (gd: Taking a city), fast staden inte var contested först. Den nya controllern får VP en gång per stad (`scoredCities`): Baron 6, Prince 8, Archbishop 3 till varje Sabbat-medlem. Titeln är spelarens riktiga, så en dold Archbishop ger Sabbat 3 VP var. Revolt counters nollställs, blood flow −10 permanent, influence nollställs. Gemensam hjälpare `takeCity` i `src/effects/territory.ts` som Conquer, Fight for Control m.fl. ska använda (steg 5).
**Inte byggt än (steg 5):** den som förlorar staden ska få stadens blood flow nästa rond och tappa titeln om det var hens enda stad.

## AN8. Flytta dit och contesta
**Beslut:** Vampyren flyttar till staden (triggar Follow Them). Är staden någon annans blir vampyren contestant (publikt). En egen eller okontrollerad stad contestas inte. Det som gäller medan staden är contested (ingen blood flow i 5a) finns redan; −1 Stability/−1 MS per rond, kostnaden och Fight for Control byggs i steg 5.

## AN9. Organize Resistance
**Beslut:** Minionen måste vara spelarens och stå i domänen när aktionen löses, annars misslyckas den. X = minionens effektiva level då. Varje val kollas för sig: "Anarch city" = stadens controller är synligt Anarch, "city you control" = spelaren är controller. Ett ogiltigt val hoppas över (står i eventet), resten görs. Gain blood: +50 i fas 5c och −1 masquerade i staden.

## AN10. Specialer från Organize Resistance
**Beslut:** Specialen läggs på som en `CityFeature` (samma nyckel som startuppgraderingen). En stad kan inte ha samma special två gånger; valet hoppas då över.

## AN11. Specialerna som gratisaktioner ⏸️
**Beslut:** Anarch political hub ("Every round name a city, +/- 1 stability") och Anarch free press ("At the start of the round gain a lvl 1 Ghoul or Eye") kräver ett val varje rond. De är gratisaktioner (`political_hub`, `free_press_recruit`): kostar inget och ingen action point, högst en per stad och rond, stealth 0, och syns bara i menyn för den som kontrollerar en stad med specialen (krav `citySpecial`). Den som tar över staden får specialen. Minionen från Free Press kommer när aktionen löses i fas 3a, inte vid rondens start, och glömmer man aktionen blir det ingen minion den ronden.
**Anarch Stronghold** (+2 på stridstärningen) har ingen effekt förrän strid byggs (steg 3).

## AN12. Baron-VP vid rondens start
**Beslut:** I fas 2c får varje Baron 1 VP per kontrollerad stad utöver den första. Gäller spelarens riktiga titel, så inte en dold Archbishop förklädd till Baron ("they don't score VP in the same way").
