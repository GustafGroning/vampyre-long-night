# Sidans flöden: gaplista (2026-12-13)

Vad webbplatsen behöver för att ett spel ska gå att köra från start till slut utan Gustaf i SQL Editor eller på kommandoraden. Spelmekanik ingår inte. Kontrollerat mot `main` (47d7bc7, efter PR #34) och live-Supabase (läsanrop): chatt- och GM-vy-migrationerna är körda, funktionen `game` är version 3 (2026-12-09).

Status: **klart** / **delvis** / **saknas**.

## 1. GM

| # | Behov | Status | Vad som finns / saknas |
|---|---|---|---|
| G-a | Skapa kampanj ("server") | **saknas i webben** | Bara `npm run gm -- create-lobby` (`gm_create_lobby`, kräver plattformsadmin). Behövs: knapp "New campaign" på startsidan för admin (namn, max spelare). |
| G-b | Göra någon till GM/admin | **saknas i webben** | Bara SQL (`user_roles`, `campaign_members` role gm). Behövs: admin lägger till medspelande GM per kampanj via e-post; ev. beslut om vem som får skapa kampanjer (bara admin idag). |
| G-c | Lägga in städer / karta | **klart** | Kartredigeraren i "Set up campaign" (PR #32): lägga till städer, havsregioner, kopplingar, sekt, problems/specials, startstäder. Saknas: spara karta för återanvändning, ångra. |
| G-d | Vampiric Society-dilemman | **delvis** | GM kan schemalägga debatter och skriva egna (DebateForm, G10). Biblioteket har 1 riktig debatt + 3 platshållare; Jakob behöver skriva fler (innehåll, inte kod). |
| G-e | Titlar, artefakter, start | **klart** | Sätta/slumpa titlar, artefakter, starta (PR #32). |
| G-f | Bjuda in spelare | **delvis** | "Add player" med e-post (`gm_add_player`) kräver att kontot redan finns ("No user with that email address"). Ingen inbjudningslänk, inget mejl. Se §3. |
| G-g | Ta bort spelare ur lobbyn | **delvis** | `gm_kick` finns i GM-vyn för startade kampanjer, inte i uppsättningen (BACKLOG). |
| G-h | Driva ronderna | **delvis** | GM granskar, godkänner, öppnar om med ny deadline (PR #33). Ingen automatisk upplösning vid deadline (pg_cron), strid kan inte återupptas. |

## 2. Spelare

| # | Behov | Status | Vad som finns / saknas |
|---|---|---|---|
| S-a | Skapa konto | **klart (utan mejl)** | "Create account" på inloggningen, Confirm email av. Öppet för alla som hittar sidan. |
| S-b | Glömt lösenord | **saknas** | Ingen "Forgot password"; sidan säger att det inte går. Kräver mejl (§3). |
| S-c | Byta lösenord inloggad | **saknas** | Ingen kontosida. Kräver inte mejl (`auth.updateUser`). |
| S-d | Skapa/ändra/ta bort vampyrer | **klart** | "Your vampires" på startsidan (PR #15, #26). |
| S-e | Gå med i kampanj | **delvis** | Spelaren väljer vampyr i lobbyn (PR #21), men först efter att GM lagt till hen via e-post. Ingen egen väg in (länk/kod). |
| S-f | Märka att kampanjen startat / ny rond | **delvis** | Polling var 30 s i spelet; startsidan måste laddas om när kampanjen startar. Ingen notis (mejl/push). |
| S-g | Se deadline | **delvis** | Servern skickar den, spelarens huvudskärm visar den inte (BACKLOG). |

## 3. Mejl från Supabase

Källor: [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Test auth flows](https://supabase.com/docs/guides/auth/testing-auth-flows), [inviteUserByEmail](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail).

- **Inbyggd SMTP (det vi har):** skickar bara till adresser som är medlemmar i Supabase-organisationens team, övriga får `email_address_not_authorized`. Gräns på några mejl per timme för hela projektet, best-effort, "inte för produktion". Duger inte för 20 spelare.
- **Egen SMTP** (t.ex. Resend, Brevo, Postmark, SES; flera har gratisnivå): ställs in i Dashboard > Authentication > SMTP. Då går mejl till alla adresser; startgränsen är 30/h och kan höjas under Rate Limits. Fungerar på Free-planen. Kräver en egen domän med SPF/DKIM hos mejltjänsten.
- **Vad det ger:**
  - Bekräftelsemejl vid signup (slå på Confirm email).
  - `auth.admin.inviteUserByEmail(email)`: skapar kontot och mejlar en länk; spelaren sätter lösenord själv. Körs med service_role, alltså i funktionen `game` (ny op t.ex. `gm_invite`), aldrig i webbläsaren.
  - `resetPasswordForEmail` för "Forgot password".
- **Utan mejl:** en inbjudningslänk/kod per kampanj som GM kopierar och skickar själv (Discord). Spelaren skapar konto och kommer in i lobbyn via länken. Löser "jag ska inte skapa konton manuellt" utan SMTP, men inte glömda lösenord.

## Förslag på ordning

1. "New campaign" i webben för admin (G-a) och GM per kampanj via e-post (G-b).
2. Inbjudningslänk per kampanj (G-f, S-e): fungerar direkt, oberoende av mejl. Ersätter även behovet att stänga självregistreringen.
3. Egen SMTP + "Forgot password" + `gm_invite` per e-post (S-b, §3). Kräver att Gustaf skaffar mejltjänst och domän.
4. Kontosida med byte av lösenord (S-c), deadline på spelarskärmen (S-g), startsidan pollar lobbyn (S-f).
5. Automatisk upplösning vid deadline (G-h), separat större kort.
