# Vampiric Society: debatter och röstning

Trello-kortet "Vamperic society" (2026-12-02):

- Spelare ska kunna se vad som röstas på.
- Spelare ska kunna välja och rösta på alternativen.
- Spelare ska kunna se vilka effekter från tidigare röstningar som just nu påverkar spelet.
- Spelare ska kunna se resultat från tidigare omröstningar.
- Spelare ska kunna läsa om vad de olika alternativen har för effekter.

## Regler (Google Doc "Vampire the long night 2.0", kontrollerat 2026-12-02)

Avsnittet "The Ivory Tower" (Camarilla) och "Buy votes":

- Varje rond presenteras en **Debate** med 2–4 alternativ. Röster deklareras tillsammans med aktionerna. Rösterna får delas mellan alternativ.
- Röster = titel: No title 1, Prince 2, Justicar 3, Inner Circle 4. **Buy votes**: +1 röst per 10 blood för ronden, kostar ingen action. Elysium-special: +1 röst till stadens controller per Elysium.
- Efter upplösningen visas antalet röster per alternativ, inte vem som röstade på vad.
- Inner Circle: i varje debatt har Inner Circle alltid ett alternativ som ger dem 1 VP utöver övriga effekter.
- Replacement-debatt när Inner Circle/Justicar förlorar titeln: inte i scope (Justicars finns inte i V1).
- Dokumentets enda exempel är **Camarilla Segregation** (två alternativ). Något debattbibliotek finns inte.

Gustafs beslut 2026-11-19 (V18): Ivory Tower byggs om till **Vampiric Society** där alla sekter röstar. Doc:et säger fortfarande "Ivory Tower" och "camarilla vampire", det är känt.

## Design (provisoriska val, beslut SOC1–SOC10 i `docs/decisions/society.md`)

**Motor (`packages/engine/src/society/`)**

- `library.ts`: debattmallar som data (`content.debates`). Effekter som primitiver: `action_cost`, `city_stat`, `blood`, `vp`. Varje alternativ har en författad `text` och motorn genererar effektrader (`describeEffect`) som spelaren läser.
- `schedule.ts`: `ensureDebate(state, content)` skapar rondens debatt med seedad slump (`deriveSeed(seed, 'debate', round)`), helst en mall som inte använts. Körs i `startGame` (rond 1) och i 5d när ronden räknas upp.
- Röster lämnas in i `Submission.votes` (`optionId -> antal`). `analyzeDraft` räknar `votes.available` (titel + Elysium + Buy Votes i listan) och flaggar för många röster eller okänt alternativ (`invalid_votes`).
- Fas 1a: rösterna sparas dolt i `Debate.votes` efter att listan normaliserats, klampade till det spelaren faktiskt har (en struken Buy Votes ger inga röster).
- Fas 2b (event effects): debatten räknas. Vinnaren = flest röster; lika = seedad lottning bland de lika. Totalsiffror och vinnare är publika (event `debate_resolved`). Omedelbara effekter (blood, VP, stadsstats) sker direkt; kostnadsändringar på aktioner gäller från nästa rond, eftersom rondens kostnader redan är betalda i 1a.
- Bestående effekter ligger som `OngoingEffect` med nyckel `society:action_cost`, publika i `PlayerView.societyEffects`. `actionCost` lägger på dem, så klientens utkast och serverns 1a räknar lika (K1).
- Inner Circle-VP: vinner ett alternativ med `innerCircleVp` får varje Inner Circle +1 VP (ledger `debate:inner_circle`).

**Server**: `submit` tar `votes`; rondens status returnerar dem.

**Webben**: fliken "Vampiric Society": aktuell debatt med alternativ, text och effektrader, röstväljare per alternativ (räknare mot tillgängliga röster), aktiva effekter med hur länge de gäller, och tidigare debatter med röstsiffror och vinnare. Rösterna skickas med listan när spelaren trycker Confirm i actionpanelen.

## Utanför scope (BACKLOG)

- Replacement-debatter.
- GM-verktyg för att välja eller skriva debatt per rond.
- Ett riktigt debattbibliotek från designern (bara exemplet i doc:et är designerns; resten är platshållare).
