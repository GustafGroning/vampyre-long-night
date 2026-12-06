# Klanernas boons och curses (effektsteg 7, del 1)

Trello-kortet "Clan Boons & Curses: frågor till designern" (2026-12-06). Regeltext: Long Night 2.0, "THE CLANS". Jakob svarade på kortets frågor 2026-12-03; svaren står i kortet och är inarbetade i besluten E34–E47 (`docs/decisions/effects.md`).

## Läge före

6 av 28 fungerade: Healers and scholars, Bloodlust, A cursed kiss, Monstrous, The broken pyramid, Picky eater.

## Byggt nu (17)

| Klan | Trait | Var | Beslut |
|---|---|---|---|
| Ventrue | Ventrue wealth (+10/rond) | fas 5c, `effects/clans.ts` | E35 |
| Ministry | Decadence (−5/rond) | fas 4b | E43 |
| Ministry | Seduction (Eye/Archon −1 intercept) | `view/audience.ts`, hunt roll | E45 |
| Gangrel | Apex predators (+1 hunt) | hunt roll | E45 |
| Ravnos | Master thieves (+1 stealth på Steal an artifact) | observation i fas 3a | E45 |
| Ravnos | A need for speed (−5 utan Move/Sail) | fas 4b | E43 |
| Nosferatu | Always listening (+1 intercept) | runt aktionens resolve | E45 |
| Salubri | Hated by kindred (en Give/rond) | utkastanalysen | E41 |
| Toreador | Socialites (faction actions −5) | `actionCost` | E40 |
| Toreador | Obsession (artefakt, −10) | `createGameState` + fas 4b | E38 |
| Tremere | Blood mage (enda Thaumaturgy gratis) | utkastanalysen | E39 |
| Tzimisce | Bound by earth (−10 utanför domänen) | fas 4b, domän utan titel = ingen | E36, E43 |
| Lasombra | Over ambitious (ingen Trifle) | fas 1a sparar, analysen spärrar | E37 |
| Lasombra | Masters of shadows (vald aktion Undetectable) | extra val på Oblivion, fas 1a, observation | E42 |
| Malkavian | Madness of prophecy (25 % flytt) | fas 4b | E44 |
| Malkavian | Prophecy of madness (en uppgift/rond) | fas 4b | E46 |
| Hecata | Necromancers (Lvl 1 Ghoul när en minion dödas) | `killMinion` | E47 |

Flesh artist (Tzimisce) är kopplad i `killMinion`, men ingen aktion som dödar en annan spelares minion finns före strid.

## Väntar på strid (effektsteg 3)

Assassins (ambush +2), Brujah debate (vunnen strid: faction actions −10, staplas, golv 0), Frenzy (25 % attack), More beast than man (ingen negotiate efter förlust), Flesh artist-utlösaren (strid som bränner minions).

## Gränssnittet

Inget nytt i `packages/web` i denna PR. Masters of shadows-valet är ett vanligt `entry`-val som actionpanelen redan kan visa, och analysen visar entryn som Undetectable. Obsession och Prophecy-händelser syns inte än: obsessionen finns i `PlayerView.me.obsession` (kan visas i vampyrpanelen när PR #24 är mergad) och eventen saknar en nyhetsvy (BACKLOG).
