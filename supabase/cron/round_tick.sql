-- Schemalägger rondens klocka (RT4): pg_cron anropar edge-funktionen `game` med
-- {"op":"round_tick"} varje minut. `round_tick` löser ronder som är redo i kampanjer
-- med automatisk upplösning och svarar bara med antal.
--
-- Körs EN gång, manuellt i SQL Editor, efter migrationen 20261213130000_round_timer.sql
-- och efter att funktionen `game` driftsatts med `round_tick`. Inte en migration:
-- pg_cron och pg_net finns inte i den lokala test-Postgres, och adressen och nyckeln
-- skiljer sig per projekt.
--
-- Ersätt <PROJECT_REF> och <ANON_KEY> (Dashboard > Project Settings > API: projektets
-- URL och den äldre "anon"-nyckeln, en JWT). Funktionen har verify_jwt = true, så
-- anropet behöver en JWT; anon-nyckeln är publik och ger ingen användare.
-- Kopian i projektfilerna (backend/pending/) har värdena ifyllda.
--
-- Kostnad (Free-planen): 1 anrop/minut ≈ 43 000 edge-anrop/månad av 500 000.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Adress och nyckel i Vault, som Supabase rekommenderar. Byts med vault.update_secret.
select vault.create_secret('https://<PROJECT_REF>.supabase.co/functions/v1/game', 'game_function_url')
  where not exists (select 1 from vault.secrets where name = 'game_function_url');
select vault.create_secret('<ANON_KEY>', 'game_function_anon_key')
  where not exists (select 1 from vault.secrets where name = 'game_function_anon_key');

-- Samma namn igen ersätter jobbet.
select cron.schedule(
  'game-round-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'game_function_url'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'game_function_anon_key'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'game_function_anon_key')
    ),
    body := '{"op":"round_tick"}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id;
  $$
);

-- Kontroll efter någon minut (svaren sparas i 6 timmar):
--   select status_code, content, created from net._http_response order by created desc limit 5;
-- Väntat: status 200 och {"checked":0,"resolved":0,"held":0} när inget är redo.
-- Stänga av: select cron.unschedule('game-round-tick');
