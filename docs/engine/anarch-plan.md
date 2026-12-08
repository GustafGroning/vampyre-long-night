# Plan: Anarchs och Barons

**Datum:** 2026-12-06 · **Trello:** "Anarchs" ("Spelare ska kunna skapa Barons med sina egna actions tillgängliga") · **Beslut:** [`docs/decisions/anarch.md`](../decisions/anarch.md) (AN#)

## Research

- Reglerna lästa i Google Doc:et "Vampire the long night 2.0" (The Anarchs, Barons, Anarch actions, A baron starts with, The Cities). Ingen skillnad mot `game_design.txt` för de här delarna.
- Att skapa en Baron fungerade redan: `V1_CREATABLE_TITLES`, startpaketet i `content/titles.ts` (150 blood, 5 actions, minions, uppgraderingar med Anarch-specialerna), lobbyn och kampanjstarten.
- Alla sex Anarch/Baron-aktioner fanns i katalogen (val, kostnad, krav) men var stubbar i `stubbedActionIds()`.
- Contest, strid och "förlora en stad" (effektsteg 3 och 5) finns inte än.

## Vad som byggs

1. Effekter i `src/effects/anarch.ts`: Anarch Highway, Anarch Free Press, Anarch Mission, Anarch Sabotage, Anarch Revolt, Organize Resistance (AN1–AN10).
2. `src/effects/territory.ts`: `takeCity` (controllerbyte och VP för att ta en stad), som steg 5 kan återanvända (AN7).
3. Specialerna Anarch political hub och Anarch free press som gratisaktioner i katalogen, med nytt krav `citySpecial` (AN11).
4. Faser: Baron-VP för extra städer i 2c (AN12), utdrivning från revolten i 4b (AN6).
5. Demokampanjens Baron får Anarch political hub, så gratisaktionen syns i demoläget.
6. Tester i `packages/engine/test/effects/anarch.test.ts`.

## Utanför scope (BACKLOG / senare steg)

- Contestens livscykel och Fight for Control (steg 5), förlorad stad (blood nästa rond, titeln).
- Anarch Stronghold i strid (steg 3). Problem vid Stability 0 och masquerade violation vid MS 0 (steg 7).
- Inget nytt i gränssnittet: actionpanelen visar katalogens aktioner generiskt.
