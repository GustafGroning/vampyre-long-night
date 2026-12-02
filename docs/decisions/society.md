# Beslut: Vampiric Society (SOC)

Debatter och röstning, Trello-kortet "Vamperic society" (2026-12-02). Plan: `docs/engine/society-plan.md`. Koden: `packages/engine/src/society/`. Reglerna lästa i Google Doc:et "Vampire the long night 2.0" (avsnitten The Ivory Tower, VP and how to get them, Buy votes) 2026-12-02. Provisoriska val med designerfrågor står också i `BACKLOG.md`.

## SOC1. Debatter som data
**Beslut:** En debatt är en mall (`DebateTemplate` i `content.debates`) med 2–4 alternativ. Varje alternativ har en författad `text` och en lista effektprimitiver (`action_cost`, `city_stat`, `blood`, `vp`). Alternativet lagras i state med `effect: { effects: [...] }`. Motorn genererar läsbara effektrader (`describeOption`) som spelaren ser i `DebateView.options[].effectLines`. `Debate.text` (valfri) är debattens inledning.
**Motivering:** SPEC B11 och Part C #9: nya debatter ska vara en dataändring. Spelaren ska kunna läsa exakt vad ett alternativ gör (kortet), och raderna kan inte glida isär från effekterna eftersom de räknas fram ur dem.

## SOC2. Biblioteket är provisoriskt
**Beslut:** Regeldokumentets enda debatt, Camarilla Segregation, finns ordagrant (`fromRulebook: true`). Tre platshållare (A Tithe for the Tower, The Masquerade Slips, Control of the Ports) är byggda av samma primitiver och märkta `fromRulebook: false`.
**Motivering:** Utan fler debatter vore det samma debatt varje rond. Designern får ersätta dem (BACKLOG).

## SOC3. En debatt per rond, lottad
**Beslut:** `ensureDebate` skapar rondens debatt när ronden öppnar: i `startGame(state, content)` för rond 1 och i fas 5d för nästa rond. Mallen dras med `deriveSeed(state.seed, 'debate', round)` bland mallar som inte använts i kampanjen; när alla använts dras bland alla. `startGame` utan content skapar ingen debatt (äldre anrop och tester).
**Motivering:** Spelet ska gå utan GM. Kampanjens seed är dold, så ingen kan förutse nästa debatt. Ett GM-val per rond är en senare funktion (BACKLOG).

## SOC4. Röster lämnas in med listan
**Beslut:** `Submission.votes` (`optionId -> antal`). Tillgängliga röster = skenbar titel (V18) + Elysium-specials i egna städer + 1 per 10 blood i listans Buy Votes (även via (M)Presence). `analyzeDraft` ger `votes { debateId, available, used }` och felet `invalid_votes` (fler röster än man har, okänt alternativ, negativt tal, röster utan debatt), så klient och server är överens. Vid upplösning (fas 1a) sparas rösterna dolt i `Debate.votes`, klampade till det spelaren faktiskt har när listan normaliserats: en struken Buy Votes ger inga röster, och överskottet tas från alternativen bakifrån i alternativordning (`clampVotes`). Röstfel stryker aldrig entries.
**Motivering:** Regeln: "When a camarilla vampire writes their actions they must also declare how they vote." Röster delas fritt mellan alternativ.

## SOC5. Debatten avgörs i fas 2b; kostnader gäller från nästa rond
**Beslut:** Fas 2b (event effects) räknar rösterna och utför vinnarens effekter. `blood`, `vp` och `city_stat` sker direkt. `action_cost` blir en `OngoingEffect` (`society:action_cost`) som gäller från nästa rond i `rounds` ronder (`null` = permanent). Rondens egna kostnader är redan betalda i 1a och ändras inte.
**Motivering:** Rösterna lämnas in samma rond som de räknas, så resultatet syns i rondens rapport (som i playtestloggen: "The ivory tower has forced you to spend 25 blood …"). Att ändra redan betalda kostnader vore rörigt och oförutsägbart.

## SOC6. Effekter träffar efter skenbar sekt och titel
**Beslut:** `VampireFilter` (sekter, uteslutna sekter, titlar) och stadens sekt (`citySect`) läses efter skenbar identitet. En förklädd Archbishop betalar och röstar som den Prince den låtsas vara.
**Motivering:** Samma princip som V18 för röster. Annars skulle en effekt avslöja den dolda Sabbat.

## SOC7. Inner Circle-VP
**Beslut:** Vinner ett alternativ med `innerCircleVp` får varje Inner Circle-medlem +1 VP (ledger `debate:inner_circle`). Varje mall har minst ett sådant alternativ (testat).
**Motivering:** "In every Debate in the Ivory Tower both Inner circle members will always have one option that gives them 1VP." Tolkat som ett gemensamt alternativ (BACKLOG).

## SOC8. Lika röster
**Beslut:** Flest röster vinner. Lika (även 0–0) avgörs med seedad lottning bland de lika (`phase/2b_event_effects/debate/<id>`). Eventet `debate_resolved` säger `tie: true`.
**Motivering:** Regeln säger inget; lottning gynnar ingen sida (BACKLOG).

## SOC9. Vad spelaren ser
**Beslut:** `debate_resolved` är publikt med totalsiffror och vinnare. `Debate.votes` stannar dolt; `DebateView.myVotes` visar bara egna röster. `PlayerView.societyEffects` listar debatternas kostnadseffekter som gäller nu eller senare, publikt för alla. `actionCost` lägger på dem utifrån vyn. Blood- och VP-effekter går som privata events (`society_blood`, `society_vp`) till de som träffas; stadsändringar som publikt `society_city_stat`.
**Motivering:** "When a debate has been resolved it will be revealed how many votes each option got but not who voted for what." Debattutfall är publika, så effekterna är det också (löser BACKLOG-punkten om världseffekter för just debatter).

## SOC10. Stadsstats klampas
**Beslut:** `city_stat` klampas till 0..`cityStatMax` för stability och masquerade, och till ≥ 0 för intercept och blood flow. En masquerade-sänkning startar inte någon violation; det sköts av masquerade-reglerna när de byggs.
