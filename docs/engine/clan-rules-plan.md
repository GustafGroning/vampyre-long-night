# Klanernas boons och curses (effektsteg 7, del 1)

Trello-kortet "Clan Boons & Curses: frågor till designern" (2026-12-06). Regeltext: Long Night 2.0, "THE CLANS". Jakob svarade på kortets frågor 2026-12-03; svaren står i kortet och är inarbetade i besluten CL1–CL14 (`docs/decisions/effects.md`).

## Läge före

6 av 28 fungerade: Healers and scholars, Bloodlust, A cursed kiss, Monstrous, The broken pyramid, Picky eater.

## Byggt nu (17)

| Klan | Trait | Var | Beslut |
|---|---|---|---|
| Ventrue | Ventrue wealth (+10/rond) | fas 5c, `effects/clans.ts` | CL2 |
| Ministry | Decadence (−5/rond) | fas 4b | CL10 |
| Ministry | Seduction (Eye/Archon −1 intercept) | `view/audience.ts`, hunt roll | CL12 |
| Gangrel | Apex predators (+1 hunt) | hunt roll | CL12 |
| Ravnos | Master thieves (+1 stealth på Steal an artifact) | observation i fas 3a | CL12 |
| Ravnos | A need for speed (−5 utan Move/Sail) | fas 4b | CL10 |
| Nosferatu | Always listening (+1 intercept) | runt aktionens resolve | CL12 |
| Salubri | Hated by kindred (en Give/rond) | utkastanalysen | CL8 |
| Toreador | Socialites (faction actions −5) | `actionCost` | CL7 |
| Toreador | Obsession (artefakt, −10) | `createGameState` + fas 4b | CL5 |
| Tremere | Blood mage (enda Thaumaturgy gratis) | utkastanalysen | CL6 |
| Tzimisce | Bound by earth (−10 utanför domänen) | fas 4b, domän utan titel = ingen | CL3, CL10 |
| Lasombra | Over ambitious (ingen Trifle) | fas 1a sparar, analysen spärrar | CL4 |
| Lasombra | Masters of shadows (vald aktion Undetectable) | extra val på Oblivion, fas 1a, observation | CL9 |
| Malkavian | Madness of prophecy (25 % flytt) | fas 4b | CL11 |
| Malkavian | Prophecy of madness (en uppgift/rond) | fas 4b | CL13 |
| Hecata | Necromancers (Lvl 1 Ghoul när en minion dödas) | `killMinion` | CL14 |

Flesh artist (Tzimisce) är kopplad i `killMinion`, men ingen aktion som dödar en annan spelares minion finns före strid.

## Väntar på strid (effektsteg 3)

Assassins (ambush +2), Brujah debate (vunnen strid: faction actions −10, staplas, golv 0), Frenzy (25 % attack), More beast than man (ingen negotiate efter förlust), Flesh artist-utlösaren (strid som bränner minions).

## Gränssnittet

Inget nytt i `packages/web` i denna PR. Masters of shadows-valet är ett vanligt `entry`-val som actionpanelen redan kan visa, och analysen visar entryn som Undetectable. Obsession och Prophecy-händelser syns inte än: obsessionen finns i `PlayerView.me.obsession` (kan visas i vampyrpanelen när PR #24 är mergad) och eventen saknar en nyhetsvy (BACKLOG).
