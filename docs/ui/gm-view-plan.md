# GM-vyn (Trello-kortet "GM Vy")

Plan 2026-12-06. Beslut G1–G12 i `docs/decisions/gm.md`. Systertråden "GM kampanj set up" bygger GM:s del av lobbyn (före start); den här planen gäller kampanjer som har startat (stage `game`).

## Kortets krav

1. GM loggar in, ser kampanjerna hon hostar och öppnar en genom att klicka.
2. GM sätter upp omröstningar i Vampiric Society, gärna förberett för kommande ronder.
3. GM får en full genomgång av alla actions spelarna tagit under en rond och vad de resulterade i.
4. GM ser hur ronden spelat ut och kan rätta misstag innan nästa rond godkänns.
5. GM kan sparka spelare som beter sig illa.
6. GM kan följa hur strider spelar ut.

## Regler (Google Doc "Vampire the long night 2.0", läst 2026-12-06)

- GM löser alla actions och skickar ut news + personliga uppdateringar; spelet går 8 ronder.
- The Ivory Tower: varje rond en **Debate** med 2–4 alternativ; Inner Circle har alltid ett alternativ som ger 1 VP. Röster per titel + Buy votes. Bara totalsiffror avslöjas.
- Combat: standoff, charge, combat (D4 + strength), negotiation, press, combat ends (wounds 2D6). Motorn har bara skelettet (`Combat` i state, steg 3 i effektplanen). Strider kan alltså inte uppstå än; GM-vyn visar det som finns.
- Inget i doc:et om att sparka spelare eller om GM-rättelser; det är plattform (beslut nedan).

## Flöde för en rond (krav 3–4)

```
open ──gm_close_round──▶ closed (granskning) ──gm_approve──▶ resolved + nästa rond open
  ▲                          │
  └──────gm_reopen_round─────┘
```

- **Granskning är en förhandsvisning.** Upplösningen är deterministisk (state + listor + seed), så servern löser ronden på nytt vid varje `gm_preview` i stället för att spara ett halvfärdigt resultat. Inget når spelarna förrän `gm_approve`.
- GM:s rättelser sparas på ronden (`game_rounds.review`, jsonb): **strukna actions** (entry-id) och **justeringar** av resultatet (blood, VP, plats, stadsstats, controller), var och en med en anteckning. Förhandsvisningen och godkännandet kör samma kod: `resolveRound(state, listor, seed, { struck })` och sedan `applyGmAdjustments`.
- `gm_preview` fungerar också på en öppen rond (med listorna som de ser ut nu), så GM kan titta innan hon stänger.
- `gm_resolve` (CLI) finns kvar oförändrad: stäng + lös + spara i ett steg, utan granskning.

## Motorn (`packages/engine/src/gm/`)

- `ResolveOptions.struck`: entry-id som GM strukit. De tas bort innan listan normaliseras (så de inte tar budget) och loggas som `action_rejected` med `struck: true` och skälet "Struck by the GM".
- `applyGmAdjustments(state, round, adjustments, startSeq)`: ren funktion → ny state + events `gm_adjustment` (privat till den som påverkas; stadsändringar publika).
- `buildRoundRundown(state, submissions, events, content)`: per spelare varje rad i listan med action-namn, utförare, läsbara val (id → namn), status (resolved/failed/rejected/awaiting/not reached), skäl, återbetalning och alla events som hör till raden; plus rondens övriga events per fas.
- `describeEvent(state, event)`: generisk läsbar rad för ett event (kind + data med id översatta till namn).
- `gmPlayerSummary(state, content)`: blood, VP, plats, status, titel/förklädnad, minions, artefakter, för överblick och före/efter-jämförelse.
- Vampiric Society: `GameState.debateSchedule` (valfritt): mall per rond. `ensureDebate` tar schemats mall före lottningen. `scheduleDebate(state, round, template | null, content)` byter också rondens debatt om ronden är öppen. `validateDebateTemplate` kontrollerar egna debatter (2–4 alternativ, unika id, minst ett Inner Circle-alternativ, kända effekter).

## Servern

Nya operationer (alla kräver GM i kampanjen):

| op | Vad |
|---|---|
| `gm_overview` | Rond, fas, fönster, deadline, spelare (sann identitet, resurser, plats, inlämnat/låst, kopplad användare), städer, strider. |
| `gm_close_round` | open → closed (granskning). Spelare kan inte lämna in. |
| `gm_reopen_round` | closed → open, valfri ny deadline. Granskningen finns kvar. |
| `gm_preview` | Löser ronden med strykningar och justeringar, returnerar genomgång, före/efter och strider/avbrott. |
| `gm_review_save` | Sparar strykningar och justeringar (bara när ronden är stängd). |
| `gm_approve` | Löser + justerar + sparar (som `gm_resolve`), öppnar nästa rond. Misslyckas den stannar ronden stängd. |
| `gm_rundown` | Genomgång för en löst rond (sparade listor + events). |
| `gm_society` | Rondens debatt med röster hittills (från listorna), schemat, biblioteket. |
| `gm_schedule_debate` | Välj mall eller skriv egen debatt för en rond (nu eller senare), eller ta bort. |
| `gm_kick` | Tar bort en spelare ur kampanjen (medlemskapet). I lobbyn även titel och val. |


Ny migration `20261206120000_gm_view.sql`: `game_rounds.review jsonb`, `game_save_state` (state med versionskontroll, för schemat), `game_round_review_save`, `game_remove_member`, `game_load` returnerar `review`.

## Webben (`packages/web/src/gm/`)

- Startsidan: GM-kampanj i stage `game` får knappen "Open GM view" (även om GM saknar spelare). Lobbyn rör systertråden.
- `GmScreen` med flikar:
  - **Round**: status, deadline, vem som lämnat in; knappar Close for review / Reopen / Approve; förhandsvisningen (genomgång per spelare, strykning per rad, före/efter-tabell, justeringsformulär).
  - **History**: välj löst rond → genomgång.
  - **Players and cities**: sann identitet, resurser, kopplad e-post; Kick och "Give to player" (befintliga `gm_assign`); städerna med controller och värden.
  - **Society**: rondens debatt med röster hittills; schema per rond (välj mall eller skriv egen).
  - **Combats**: strider i state och avbrott i förhandsvisningen. Tomt tills strid byggs (steg 3).
- Läser bara serverns GM-svar (ingen motor i klienten för GM).

## Utanför

- Strid och "följa" en pågående strid i realtid: väntar på steg 3. Fliken finns och visar det som kommer.
- GM-chatt (combat chat): PR #25 (in-game chat).
- Lobbyn/setup: systertråden.
