# In-game chat: plan (2026-12-02)

Mål: chatten på hemsidan **ersätter Discord helt**. Spelare skapar egna chattar med varandra, GM kan skapa chattar, och GM kan läsa allt.

**Status 2026-12-02: byggd** enligt väg B, med Gustafs krav (dubblettregel, combat-undantag, GM skriver i alla chattar). Beslut och avvikelser från planen: `docs/decisions/chat.md` (C1–C15). Sektkanaler och "All players" är inte byggda (C14).

Gustafs beslut 2026-12-02: GM läser alla chattar (kritiskt), Discord behövs inte när chattarna finns, projektet stannar på Free.

Regler kontrollerade mot Google Doc:et "Vampire the long night 2.0" (läst 2026-12-02). Priser från Supabase officiella sidor samma dag. Supabase-organisationen "Vampire" ligger på **Free**-planen (läst via connectorn).

## 1. Vad reglerna säger

- Regelboken förutsätter textchattar ("any online forum where text chats can be set up ... Discord is recommended"). Kommunikation, allianser och lögner är kärnan i spelet.
- **The Information Rule**: inga skärmdumpar eller copy-paste av konversationer eller dold info till andra spelare, bara återberättande med egna ord (korta citat ok). Det är en social regel; systemet kan inte hindra den i fritext (SPEC B10 säger samma sak).
- **Combat chat**: GM skapar en chatt för de två stridande, 6 timmar att göra en deal (Stand-off). Blodbudet skickas som DM till GM.
- Dementation / Crown of Malkav ("screenshot from a random chat") är not-fixed och borta ur motorn, så motorn behöver inte läsa chattar i V1.
- SPEC B10 kräver: kanal för alla spelare, en per sekt (Camarilla, Anarch, Sabbat), ad-hoc- och combat-kanaler. Sabbat-kanalens medlemmar följer dold identitet. SPEC B9: realtidsleverans får aldrig skicka dold info till fel klient.

## 2. Supabase Realtime, kort

Realtime är en WebSocket-tjänst. Webbläsaren håller en öppen anslutning och prenumererar på "kanaler" (ett ämnesnamn, t.ex. `inbox:<user-id>`). Tre funktioner:

| Funktion | Vad den gör | Passar oss? |
|---|---|---|
| **Broadcast** | Skickar ett meddelande till alla som lyssnar på kanalen. Inget sparas. Kan skickas från klienten eller från servern via REST. Privata kanaler kräver en RLS-policy på tabellen `realtime.messages` ("Realtime Authorization"). | Ja, som "ringklocka". |
| **Presence** | Delad lista över vem som är online i en kanal. | Inte i V1. Visar vem som är online, vilket kan avslöja mer än man tror (t.ex. Sabbat-kanalen). |
| **Postgres Changes** | Skickar rader när en tabell ändras. Kräver att klienten har SELECT-rättighet via RLS på tabellen, och RLS kontrolleras per lyssnare och ändring. | Nej. Våra `game_*`-tabeller är bara för `service_role` med flit (all synlighet räknas av servern). Att öppna dem med RLS-policyer bryter den modellen. |

### Kostnad och kvoter (supabase.com/pricing, docs/guides/realtime/pricing, /limits, /manage-your-usage)

| | Free (nu) | Pro ($25/mån) |
|---|---|---|
| Samtidiga anslutningar (peak) | 200 | 500, sedan $10 per 1 000 |
| Realtime-meddelanden per månad | 2 miljoner | 5 miljoner, sedan $2,50 per miljon |
| Meddelanden per sekund | 100 | 500 |
| Edge Function-anrop per månad | 500 000 | 2 miljoner, sedan $2 per miljon |
| Paus vid inaktivitet | efter 1 vecka | aldrig |
| Över kvot | mejl + "grace period", sedan Fair Use-policyn. Inget kort finns, alltså ingen räkning. | Spend cap är på som standard, då ingen överdebitering. |

Räkning: en Broadcast = 1 meddelande + 1 per mottagare som lyssnar. Postgres Changes = 1 per lyssnare och ändring.

## 3. Uppskattning för en beta

Antaganden: 2 kampanjer à 6 spelare + GM = 14 konton. Varje konto har sidan öppen ~3 h/dag. 500 chattmeddelanden per dag totalt (mer än en livlig Discord-kampanj i den storleken), i snitt 3 mottagare.

| Väg | Anslutningar | Realtime-meddelanden/mån | Edge Function-anrop/mån |
|---|---|---|---|
| **A. Bara polling** av `game` var 10 s när sidan är öppen | 0 | 0 | 14 × 3 h × 360/h × 30 ≈ **450 000** (+ dagens rondpolling var 30 s ≈ 150 000) → **över Free-kvoten på 500 000** |
| **B. Realtime-ringklocka + hämtning via `game`** (rekommenderas) | ≤ 14 (kvot 200) | 500 × (1+3) × 30 ≈ **60 000** (kvot 2 miljoner, 3 %) | sändningar + hämtningar ≈ 500 + 2 000/dag ≈ **75 000** |
| C. Postgres Changes direkt på en chattabell | ≤ 14 | ≈ 45 000 | ≈ 15 000 |

Slutsats: polling är inte billigare här, den äter Edge Function-anrop. Realtime med Broadcast ryms med stor marginal i Free (cirka 3 % av meddelandena, 7 % av anslutningarna). Betan kostar 0 kr. Även 20 spelare som skriver flitigt hamnar runt 10–20 % av Free-kvoten. Den verkliga risken med Free är pausen efter en veckas inaktivitet, inte chatten. Projektet stannar på Free (Gustaf 2026-12-02).

## 4. Rekommendation: väg B, "ringklocka"

Meddelandena går aldrig genom Realtime. Realtime säger bara "du har något nytt", och innehållet hämtas via `game`, där servern redan avgör vad spelaren får se.

1. Spelaren skickar: `game` op `chat_send { campaignId, channelId, body }`. Servern kontrollerar att spelaren får skriva i kanalen (räknat från `GameState`), sparar raden i `game_chat_messages` (service_role-only, som övriga `game_*`).
2. Servern skickar en Broadcast via REST till varje mottagares privata kanal `inbox:<user-id>` med bara `{ campaignId, channelId }`. Ingen text, inget avsändarnamn.
3. Klienten prenumererar på sin egen `inbox:<auth.uid()>`. En enda RLS-policy på `realtime.messages`: man får bara läsa ämnet `inbox:` + sitt eget user-id. Inga speltabeller behöver öppnas. "Allow public access" stängs av i Realtime-inställningarna.
4. Vid ringning: `game` op `chat_list { campaignId, channelId, after }` hämtar nya meddelanden. Vid sidladdning och när fliken blir synlig: `chat_channels` med olästa-räknare.
5. Reservplan: om WebSocket tappas, polling var 60 s (samma mönster som `useRoundWatcher`). Spelet fungerar utan Realtime, bara långsammare.

Varför: ingen läckväg (ringen innehåller inget som mottagaren inte redan får veta), samma säkerhetsmodell som resten (servern filtrerar, P-besluten), `Store`-gränssnittet räcker (MemoryStore i tester, lokal dev-server utan Realtime via polling). Samma inbox kan senare ersätta rondpollingen (ringa när ronden löses) och bära combat-notiser.

## 5. Kanaler och synlighet

| Kanal | Medlemmar | Vem skapar |
|---|---|---|
| DM | två spelare | en spelare, med valfri annan spelare i kampanjen |
| Grupp | inbjudna spelare | en spelare; skaparen kan bjuda in fler |
| GM-chatt | GM + de spelare GM väljer | GM (t.ex. combat chat i Stand-off, eller en kanal per spelare för blodbud och frågor) |
| "Ask the GM" | en spelare + GM | automatiskt, en per spelare (ersätter DM till GM på Discord) |
| Sekt: Camarilla / Anarch / Sabbat | alla i sekten enligt `GameState` just nu | automatiskt |
| All players | alla | automatiskt |
| Combat (senare) | de två stridande, öppen under Stand-off | servern när strid uppstår; tills dess skapar GM den för hand |

- **GM läser allt.** GM ser varje kanal i kampanjen, även DM och grupper som GM inte är med i, i läsläge med en tydlig markering ("GM view"). GM kan skriva i kanaler där GM är medlem. GM får inte ringklocka för andras DM (bara olästa-räknare när GM öppnar chatten), så att GM:s inkorg inte svämmar över.
- Spelare ser bara kanaler de är medlemmar i. Spelarna ska veta att GM kan läsa allt (en rad i chattens tomvy: "The GM can read all chats").
- Man skriver som sin vampyr (karaktärsnamnet), inte som konto. GM skriver som "GM". Förklädd Archbishop syns med sitt riktiga namn i Sabbat-kanalen och med förklädnaden överallt annars (SPEC B10).
- Sektkanaler räknas om från state vid varje läsning: byter man sekt förlorar man den gamla kanalen och får den nya.
- Text är bara text i V1: inga bilder eller filer (Information Rule, mindre lagring och moderering).
- Varken spelare eller GM kan radera andras meddelanden i V1. Egna meddelanden kan inte heller redigeras (spelet bygger på att man står för det man skrivit).

### Varning: GM som också spelar

Ett konto har en rad i `campaign_members` med en roll. I testkampanjen är Gustaf både `gm` och `player-2`. En GM som spelar och läser alla chattar ser allt motståndarna skriver. Förslag: servern visar GM-läsläget bara för den som har rollen `gm`, och det är kampanjledarens ansvar att inte spela samtidigt i en riktig kampanj. I demokampanjen spelar det ingen roll.

## 6. Designfrågor (provisoriska val i fetstil)

Besvarade av Gustaf 2026-12-02: GM läser alla chattar; Discord ersätts; Free-planen.

Till designern (BACKLOG.md "Olösta designerfrågor"):
4. **Får en vampyr i torpor skriva?** Provisoriskt: **ja** (spelaren lever, vampyren sover; regelboken säger inget).
5. **Ser man sektkanalens historik från före man gick med?** Provisoriskt: **ja, hela historiken**.
6. **Ska det finnas en kanal för alla spelare, eller är "Information highway"/news det enda offentliga?** Provisoriskt: **ja, en "All players"-kanal** (SPEC B10).
7. **Combat chat i Stand-off:** byggs ihop med stridsflödet i motorn, inte i chattens första steg. Tills dess skapar GM den som en GM-chatt.
8. **Information highway / news:** Discord hade troligen en news-kanal där GM postade rondens nyheter och Chimerstry (M)-meddelanden. Provisoriskt: **news är motorns rondresultat och hör inte till chatten**; "All players" används för fri diskussion.

## 7. Steg (när planen är godkänd)

1. Migration: `game_chat_channels`, `game_chat_members` (för DM/grupp), `game_chat_messages`, RPC:er för service_role; policy på `realtime.messages` för `inbox:`-ämnen. SQL-tester.
2. `packages/server`: `Store`-metoder och ops `chat_channels`, `chat_list`, `chat_send`, `chat_create` (spelare: DM/grupp; GM: GM-chatt med valfria spelare), `chat_invite`; kanalbehörighet räknad från `GameState` (sekt, dold identitet) och rollen (`gm` ser alla kanaler). Broadcast via REST efter sparad rad (bara i `SupabaseStore`/edge-sidan).
3. `packages/web`: Chat-flik (kanallista med olästa, meddelandevy, skrivfält, "New chat"), GM-vy med alla kanaler, prenumeration på `inbox:<uid>`, polling som reserv. Engelska texter.
4. Verifiering: tester för behörighet (spelare ser inte andras DM, Sabbat-kanalen läcker inte, förklädnad, GM ser allt), Playwright med två spelarkonton och ett GM-konto mot lokal dev-server.
5. Gustaf kör migrationen, stänger av "Allow public access" för Realtime och driftsätter `game`.

Källor: https://supabase.com/pricing , https://supabase.com/docs/guides/realtime/pricing , https://supabase.com/docs/guides/realtime/limits , https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages , https://supabase.com/docs/guides/platform/manage-your-usage/realtime-peak-connections
