# Plan: Sabbat (Trello-kortet "Sabbat")

**Datum:** 2026-12-06
**Regler:** Google Doc "Vampire the long night 2.0", avsnitten *THE SABBAT*, *Sabbat schemes*, *Sabbat actions* och *Archbishops* (VP). Kontrollerat mot 2.0.
**Beslut:** SB1–SB10 i [`docs/decisions/effects.md`](../decisions/effects.md), S25 i [`state.md`](../decisions/state.md), V22 i [`views.md`](../decisions/views.md).

## Kortet

1. Spelare kan bli tilldelade rollen Sabbat, eller skapa en Sabbat-vampyr och få en förklädnad (annan titel) i kampanjen.
2. Sabbaten behöver ett system för att fördela sina extra Sabbat-actions (schemes) och bygga Sabbat-baser i andra städer. ("Sabbat bases" ska döpas om till "Sabbat Schemes" av designern; koden heter fortfarande `bases`.)
3. Sabbaten ser sina baser på kartan, och andra spelare som hittar dem ser dem också.

## Vad som redan fanns

- Punkt 1: Archbishop med förklädnad (Prince/Baron) i karaktärsbyggaren, lobbyn och GM:s `assign-title` (`characters/build.ts`, `characters/lobby.ts`, R6, M6). Inget nytt behövs.
- Schemes i motorn (C2, R5): `Submission.sabbatScheme`, `agreedSabbatScheme`, budgeten. Saknades: servern tog inte emot det och gränssnittet hade ingen kontroll.
- Baser i state (`state.sabbat.bases`, S17) och i Sabbat-spelarnas vy. Aktionerna fanns i katalogen men var stubbar.

## Byggt i den här PR:en

**Motorn** (`packages/engine/src/effects/sabbat.ts`):
- Effekter för Sabbat Sabotage, Build the Base, Burn the Weak!, Spreading the Truth of Cain, Shovelhead Attack!, Esbat, Call a Crusade! och Conquer in the Name of Cain!.
- Basernas effekter: +X stealth på Sabbat faction actions mot staden (i `observeAction`), 5 blood per base-level till alla Sabbat-spelare i fas 5c, och "räknas som granne" (Conquer).
- Archbishop-VP som går att räkna nu: 1 VP per bränd minion som en spelare utanför Sabbat ägde (Burn the Weak!, Shovelhead), Shovelheads 2 VP, Esbats VP-läge.
- Hittade baser (S25): den som ser en basaktion (Build the Base, Esbat …) eller gör Sabbat Interrogations mot en bas sparar det i `knowledge.sabbatBases`. Kartan visar basen så länge samma bas finns kvar (V22).
- Katalogen: Conquer in the Name of Cain! följer 2.0 (Cost 15, Stealth +0); Call a Crusade! väljer typ för de två Lvl 2-minionerna.

**Servern:** `submit` tar emot `sabbatScheme` och `screen` lämnar tillbaka det.

**Gränssnittet:** "Sabbat schemes"-rutan i actionpanelen (bara för Sabbat), basen som romb med level på kartan och raden "Sabbat" i Cities/stadsdialogen.

## Inte med (väntar på andra steg)

- Expose the Sabbat! och Investigate the Sabbat är Justicar-aktioner; Justicars finns inte i V1.
- Fight for Control (fas 4a) för staden som Conquer in the Name of Cain! contestar: effektsteg 5. VP "3 till alla Sabbat när en Archbishop tar en stad" hör dit.
- Strid och torpor (effektsteg 3): Diablerie-VP, "burn a member of the inner circle" (10 VP), "−2 VP till alla Archbishops om en Sabbat sänds i torpor av Camarilla".
- Masquerade violations (effektsteg 7): "+2 VP om en violation triggas i en icke-Sabbat-stad".
