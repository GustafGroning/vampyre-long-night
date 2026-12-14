# @vampyre/web

Spelarens gränssnitt: React 19 + Vite + TypeScript. Plan: `docs/ui/main-screen-plan.md`.

```sh
npm install        # i repots rot
npm run dev        # i roten eller här; öppna http://localhost:5173/?player=prince
npm test -w @vampyre/web
npm run typecheck -w @vampyre/web
```

### Tre lägen

| Läge | Hur | Vad |
|---|---|---|
| Demo | Inga miljövariabler, eller `?demo` | Demokampanjen körs i webbläsaren. `?player=` väljer spelare: `innerCircle`, `prince`, `baron`, `hiddenArchbishop`, `untitled`. |
| Lokal server | `npm run dev:server -w @vampyre/server` och `VITE_DEV_SERVER_URL=http://localhost:8787 npm run dev` | Samma serverlogik som i Supabase, i minnet. Konton `prince@dev` m.fl., lösenord `vampyre`; prince@dev och baron@dev har också en kampanj i lobbyläge (se `packages/server/scripts/dev-server.ts`). `POST /dev/resolve` löser ronden. |
| Spel | `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` i `.env.local` (se `.env.example`) | Inloggning mot Supabase Auth, vyn och inlämningen via edge-funktionen `game` (`supabase/README.md`). |

## Struktur

| Fil | Innehåll |
|---|---|
| `src/screen/model.ts` | Skärmens modell och `PlayerScreenPort`. Det enda komponenterna känner till. |
| `src/screen/viewPort.ts` | Porten mot motorns actionkatalog och kartvy, räknad från `PlayerView`. |
| `src/screen/localPort.ts` | Utvecklingsport: demokampanjen och lokal inlämning (SPEC B1: i spelet gör servern det). |
| `src/server/` | Spelläget: API-klient, inloggning (`auth.ts`), serverporten och `useRoundWatcher` (ny rond). |
| `src/Root.tsx` | Inloggning → startsida (kampanjer och "My vampires") → huvudskärmen från servern. |
| `src/characters/` | "My vampires" (`CharacterList`, `CharacterBuilder`, P18–P19) och lobbyn där spelaren väljer vampyr till en kampanj (`CampaignLobby`, P21–P26). Lobbyn visar vampyrer med annan titel och kan bygga en ny med GM:s titel baserad på en av dem (K21 i characters.md). |
| `src/home/CampaignEntry.tsx` | Startsidans "New campaign" (alla kan skapa, P32) och "Join" via inbjudningslänk (P36). Länken sparas av `src/server/invite.ts`. |
| `src/gm-setup/` | GM:s uppsättning av en kampanj i lobbyn (P27–P37): spelare och titlar (Make GM, Remove), inbjudningslänk, GM:er och borttagning (`InviteSection.tsx`, P34–P37), kartredigeraren (`MapEditor.tsx`), startstäder, artefakter och start. Ändringarna i utkastet är rena funktioner i `setupModel.ts`, liksom Undo/Redo-historiken (P30) och kartfilerna (P31). |
| `src/round/` | Rondraden på spelarskärmen (`RoundBanner`) och startsidans rad per kampanj (`roundText.ts`), RT7. |
| `src/account/` | "Account" på startsidan: byta lösenord inloggad (RT8). |
| `src/gm/` | GM-vyn för startade kampanjer (`GmScreen`): granskning av ronden med strykning och rättelser, historik, spelare och städer (sparka), Vampiric Society-schemat och strider (G1–G12). Läser bara serverns GM-svar. |
| `src/screen/mapModel.ts` | Skalar `PlayerView.map` (bara garanterad information) till kartans rityta. |
| `src/screen/artifactsModel.ts` | Artifacts-fliken: regelbokens artefakter ur `Content` och kända bärare ur `PlayerView.knownArtifacts` (V20). |
| `src/screen/citiesModel.ts` | Cities-fliken och stadsdialogen: stadens värden ur `PlayerView.cities`, inkomst (`city_income`) och aktioner spelaren såg i staden (`action_observed`) ur förra rondens events. |
| `src/screen/draft.ts` | Rena operationer på actionlistan. |
| `src/screen/societyModel.ts` | Vampiric Society-fliken: rondens debatt, tidigare resultat och effekter i spel ur `PlayerView` (SOC9). |
| `src/chat/` | Chattarna (C13): `ChatPanel` (lista, meddelanden, "New chat"; samma för spelare och GM), `chatPort.ts` (porten mot servern och ringklockan). Supabase-ringklockan ligger i `server/auth.ts`. |
| `src/components/` | Resursrad, karta, flikmeny, vampyrpanel, actionpanel, Artifacts-fliken (`ArtifactsTab.tsx`), Cities-fliken och stadsdetaljerna (`CitiesTab.tsx`, används också i kartans `RegionModal.tsx`), Vampiric Society-fliken (`SocietyTab.tsx`; rösterna ligger i `App` och skickas med listan). |
